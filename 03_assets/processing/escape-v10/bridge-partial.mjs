import http from 'node:http';
import { randomBytes, randomUUID, createHash, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
import { canonical, digest, clone, assert, validId, counts, checkSnapshot, auditApproval, auditSnapshot, validateOps } from './core-partial.mjs';

async function readBody(request) {
  const parts = [];
  for await (const part of request) parts.push(part);
  return JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
}

export async function startBridge({ port = 0, policyFile = join(ROOT, 'partial-policy.json'), outputDir = ROOT, quiet = false } = {}) {
  const policy = JSON.parse(await readFile(policyFile, 'utf8'));
  const savedBaseline = JSON.parse(await readFile(policy.resumeBaselineFile, 'utf8'));
  const savedApproval = JSON.parse(await readFile(policy.resumeApprovalFile, 'utf8'));
  assert(digest(savedBaseline) === policy.resumeBaselineSHA256, 'Confirmed 62/76 baseline digest changed');
  auditApproval(savedBaseline, savedApproval, policy, true);
  const captured = JSON.parse(await readFile(policy.capturedStateFile, 'utf8'));
  for (const node of policy.capturedNodes) assert(canonical(captured.nodes.find(n=>n.id===node.id)) === canonical(node), 'Captured partial node proof differs');
  for (const edge of policy.capturedEdges) assert(canonical(captured.connections.find(e=>e.id===edge.id)) === canonical(edge), 'Captured partial edge proof differs');
  auditSnapshot(captured, savedBaseline, policy);
  const nonce = randomBytes(32).toString('hex');
  const clients = new Map();
  const pending = new Map();
  const results = new Map();
  let latest = null;
  let latestClientId = null;
  let frozen = null;
  let approvalBaseline = null;
  let plan = {newImages:{K11:policy.capturedNodeIds.K11},noteId:policy.note.id};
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
        send(response, 200, { projectId: policy.projectId, clients: [...clients.keys()], connectedClients: connectedClientIds(), snapshotReady: Boolean(latest), baselineFrozen: Boolean(frozen), approvalBaselineFrozen: Boolean(approvalBaseline), activeApplyId, pending: pending.size, counts: latest ? counts(latest) : null }); return;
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
        checkSnapshot(snapshot, policy);
        latest = clone(snapshot);
        latestClientId = clientId;
        await persist('latest-snapshot.json', latest);
        send(response, 200, { received: true, snapshotSHA256: digest(latest) }); return;
      }
      if (request.method === 'GET' && url.pathname === '/snapshot') {
        assert(latest, 'No live snapshot received');
        send(response, 200, { snapshot: latest, snapshotSHA256: digest(latest), clientId: latestClientId }); return;
      }
      if (request.method === 'POST' && url.pathname === '/resume-partial') {
        assert(!frozen && !activeApplyId, 'Partial baseline already resumed or apply pending');
        const body = await readBody(request);
        assert(latest && body.expectedSnapshotSHA256 === digest(latest), 'Read fresh actual partial graph before resuming');
        const audit = auditSnapshot(latest, savedBaseline, policy);
        approvalBaseline = clone(savedApproval); frozen = clone(savedBaseline);
        await persist('partial-baseline-audit-v10.json', audit);
        await persist('partial-plan.json', plan);
        send(response,200,{resumed:true,partial:true,assetsComplete:false,baselineSHA256:digest(frozen),currentSHA256:digest(latest),counts:counts(latest),plan}); return;
      }
      if (request.method === 'POST' && url.pathname === '/freeze-baseline') {
        assert(false, 'Use /resume-partial with confirmed baseline');
        assert(!approvalBaseline && !frozen && !activeApplyId, 'Live baseline is already frozen or an apply is pending');
        const body = await readBody(request);
        assert(latest && body.expectedSnapshotSHA256 === digest(latest), 'Snapshot changed; read /snapshot again before freezing');
        checkFrozenBaseline(latest, policy);
        approvalBaseline = clone(latest);
        await persist('approval-baseline-live.json', approvalBaseline);
        send(response, 200, { approvalBaselineFrozen: true, baselineSHA256: digest(approvalBaseline), counts: counts(approvalBaseline), file: join(outputDir, 'approval-baseline-live.json') }); return;
      }
      if (request.method === 'POST' && url.pathname === '/freeze-confirmed') {
        assert(false, 'Use /resume-partial; do not reconfirm or replace baseline');
        assert(approvalBaseline && !frozen && !activeApplyId, 'Freeze approval baseline and finish approval before confirmed baseline');
        const body = await readBody(request);
        assert(latest && body.expectedSnapshotSHA256 === digest(latest), 'Read fresh confirmed snapshot before freezing');
        const approvalAudit = auditApproval(latest, approvalBaseline, policy, true);
        frozen = clone(latest);
        await persist('approval-v09-audit.json', approvalAudit);
        await persist('confirmed-baseline-live.json', frozen);
        send(response, 200, { frozen: true, baselineSHA256: digest(frozen), counts: counts(frozen), file: join(outputDir, 'confirmed-baseline-live.json') }); return;
      }
      if (request.method === 'POST' && url.pathname === '/plan') {
        assert(false, 'Partial plan is prebound; use /resume-partial');
        assert(frozen && !activeApplyId, 'Freeze the live baseline first, with no apply pending');
        const body = await readBody(request);
        assert(body.newImages && Object.keys(body.newImages).length === 2 && Object.keys(policy.newSources).every((shot) => validId(body.newImages[shot])), 'Plan must map exactly K10/K11 to explicit image IDs');
        const noteId = body.noteId || policy.defaultNewNoteId;
        assert(validId(noteId), 'Invalid new note ID');
        const ids = [...Object.values(body.newImages), noteId];
        assert(new Set(ids).size === 3 && ids.every((id) => !frozen.nodes.some((node) => node.id === id)), 'Plan IDs must be distinct and absent from frozen baseline');
        const proposed = { newImages: body.newImages, noteId };
        assert(!plan || canonical(plan) === canonical(proposed), 'The registered batch plan cannot be replaced');
        auditSnapshot(latest, frozen, policy, proposed);
        plan = clone(proposed);
        await persist('plan.json', plan);
        send(response, 200, { registered: true, plan }); return;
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
          assert(frozen, 'Resume actual partial graph first');
          validateOps(input.ops, latest, frozen, policy, plan);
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
          checkSnapshot(body.result, policy);
          record.result = body.result;
          if (call.name === 'canvas_apply_ops') {
            try { record.audit = auditSnapshot(body.result, frozen, policy, plan); }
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
        assert(url.searchParams.get('complete') !== '1', 'Assets are incomplete; use partial=1 for layout verification');
        const audit = auditSnapshot(latest, frozen, policy, plan, url.searchParams.get('partial') === '1');
        await persist('canvas-classroom-escape-v10-partial-audit.json', audit);
        await persist('canvas-classroom-escape-v10-partial-snapshot.json', latest);
        send(response, 200, audit); return;
      }
      if (request.method === 'POST' && url.pathname === '/shutdown') {
        assert(!activeApplyId, 'An apply is pending');
        send(response, 200, { stopping: true });
        for (const client of clients.values()) client?.end();
        server.close(); return;
      }
      send(response, 404, { error: 'Unknown local bridge endpoint' });
    } catch (error) { if (!response.headersSent) send(response, 409, { error: error.message }); else response.end(); }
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
