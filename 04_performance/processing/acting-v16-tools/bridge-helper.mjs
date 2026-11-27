import http from 'node:http';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
import { canonical, digest, clone, assert, validId, counts, checkSnapshot, checkFrozenBaseline, buildConfirmations, validateNoteFile, auditAdoption as auditApproval, validateAdoptionOps as validateApprovalOps, auditSnapshot, validateOps } from './core.mjs';

async function readBody(request) {
  const parts = [];
  for await (const part of request) parts.push(part);
  return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
}

export async function startBridge({ port = 0, policyFile = join(ROOT, 'policy.json'), outputDir = ROOT, quiet = false } = {}) {
  const policy = JSON.parse(await readFile(policyFile, 'utf8'));
  const nonce = randomBytes(32).toString('hex');
  const clients = new Map();
  const pending = new Map();
  const results = new Map();
  let latest = null;
  let latestClientId = null;
  let frozen = null;
  let approvalBaseline = null;
  let plan = null;
  let activeApplyId = null;
  let actualPort = null;
  let diskQueue = Promise.resolve();
  await mkdir(join(outputDir, 'results'), { recursive: true });
  const persist = (name, body) => {
    const task = diskQueue.then(async () => {
      const destination = join(outputDir, name);
      const temporary = destination + '.' + randomUUID() + '.tmp';
      await writeFile(temporary, JSON.stringify(body, null, 2) + '\n', 'utf8');
      await rename(temporary, destination);
    });
    diskQueue = task.catch(() => {});
    return task;
  };
  const send = (response, code, data) => { response.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); response.end(JSON.stringify(data)); };
  const event = (response, type, data) => response.write('event: ' + type + '\ndata: ' + JSON.stringify(data) + '\n\n');
  const tokenMatches = (value) => typeof value === 'string' && value.length === nonce.length && timingSafeEqual(Buffer.from(value), Buffer.from(nonce));
  const connectedClientIds = () => [...clients].filter(([, response]) => response && !response.destroyed && !response.writableEnded).map(([clientId]) => clientId);
  const sanitizeSnapshot = value => JSON.parse(JSON.stringify(value ?? null, (key,item)=>/(api.?key|access.?token|refresh.?token|authorization|password|secret|cookie|credential|nonce)/i.test(key)?'[REDACTED]':item));
  const rejectSnapshot = async (error,snapshot,route,clientId) => {
    await persist('callback-rejected-snapshot-latest.json',{observedAt:new Date().toISOString(),route,clientId,error:error.message,snapshotWasUndefined:snapshot===undefined,snapshot:sanitizeSnapshot(snapshot)});
  };
  const dispatch = (call) => {
    const connected = connectedClientIds();
    const clientId = call.clientId || (connected.length === 1 ? connected[0] : null);
    const response = clientId && clients.get(clientId);
    if (!response || response.destroyed || response.writableEnded) return;
    call.clientId = clientId;
    call.dispatched = true;
    event(response, 'tool_call', { requestId: call.requestId, name: call.name, input: call.input });
  };
  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://127.0.0.1');
      assert(['127.0.0.1:' + actualPort, 'localhost:' + actualPort].includes(request.headers.host), 'Invalid loopback Host');
      const origin = request.headers.origin;
      assert(!origin || ['http://localhost:3002', 'http://127.0.0.1:3002'].includes(origin), 'Origin is not the local VOZEB page');
      if (origin) {
        response.setHeader('access-control-allow-origin', origin);
        response.setHeader('vary', 'Origin');
        response.setHeader('access-control-allow-methods', 'GET,POST,OPTIONS');
        response.setHeader('access-control-allow-headers', 'content-type,x-film-bridge-token');
      }
      assert(tokenMatches(url.searchParams.get('token') || request.headers['x-film-bridge-token']), 'Invalid independent bridge nonce');
      if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
      if (request.method === 'GET' && url.pathname === '/health') {
        send(response, 200, { projectId: policy.projectId, clients: [...clients.keys()], connectedClients: connectedClientIds(), snapshotReady: Boolean(latest), stage: '07-acting', noteRegistered: Boolean(plan), awaitingExactRootNote: !plan, baselineFrozen: Boolean(frozen), approvalBaselineFrozen: Boolean(approvalBaseline), activeApplyId, pending: pending.size, counts: latest ? counts(latest) : null }); return;
      }
      if (request.method === 'GET' && url.pathname === '/events') {
        const clientId = url.searchParams.get('clientId');
        assert(validId(clientId), 'Missing/invalid clientId');
        clients.get(clientId)?.end();
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        response.flushHeaders();
        clients.set(clientId, response);
        event(response, 'hello', { projectId: policy.projectId });
        for (const call of pending.values()) if (!call.dispatched) dispatch(call);
        // URL credential cleanup can close the SSE transport before the page's
        // matched state/result POST finishes. Retain the page identity, not its
        // closed stream, and never replay already-dispatched operations.
        response.on('close', () => { if (clients.get(clientId) === response) clients.set(clientId, null); });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/canvas/state') {
        const clientId = url.searchParams.get('clientId');
        assert(clients.has(clientId), 'Canvas state must come from a previously connected page');
        const snapshot = await readBody(request);
        try { checkSnapshot(snapshot, policy); } catch(error) { await rejectSnapshot(error,snapshot,'/canvas/state',clientId); throw error; }
        latest = clone(snapshot);
        latestClientId = clientId;
        await persist('latest-snapshot.json', latest);
        send(response, 200, { received: true, snapshotSHA256: digest(latest) }); return;
      }
      if (request.method === 'GET' && url.pathname === '/snapshot') {
        assert(latest, 'No live snapshot received');
        send(response, 200, { snapshot: latest, snapshotSHA256: digest(latest), clientId: latestClientId }); return;
      }
      if (request.method === 'POST' && url.pathname === '/freeze-baseline') {
        assert(!approvalBaseline && !frozen && !activeApplyId, 'Live baseline is already frozen or an apply is pending');
        const body = await readBody(request);
        assert(latest && body.expectedSnapshotSHA256 === digest(latest), 'Snapshot changed; read /snapshot again before freezing');
        checkFrozenBaseline(latest, policy);
        const candidateBaseline = clone(latest);
        const confirmations = buildConfirmations(candidateBaseline, policy);
        approvalBaseline = candidateBaseline;
        policy.confirmations = confirmations;
        const confirmationOps = Object.entries(policy.confirmations).map(([id, record])=>({type:'update_node',id,patch:{title:record.title,metadata:{content:record.content}}}));
        await persist('confirmation-plan-v16.json',policy.confirmations);
        await persist('confirm-K17-v16-ops.json',{name:'canvas_apply_ops',input:{ops:confirmationOps}});
        await persist('policy-frozen-v16.json',policy);
        await persist('initial-baseline-live.json', approvalBaseline);
        send(response, 200, { approvalBaselineFrozen: true, baselineSHA256: digest(approvalBaseline), counts: counts(approvalBaseline), file: join(outputDir, 'initial-baseline-live.json') }); return;
      }
      if (request.method === 'POST' && url.pathname === '/freeze-adopted') {
        assert(approvalBaseline && !frozen && !activeApplyId, 'Freeze approval baseline and finish approval before confirmed baseline');
        const body = await readBody(request);
        assert(latest && body.expectedSnapshotSHA256 === digest(latest), 'Read fresh confirmed snapshot before freezing');
        const approvalAudit = auditApproval(latest, approvalBaseline, policy, true);
        frozen = clone(latest);
        await persist('confirmation-K17-v16-audit.json', approvalAudit);
        await persist('adopted-baseline-live.json', frozen);
        send(response, 200, { frozen: true, baselineSHA256: digest(frozen), counts: counts(frozen), file: join(outputDir, 'adopted-baseline-live.json') }); return;
      }
      if (request.method === 'POST' && url.pathname === '/plan') {
        assert(frozen && !activeApplyId, 'Confirm K17 and freeze actual adopted baseline first');
        const body=await readBody(request); assert(Object.keys(body).every(k=>k==='expectedFileSHA256'),'Plan reads only the root exact text-note.json file');
        const noteBytes=await readFile(join(outputDir,policy.noteFile));
        const note=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(noteBytes).replace(/^\uFEFF/,''));
        validateNoteFile(note,policy);
        const fileSHA256=createHash('sha256').update(noteBytes).digest('hex').toUpperCase();
        assert(!body.expectedFileSHA256 || String(body.expectedFileSHA256).toUpperCase()===fileSHA256,'Root exact note file changed before registration');
        const proposed={noteId:note.id,title:note.title,content:note.content,fileSHA256,contentSHA256:createHash('sha256').update(note.content,'utf8').digest('hex').toUpperCase()};
        assert(!plan || canonical(plan)===canonical(proposed),'Registered exact acting note cannot be replaced');
        auditSnapshot(latest,frozen,policy,proposed);
        plan=clone(proposed);await persist('plan.json',plan);
        send(response,200,{registered:true,noteId:plan.noteId,title:plan.title,fileSHA256:plan.fileSHA256,contentSHA256:plan.contentSHA256});return;
      }
      if (request.method === 'POST' && url.pathname === '/tools') {
        const body = await readBody(request);
        const name = body.name === 'canvas_snapshot' ? 'canvas_get_state' : body.name;
        assert(['canvas_get_state', 'canvas_export_snapshot', 'canvas_get_selection', 'canvas_apply_ops'].includes(name), 'Tool is not allowed');
        const requestId = body.requestId || randomUUID();
        assert(validId(requestId) && !pending.has(requestId) && !results.has(requestId), 'Invalid or duplicate requestId');
        const input = body.input || {};
        const connected = connectedClientIds();
        if (name === 'canvas_apply_ops') {
          assert(approvalBaseline && latest && clients.has(latestClientId) && !activeApplyId && connected.length <= 1, 'Apply requires a frozen baseline, a known page, at most one connected page and no pending apply');
          if (frozen) validateOps(input.ops, latest, frozen, policy, plan);
          else validateApprovalOps(input.ops, latest, approvalBaseline, policy);
          activeApplyId = requestId;
        }
        const call = { requestId, name, input, clientId: connected.length === 1 ? connected[0] : null, dispatched: false };
        pending.set(requestId, call);
        await persist('requests.json', [...pending.values()]);
        dispatch(call);
        send(response, 202, { requestId, name, dispatched: call.dispatched, resultUrl: '/results/' + requestId }); return;
      }
      if (request.method === 'POST' && url.pathname === '/canvas/result') {
        const clientId = url.searchParams.get('clientId');
        const body = await readBody(request);
        const call = pending.get(body.requestId);
        assert(call && call.clientId === clientId, 'Result has no matching request/page');
        const record = { requestId: call.requestId, name: call.name, receivedAt: new Date().toISOString() };
        if (body.error) record.error = body.error;
        else if (call.name === 'canvas_get_selection') record.result = body.result;
        else {
          try { checkSnapshot(body.result, policy); } catch(error) { await rejectSnapshot(error,body.result,'/canvas/result',clientId); throw error; }
          record.result = body.result;
          if (call.name === 'canvas_apply_ops') {
            try { record.audit = frozen ? auditSnapshot(body.result, frozen, policy, plan) : auditApproval(body.result, approvalBaseline, policy); }
            catch (error) { record.error = 'Apply result failed protection checks: ' + error.message; }
          }
          latest = clone(body.result);
          latestClientId = clientId;
          await persist('latest-snapshot.json', latest);
        }
        results.set(call.requestId, record);
        pending.delete(call.requestId);
        if (activeApplyId === call.requestId) activeApplyId = null;
        await persist('results/' + call.requestId + '.json', record);
        await persist('requests.json', [...pending.values()]);
        send(response, 200, { received: true, pass: !record.error }); return;
      }
      if (request.method === 'GET' && url.pathname.startsWith('/results/')) {
        const id = url.pathname.slice('/results/'.length);
        assert(validId(id), 'Invalid result ID');
        if (results.has(id)) send(response, 200, results.get(id));
        else if (pending.has(id)) send(response, 202, { requestId: id, pending: true });
        else send(response, 404, { error: 'Unknown requestId' });
        return;
      }
      if (request.method === 'GET' && url.pathname === '/verify') {
        assert(frozen && latest && !activeApplyId, 'Freeze baseline and finish pending apply first');
        const audit = auditSnapshot(latest, frozen, policy, plan, url.searchParams.get('complete') === '1');
        await persist('canvas-acting-v16-audit.json', audit);
        await persist('canvas-acting-v16-snapshot.json', latest);
        send(response, 200, audit); return;
      }
      if (request.method === 'POST' && url.pathname === '/shutdown') {
        assert(!activeApplyId, 'An apply is pending');
        send(response, 200, { stopping: true });
        for (const client of clients.values()) client?.end();
        server.close(); return;
      }
      send(response, 404, { error: 'Unknown local bridge endpoint' });
    } catch (error) { await persist('bridge-error-latest.json',{observedAt:new Date().toISOString(),method:request.method,route:new URL(request.url,'http://127.0.0.1').pathname,error:error.message}); if (!response.headersSent) send(response, 409, { error: error.message }); else response.end(); }
  });
  await new Promise((resolveReady, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolveReady); });
  actualPort = server.address().port;
  const endpoint = 'http://127.0.0.1:' + actualPort;
  const canvasUrl = new URL('http://localhost:3002/canvas/' + policy.projectId);
  canvasUrl.searchParams.set('agentUrl', endpoint);
  canvasUrl.searchParams.set('agentToken', nonce);
  const connection = { projectId: policy.projectId, endpoint, nonce, headerName: 'x-film-bridge-token', canvasUrl: canvasUrl.href, queryNames: { endpoint: 'agentUrl', nonce: 'agentToken' }, policyFile: resolve(policyFile) };
  await persist('connection.json', connection);
  if (!quiet) console.log(JSON.stringify({ listening: endpoint, connectionFile: join(outputDir, 'connection.json'), policyFile: resolve(policyFile) }));
  return { server, policy, connection };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const portIndex = process.argv.indexOf('--port');
  const port = portIndex < 0 ? 0 : Number(process.argv[portIndex + 1]);
  assert(Number.isInteger(port) && port >= 0 && port <= 65535, 'Invalid --port');
  await startBridge({ port });
}
