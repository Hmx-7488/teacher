import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, writeFile, access } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { unzipSync } = require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/fflate');
const sharp = require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const ROOT = dirname(fileURLToPath(import.meta.url));
const PROJECT_ID = 'canvas-WDJgOmkLjskTb1IL1TzNW';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex').toUpperCase();
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
const json = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''));
const readJSON = async (path) => json(await readFile(resolve(path)));
const near = (a, b) => typeof a === 'number' && Number.isFinite(a) && Math.abs(a - b) < 0.001;
const unwrap = (value) => value.projects?.find((item) => item.project?.id === PROJECT_ID)?.project || value.snapshot || value;

// This verifier reads a genuine UI ZIP export and the selected local PNGs.
// It never writes into the film directory or changes a browser/app/server.
export async function verifyClassroom({ exportZip, filmRoot, baselineFile, policyFile, planFile, specFile, liveFile, pixelFile, cleanupFile }) {
  const root = resolve(filmRoot);
  const outputScope = relative(root, ROOT);
  if (outputScope === '' || (!outputScope.startsWith('..') && !/^[A-Za-z]:/.test(outputScope))) throw new Error('Run the verifier from a workspace directory outside FilmRoot');
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); return Boolean(condition); };
  const report = { version: 'assets-v09', projectId: PROJECT_ID, verifiedAt: new Date().toISOString(), reviewStatus: 'K05/K07/K08/K09 待人工确认', exportZip: resolve(exportZip), baselineFile: resolve(baselineFile), counts: {}, exactMediaHashes: 0, media: [], newImageChecks: [], newResultEdges: [], changedProtectedNodeIds: [], changedProtectedConnectionIds: [], errors, pass: false };
  let project;
  try {
    const [baselineData, policy, plan, spec, zipBytes] = await Promise.all([readJSON(baselineFile), readJSON(policyFile), readJSON(planFile), readJSON(specFile), readFile(resolve(exportZip))]);
    const baseline = unwrap(baselineData);
    report.archiveSHA256 = sha256(zipBytes);
    const archive = unzipSync(zipBytes, { filter: (entry) => entry.name === 'projects.json' || entry.name.startsWith('projects/' + PROJECT_ID + '/files/') });
    check(Boolean(archive['projects.json']), 'Missing projects.json');
    const exported = json(archive['projects.json']);
    check(exported.app === 'vozeb-pro-canvas' && exported.version === 3, 'Unexpected real export format');
    const records = exported.projects?.filter((item) => item.project?.id === PROJECT_ID) || [];
    check(records.length === 1, 'Exactly one designated canvas project must be present');
    const record = records[0];
    project = record?.project;
    if (!project) throw new Error('No designated project in ZIP');
    check((baseline.projectId || baseline.id) === PROJECT_ID && policy.projectId === PROJECT_ID, 'Wrong baseline/policy project');
    check(baseline.nodes.length === 71 && baseline.connections.length === 82, 'Baseline must be the untouched 71/82 live snapshot');
    const nodeMap = new Map(project.nodes.map((node) => [node.id, node]));
    const edgeMap = new Map(project.connections.map((edge) => [edge.id, edge]));
    const oldNodes = new Map(baseline.nodes.map((node) => [node.id, node]));
    const oldEdges = new Map(baseline.connections.map((edge) => [edge.id, edge]));
    const deletedNodes = new Set(policy.deleteNodes.map((node) => node.id));
    const deletedEdges = new Set(policy.deleteEdges.map((edge) => edge.id));
    check(nodeMap.size === project.nodes.length && edgeMap.size === project.connections.length, 'Duplicate graph IDs');
    check(project.connections.every((edge) => nodeMap.has(edge.fromNodeId) && nodeMap.has(edge.toNodeId)), 'Dangling connection endpoints');
    report.counts = { nodes: project.nodes.length, connections: project.connections.length, images: project.nodes.filter((node) => node.type === 'image').length, configs: project.nodes.filter((node) => node.type === 'config').length, texts: project.nodes.filter((node) => node.type === 'text').length, videos: project.nodes.filter((node) => node.type === 'video').length };
    check(Object.entries(policy.expectedComplete).every(([field, value]) => report.counts[field] === value), 'Final counts must be 62 nodes / 76 edges / 18 images / 19 configs / 25 notes / 0 videos');
    report.changedProtectedNodeIds = policy.protectedNodes.filter(({ id }) => canonical(nodeMap.get(id)) !== canonical(oldNodes.get(id))).map(({ id }) => id);
    report.changedProtectedConnectionIds = policy.protectedConnectionIds.filter((id) => canonical(edgeMap.get(id)) !== canonical(oldEdges.get(id)));
    report.protectedNodesUnchanged = policy.protectedNodes.length === 58 && report.changedProtectedNodeIds.length === 0;
    report.protectedConnectionsUnchanged = policy.protectedConnectionIds.length === 73 && report.changedProtectedConnectionIds.length === 0;
    check(report.protectedNodesUnchanged, 'Retained 58 full node objects changed: ' + report.changedProtectedNodeIds.join(', '));
    check(report.protectedConnectionsUnchanged, 'Retained 73 full connection objects changed: ' + report.changedProtectedConnectionIds.join(', '));
    report.deletedNodeIds = baseline.nodes.filter((node) => !nodeMap.has(node.id)).map((node) => node.id);
    report.deletedConnectionIds = baseline.connections.filter((edge) => !edgeMap.has(edge.id)).map((edge) => edge.id);
    check(report.deletedNodeIds.length === 13 && report.deletedNodeIds.every((id) => deletedNodes.has(id)) && [...deletedNodes].every((id) => !nodeMap.has(id)), 'Cleanup must remove only the exact 9 images and 4 historical notes');
    check(report.deletedConnectionIds.length === 9 && report.deletedConnectionIds.every((id) => deletedEdges.has(id)) && [...deletedEdges].every((id) => !edgeMap.has(id)), 'Cleanup must remove only the 9 designated incident edges');
    for (const node of baseline.nodes) if (nodeMap.has(node.id)) check(canonical(node) === canonical(nodeMap.get(node.id)), 'An existing node changed: ' + node.id);
    for (const edge of baseline.connections) if (edgeMap.has(edge.id)) check(canonical(edge) === canonical(edgeMap.get(edge.id)), 'An existing edge changed: ' + edge.id);
    const addedNodes = project.nodes.filter((node) => !oldNodes.has(node.id));
    const addedEdges = project.connections.filter((edge) => !oldEdges.has(edge.id));
    const expectedNewIds = new Set([...Object.values(plan.newImages), plan.noteId]);
    check(Object.keys(plan.newImages).sort().join(',') === 'K07,K08,K09' && expectedNewIds.size === 4, 'Plan must contain exactly the new three image IDs and one note ID');
    check(addedNodes.length === 4 && addedNodes.every((node) => expectedNewIds.has(node.id)), 'Only registered K07/K08/K09 images and note may be added');
    check(addedEdges.length === 3 && addedEdges.every((edge) => Object.entries(plan.newImages).some(([shot, id]) => edge.fromNodeId === policy.newSources[shot] && edge.toNodeId === id)), 'Only the three matching config-to-result edges may be added');
    const note = nodeMap.get(plan.noteId);
    report.batchNote = { id: plan.noteId, title: note?.title, content: note?.metadata?.content, position: note?.position, width: note?.width, height: note?.height };
    check(note?.type === 'text' && typeof note.metadata?.content === 'string' && /待人工确认/.test(note.metadata.content) && ['K07', 'K08', 'K09'].every((shot) => note.metadata.content.includes(shot)), 'New batch note must identify K07/K08/K09 as pending human review');
    const noteSpec = spec.note;
    check(noteSpec && note?.position?.x === noteSpec.x && note?.position?.y === noteSpec.y && near(note?.width, noteSpec.width) && near(note?.height, noteSpec.height), 'Batch note geometry differs from the selected layout');
    for (const [shot, id] of Object.entries(plan.newImages)) {
      const node = nodeMap.get(id);
      const expected = spec.images?.[shot];
      const state = { shot, id, title: node?.title, status: node?.metadata?.status, width: node?.width, height: node?.height, position: node?.position, pass: false };
      state.pass = Boolean(expected && node?.type === 'image' && node.title === expected.title && node.metadata?.status === 'success' && node.metadata?.mimeType === 'image/png' && node.metadata?.naturalWidth === expected.naturalWidth && node.metadata?.naturalHeight === expected.naturalHeight && node.position?.x === expected.x && node.position?.y === expected.y && near(node.width, expected.width) && near(node.height, expected.width * expected.naturalHeight / expected.naturalWidth));
      report.newImageChecks.push(state);
      check(state.pass, shot + ' uploaded image identity/status/dimensions/geometry mismatch');
      const edges = addedEdges.filter((edge) => edge.fromNodeId === policy.newSources[shot] && edge.toNodeId === id);
      const edgePass = edges.length === 1 && edges[0].id === 'conn-classroom-v09-' + shot + '-result';
      report.newResultEdges.push({ shot, source: policy.newSources[shot], target: id, edgeIds: edges.map((edge) => edge.id), pass: edgePass });
      check(edgePass, shot + ' matching result edge missing, repeated or wrong ID');
    }
    report.all19ConfigsIdle = report.counts.configs === 19 && project.nodes.filter((node) => node.type === 'config').every((node) => node.metadata?.status === 'idle');
    check(report.all19ConfigsIdle, 'All 19 generation configurations must remain idle');
    const mediaRecords = record.files;
    check(Array.isArray(mediaRecords), 'Real media manifest missing');
    const mediaDir = resolve(root, '03_assets', 'images');
    for (const node of project.nodes.filter((node) => node.type === 'image')) {
      const before = errors.length;
      const item = { id: node.id, title: node.title, storageKey: node.metadata?.storageKey, pass: false };
      const safeTitle = typeof node.title === 'string' && basename(node.title) === node.title && !/[\\/:]/.test(node.title) && node.title.toLowerCase().endsWith('.png');
      const key = node.metadata?.storageKey;
      const safeKey = typeof key === 'string' && key.startsWith('permanent/') && !key.includes('..') && !key.includes('\\');
      check(safeTitle && safeKey, 'Unsafe image file metadata: ' + node.id);
      if (safeTitle && safeKey) {
        check(node.metadata?.serverUrl === '/api/reference-assets/' + key && node.metadata?.content === '/api/reference-assets/' + key && node.metadata?.mimeType === 'image/png', 'Preview/server media reference differs from exported storageKey: ' + node.id);
        item.localFile = resolve(mediaDir, node.title);
        check(dirname(item.localFile) === mediaDir, 'Image local path escaped images directory');
        item.zipEntry = 'projects/' + PROJECT_ID + '/files/' + key.replaceAll('/', '_') + '.png';
        const recordsForKey = (mediaRecords || []).filter((file) => file.storageKey === key);
        const zipped = archive[item.zipEntry];
        check(recordsForKey.length === 1 && recordsForKey[0].path === item.zipEntry, 'Manifest media identity/path mismatch: ' + node.id);
        check(Boolean(zipped), 'Missing media bytes in real ZIP: ' + node.id);
        let local;
        try { local = await readFile(item.localFile); } catch (error) { errors.push('Local PNG missing: ' + node.id + ': ' + error.message); }
        if (zipped) {
          item.sha256 = sha256(zipped);
          item.bytes = zipped.byteLength;
          check(recordsForKey.length === 1 && recordsForKey[0].bytes === item.bytes && recordsForKey[0].mimeType === 'image/png', 'Export bytes/MIME mismatch: ' + node.id);
        }
        if (local) { item.localSHA256 = sha256(local); item.localBytes = local.byteLength; }
        if (zipped && local) check(item.sha256 === item.localSHA256, 'Canvas/local image SHA256 differs: ' + node.id);
        const shot = Object.entries(plan.newImages).find(([, id]) => id === node.id)?.[0];
        if (shot) {
          const expected = spec.images[shot];
          check(item.sha256 === expected.sha256?.toUpperCase() && item.localSHA256 === expected.sha256?.toUpperCase(), 'Selected ' + shot + ' PNG identity differs from specification');
          if (zipped) {
            const dimensions = await sharp(Buffer.from(zipped)).metadata();
            item.originalPNGDimensions = { width: dimensions.width, height: dimensions.height, format: dimensions.format };
            check(dimensions.format === 'png' && dimensions.width === expected.naturalWidth && dimensions.height === expected.naturalHeight, 'Actual ' + shot + ' PNG dimensions differ from metadata/spec');
          }
        }
      }
      item.pass = errors.length === before;
      if (item.pass && item.sha256 === item.localSHA256) report.exactMediaHashes++;
      report.media.push(item);
    }
    check(report.exactMediaHashes === 18, 'All 18 actual canvas media files must match the local PNG bytes');
    for (const state of report.newImageChecks) state.pass = state.pass && report.media.find((item) => item.id === state.id)?.pass === true;
    if (liveFile) {
      const live = unwrap(await readJSON(liveFile));
      report.liveGraphMatchesExport = canonical(live.nodes) === canonical(project.nodes) && canonical(live.connections) === canonical(project.connections);
      check(report.liveGraphMatchesExport, 'Persisted exported graph differs from final live graph');
    }
    const pixel = await readJSON(pixelFile);
    const k08Media = report.media.find((item) => item.id === plan.newImages.K08);
    report.K08PixelRestoration = { reportFile: resolve(pixelFile), pass: pixel.pass, outputSHA256: pixel.outputSHA256, differences: pixel.differences, dimensions: { width: pixel.width, height: pixel.height }, preservedRegion: 'Only two specified phone ROIs may differ from the selected seating image' };
    check(pixel.pass === true && pixel.outputSHA256?.toUpperCase() === k08Media?.sha256 && pixel.outputSHA256?.toUpperCase() === k08Media?.localSHA256 && pixel.width === spec.images.K08.naturalWidth && pixel.height === spec.images.K08.naturalHeight && pixel.differences?.outsideROIPixelDifferences === 0 && pixel.differences?.zeroMaskPixelDifferences === 0, 'K08 phone-only restoration report does not match the selected PNG or preserve outside pixels');
    const cleanup = await readJSON(cleanupFile);
    const deletedExist = [];
    const changedPreserved = [];
    const cleanupStructure = Array.isArray(cleanup.files) && cleanup.files.length === 16 && new Set(cleanup.files.map((item) => resolve(item.path))).size === 16 && cleanup.files.every((item) => item.removed === true && Number.isInteger(item.bytes) && item.bytes > 0 && /^[A-Fa-f0-9]{64}$/.test(item.sha256 || '')) && cleanup.removedBytes === cleanup.files.reduce((sum, item) => sum + item.bytes, 0) && Array.isArray(cleanup.preserved) && cleanup.preserved.length === 23 && new Set(cleanup.preserved.map((item) => resolve(item.path))).size === 23 && cleanup.preserved.every((item) => /^[A-Fa-f0-9]{64}$/.test(item.sha256 || ''));
    check(cleanupStructure, 'Cleanup manifest must contain the exact 16 distinct removed file records and 23 distinct preserved source records');
    for (const item of cleanup.files || []) {
      const file = resolve(item.path);
      const scope = relative(root, file);
      if (!check(scope && !scope.startsWith('..') && !/^[A-Za-z]:/.test(scope), 'Cleanup manifest path escaped FilmRoot')) continue;
      try { await access(file); deletedExist.push(file); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    for (const item of cleanup.preserved || []) {
      const file = resolve(item.path);
      const scope = relative(root, file);
      if (!check(scope && !scope.startsWith('..') && !/^[A-Za-z]:/.test(scope), 'Preserved source manifest path escaped FilmRoot')) continue;
      if (sha256(await readFile(file)) !== item.sha256?.toUpperCase()) changedPreserved.push(item.path);
    }
    report.localCleanup = { removedCount: cleanup.removedCount, removedBytes: cleanup.removedBytes, preservedCount: cleanup.preserved?.length, manifestStructurePassed: cleanupStructure, deletedFilesStillPresent: deletedExist, changedPreservedFiles: changedPreserved, pass: cleanupStructure && cleanup.removedCount === 16 && deletedExist.length === 0 && changedPreserved.length === 0 };
    check(report.localCleanup.pass && cleanup.status === '已完成' && cleanup.preservationPassed === true, 'The 16 discarded PNGs or preserved source files do not match the completed cleanup manifest');
    report.viewport = project.viewport;
  } catch (error) { errors.push('Verification read/decode failed: ' + error.message); }
  report.pass = errors.length === 0;
  const projectOutput = join(ROOT, 'canvas-classroom-v09.json');
  const verificationOutput = join(ROOT, 'canvas-classroom-v09-verification.json');
  if (project) await writeFile(projectOutput, JSON.stringify(project, null, 2) + '\n', 'utf8');
  await writeFile(verificationOutput, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { report, projectOutput: project ? projectOutput : null, verificationOutput };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = {};
  for (let index = 2; index < process.argv.length; index += 2) {
    if (!process.argv[index].startsWith('--') || !process.argv[index + 1]) throw new Error('Expected --option value pairs');
    args[process.argv[index].slice(2).replaceAll('-', '').toLowerCase()] = process.argv[index + 1];
  }
  const result = await verifyClassroom({ exportZip: args.exportzip, filmRoot: args.filmroot, baselineFile: args.baseline || join(ROOT, 'cleanup-baseline-live.json'), policyFile: args.policy || join(ROOT, 'policy.json'), planFile: args.plan || join(ROOT, 'plan.json'), specFile: args.spec || join(ROOT, 'verification-spec-v09.json'), liveFile: args.live, pixelFile: args.pixel || join(ROOT, 'K08_phone_fixed-verification.json'), cleanupFile: args.cleanup || join(args.filmroot, '03_assets', 'cleanup-abandoned-v09.json') });
  console.log(JSON.stringify({ pass: result.report.pass, counts: result.report.counts, exactMediaHashes: result.report.exactMediaHashes, protectedNodesUnchanged: result.report.protectedNodesUnchanged, protectedConnectionsUnchanged: result.report.protectedConnectionsUnchanged, newImageChecks: result.report.newImageChecks, newResultEdges: result.report.newResultEdges, localCleanup: result.report.localCleanup, errors: result.report.errors, projectOutput: result.projectOutput, verificationOutput: result.verificationOutput }));
  if (!result.report.pass) process.exitCode = 1;
}
