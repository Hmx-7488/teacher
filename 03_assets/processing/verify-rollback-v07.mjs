import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { unzipSync } = require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/fflate');
const sharp = require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const WORKSPACE_DIR = dirname(fileURLToPath(import.meta.url));
const PROJECT_ID = 'canvas-WDJgOmkLjskTb1IL1TzNW';
const NOTE_ID = 'text-stairs-restored-v07';
const DEFAULT_BASELINE = 'E:/develop/AIGC/亡师课堂/03_assets/canvas-stairs-v05.json';
const ORIGINALS = [
  { label: 'K03', title: 'K03_初次牵手_master_v02.png', id: 'image-vChyah9O7g1kAKTtbT2qJ', sha256: 'EC375E4F5547D3C58BC6556A035C33DE9D68F546D7642B12E599742A6512F5C2' },
  { label: 'K04', title: 'K04_三人牵手链_master_v03.png', id: 'image-Wx-BMUs0ZXzFLQgJjulVw', sha256: 'B93CB2EAFBDDD74178831F8602D21EFB21CD15FFACF64909BE642122CFFDAB4A' },
  { label: 'K05', title: 'K05_教室门外窥课_master_v02.png', id: 'image-6Q-o_9eq9iFot_1XaGEhR', sha256: '2C467C88C7689BFF45E1ADDC5B813C1C752ABE3E59234EF7F91EF08C9073B620' }
];
const sha256 = (data) => createHash('sha256').update(data).digest('hex').toUpperCase();
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
const parseJSON = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''));

// Reads a genuine browser ZIP and original PNGs. Outputs only beside this script.
export async function verifyRollback({ ExportZip, Baseline = DEFAULT_BASELINE, FilmRoot, NewK03, NewK04 }) {
  if (![ExportZip, FilmRoot, NewK03, NewK04].every((value) => typeof value === 'string' && value.length)) throw new Error('Required: ExportZip, FilmRoot, NewK03, NewK04');
  const filmRoot = resolve(FilmRoot);
  const scope = relative(filmRoot, WORKSPACE_DIR);
  if (scope === '' || (!scope.startsWith('..') && !/^[A-Za-z]:/.test(scope))) throw new Error('Verifier output must stay outside FilmRoot');
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); return Boolean(condition); };
  const report = {
    version: 'assets-v07', projectId: PROJECT_ID, selectionStatus: '原版恢复',
    verifiedAt: new Date().toISOString(), exportZip: resolve(ExportZip), baseline: resolve(Baseline),
    nodeCount: null, connectionCount: null, imageCount: null, configCount: null,
    original64NodesUnchanged: false, original78EdgesUnchanged: false,
    exactMediaHashes: 0, all19ConfigsIdle: false, videoOutputs: null,
    restoredNoteId: NOTE_ID, restoredNoteCheck: null, restoredOriginalImages: [],
    newImageIds: [NewK03, NewK04], newImageChecks: [], newResultEdges: [],
    duplicateNodeIds: [], duplicateConnectionIds: [], missingConnectionEndpoints: [],
    entries: [], errors, pass: false
  };
  let baseline = null;
  let project = null;
  let archive = null;
  let exportedItem = null;
  try {
    const parsed = parseJSON(await readFile(resolve(Baseline)));
    baseline = parsed.projects?.find((item) => item.project?.id === PROJECT_ID)?.project || parsed.snapshot || parsed;
    check((baseline.id || baseline.projectId) === PROJECT_ID, 'Baseline project ID mismatch');
    check(Array.isArray(baseline.nodes) && baseline.nodes.length === 64, 'Baseline must contain exactly 64 nodes');
    check(Array.isArray(baseline.connections) && baseline.connections.length === 78, 'Baseline must contain exactly 78 connections');
    check(Array.isArray(baseline.nodes) && new Set(baseline.nodes.map((node) => node.id)).size === 64, 'Baseline node IDs must be unique');
    check(Array.isArray(baseline.connections) && new Set(baseline.connections.map((edge) => edge.id)).size === 78, 'Baseline connection IDs must be unique');
  } catch (error) { errors.push('Baseline read/parse failed: ' + error.message); }
  try {
    const zipBytes = await readFile(resolve(ExportZip));
    report.archiveSHA256 = sha256(zipBytes);
    archive = unzipSync(zipBytes, { filter: (entry) => entry.name === 'projects.json' || entry.name.startsWith('projects/' + PROJECT_ID + '/files/') });
    if (!archive['projects.json']) throw new Error('ZIP does not contain projects.json');
    const exported = parseJSON(archive['projects.json']);
    check(exported.app === 'vozeb-pro-canvas', 'Unexpected ZIP application format');
    check(exported.version === 3, 'Unexpected ZIP export version');
    const matches = Array.isArray(exported.projects) ? exported.projects.filter((item) => item.project?.id === PROJECT_ID) : [];
    check(matches.length === 1, 'ZIP must contain exactly one record for the designated project');
    exportedItem = matches[0] || null;
    project = exportedItem?.project || null;
  } catch (error) { errors.push('ZIP read/parse failed: ' + error.message); }

  if (project) {
    const nodes = Array.isArray(project.nodes) ? project.nodes : [];
    const connections = Array.isArray(project.connections) ? project.connections : [];
    check(Array.isArray(project.nodes), 'Project nodes is not an array');
    check(Array.isArray(project.connections), 'Project connections is not an array');
    report.nodeCount = nodes.length;
    report.connectionCount = connections.length;
    check(nodes.length === 67, 'Expected 67 nodes; observed ' + nodes.length);
    check(connections.length === 80, 'Expected 80 connections; observed ' + connections.length);
    const nodeMap = new Map();
    for (const node of nodes) {
      if (typeof node.id !== 'string' || !node.id) errors.push('Node with missing/invalid ID');
      if (nodeMap.has(node.id)) report.duplicateNodeIds.push(node.id);
      nodeMap.set(node.id, node);
    }
    const edgeMap = new Map();
    for (const edge of connections) {
      if (typeof edge.id !== 'string' || !edge.id) errors.push('Connection with missing/invalid ID');
      if (edgeMap.has(edge.id)) report.duplicateConnectionIds.push(edge.id);
      edgeMap.set(edge.id, edge);
      if (!nodeMap.has(edge.fromNodeId) || !nodeMap.has(edge.toNodeId)) report.missingConnectionEndpoints.push(edge.id);
    }
    check(report.duplicateNodeIds.length === 0, 'Duplicate node IDs found');
    check(report.duplicateConnectionIds.length === 0, 'Duplicate connection IDs found');
    check(report.missingConnectionEndpoints.length === 0, 'Connections with missing endpoints found');
    if (baseline && Array.isArray(baseline.nodes)) {
      const changed = baseline.nodes.filter((node) => canonical(nodeMap.get(node.id)) !== canonical(node)).map((node) => node.id);
      report.changedOriginalNodeIds = changed;
      report.original64NodesUnchanged = baseline.nodes.length === 64 && changed.length === 0;
      check(report.original64NodesUnchanged, 'Original nodes missing or changed: ' + changed.join(', '));
    }
    if (baseline && Array.isArray(baseline.connections)) {
      const changed = baseline.connections.filter((edge) => canonical(edgeMap.get(edge.id)) !== canonical(edge)).map((edge) => edge.id);
      report.changedOriginalConnectionIds = changed;
      report.original78EdgesUnchanged = baseline.connections.length === 78 && changed.length === 0;
      check(report.original78EdgesUnchanged, 'Original connections missing or changed: ' + changed.join(', '));
    }
    const baselineNodes = Array.isArray(baseline?.nodes) ? baseline.nodes : [];
    const baselineEdges = Array.isArray(baseline?.connections) ? baseline.connections : [];
    const oldNodeIds = new Set(baselineNodes.map((node) => node.id));
    const addedNodes = nodes.filter((node) => !oldNodeIds.has(node.id));
    report.addedNodeIds = addedNodes.map((node) => node.id);
    check(NewK03 !== NewK04 && !oldNodeIds.has(NewK03) && !oldNodeIds.has(NewK04), 'New restored K03/K04 IDs must be distinct and absent from baseline');
    check(addedNodes.length === 3 && addedNodes.filter((node) => node.type === 'text' && node.id === NOTE_ID).length === 1 && addedNodes.filter((node) => node.type === 'image').length === 2, 'Expected only two restored image copies and one designated restoration text node');
    check(addedNodes.some((node) => node.id === NewK03) && addedNodes.some((node) => node.id === NewK04), 'Designated new original K03/K04 image copies were not both added');
    const note = nodeMap.get(NOTE_ID);
    const notePass = Boolean(note && !oldNodeIds.has(NOTE_ID) && note.type === 'text' && typeof note.metadata?.content === 'string' && note.metadata.content.trim().length > 0 && note.position?.x === 3200 && note.position?.y === 5100);
    report.restoredNoteCheck = { id: NOTE_ID, type: note?.type, title: note?.title, position: note?.position, nonemptyContent: typeof note?.metadata?.content === 'string' && note.metadata.content.trim().length > 0, pass: notePass };
    check(notePass, 'Restoration text node is missing, pre-existing, wrong type, empty or at the wrong position');
    const oldEdgeIds = new Set(baselineEdges.map((edge) => edge.id));
    const addedEdges = connections.filter((edge) => !oldEdgeIds.has(edge.id));
    report.addedConnectionIds = addedEdges.map((edge) => edge.id);
    check(addedEdges.length === 2, 'Expected exactly two new configuration-to-restored-result connections');
    for (const [spec, id, x, source] of [
      [ORIGINALS[0], NewK03, 3200, 'config-film-workflow-v01-K03-image'],
      [ORIGINALS[1], NewK04, 3900, 'config-film-workflow-v01-K04-image']
    ]) {
      const node = nodeMap.get(id);
      const item = { id, label: spec.label, title: node?.title, exists: Boolean(node), type: node?.type, status: node?.metadata?.status, x: node?.position?.x, y: node?.position?.y, width: node?.width, height: node?.height, naturalWidth: node?.metadata?.naturalWidth, naturalHeight: node?.metadata?.naturalHeight, expectedSHA256: spec.sha256 };
      item.pass = Boolean(node && node.type === 'image' && node.title === spec.title && node.metadata?.status === 'success' && node.metadata?.naturalWidth === 1672 && node.metadata?.naturalHeight === 941 && node.position?.x === x && node.position?.y === 5400 && node.width === 640);
      report.newImageChecks.push(item);
      check(item.pass, spec.label + ' restored image copy identity/title/status/dimensions/position/width mismatch');
      const edges = connections.filter((edge) => edge.fromNodeId === source && edge.toNodeId === id);
      const edgePass = edges.length === 1 && addedEdges.some((edge) => edge.id === edges[0]?.id);
      report.newResultEdges.push({ label: spec.label, source, target: id, ids: edges.map((edge) => edge.id), pass: edgePass });
      check(edgePass, spec.label + ' must have exactly one new configuration-to-restored-result connection');
    }

    for (const spec of ORIGINALS) {
      const matches = baselineNodes.filter((node) => node.title === spec.title);
      const original = matches[0];
      const current = original ? nodeMap.get(original.id) : null;
      const pass = matches.length === 1 && original.id === spec.id && current?.id === spec.id && current?.title === spec.title && current?.type === 'image' && current?.metadata?.status === 'success' && current?.metadata?.naturalWidth === 1672 && current?.metadata?.naturalHeight === 941 && canonical(current) === canonical(original);
      report.restoredOriginalImages.push({ label: spec.label, id: original?.id, title: spec.title, position: current?.position, width: current?.width, height: current?.height, expectedSHA256: spec.sha256, objectUnchanged: canonical(current) === canonical(original), pass });
      check(pass, spec.label + ' original image identity/title/status/dimensions/object mismatch');
    }
    const images = nodes.filter((node) => node.type === 'image');
    report.imageCount = images.length;
    check(images.length === 21, 'Expected exactly 21 image nodes');
    const configs = nodes.filter((node) => node.type === 'config');
    report.configCount = configs.length;
    report.nonIdleConfigIds = configs.filter((node) => node.metadata?.status !== 'idle').map((node) => node.id);
    report.all19ConfigsIdle = configs.length === 19 && report.nonIdleConfigIds.length === 0;
    check(report.all19ConfigsIdle, 'Expected 19 idle configuration nodes');
    report.videoOutputs = nodes.filter((node) => node.type === 'video').length;
    check(report.videoOutputs === 0, 'Unexpected video output nodes');
    const mediaRecords = Array.isArray(exportedItem.files) ? exportedItem.files : [];
    check(Array.isArray(exportedItem.files), 'Export media manifest is missing');
    const mediaDirectory = resolve(filmRoot, '03_assets', 'images');
    for (const node of images) {
      const entry = { nodeId: node.id, title: node.title, storageKey: node.metadata?.storageKey, pass: false };
      const before = errors.length;
      const key = node.metadata?.storageKey;
      const safeTitle = typeof node.title === 'string' && basename(node.title) === node.title && !/[\\/:]/.test(node.title) && node.title.toLowerCase().endsWith('.png');
      check(safeTitle, 'Invalid local PNG filename for image ' + node.id);
      const keyValid = typeof key === 'string' && key.startsWith('permanent/') && !key.includes('..') && !key.includes('\\');
      check(keyValid, 'Invalid permanent storageKey for image ' + node.id);
      if (safeTitle && keyValid) {
        const localFile = resolve(mediaDirectory, node.title);
        const relativePath = relative(mediaDirectory, localFile);
        check(relativePath && !relativePath.startsWith('..') && !/^[A-Za-z]:/.test(relativePath), 'Local file escaped images directory: ' + node.id);
        const zipPath = 'projects/' + PROJECT_ID + '/files/' + key.replaceAll('/', '_') + '.png';
        entry.localFile = localFile;
        entry.zipEntry = zipPath;
        const matching = mediaRecords.filter((file) => file.storageKey === key);
        check(matching.length === 1, 'Media manifest must contain one record for ' + node.id);
        if (matching.length === 1) check(matching[0].path === zipPath, 'Unexpected ZIP media path for ' + node.id);
        const zipped = archive[zipPath];
        check(Boolean(zipped), 'ZIP media entry missing for ' + node.id);
        let local;
        try { local = await readFile(localFile); } catch (error) { errors.push('Local image read failed for ' + node.id + ': ' + error.message); }
        if (zipped) {
          entry.bytes = zipped.byteLength;
          entry.sha256 = sha256(zipped);
          if (matching.length === 1) check(matching[0].bytes === zipped.byteLength && matching[0].mimeType === 'image/png', 'ZIP media bytes/MIME mismatch for ' + node.id);
        }
        if (local) { entry.localBytes = local.byteLength; entry.localSHA256 = sha256(local); }
        if (zipped && local) check(entry.sha256 === entry.localSHA256, 'SHA256 mismatch for ' + node.id);
        const spec = ORIGINALS.find((item) => item.id === node.id) || (node.id === NewK03 ? ORIGINALS[0] : node.id === NewK04 ? ORIGINALS[1] : null);
        if (spec) {
          check(entry.sha256 === spec.sha256 && entry.localSHA256 === spec.sha256, 'Original approved PNG SHA256 mismatch for ' + spec.label);
          if (zipped) {
            try {
              const dimensions = await sharp(Buffer.from(zipped)).metadata();
              entry.originalPNGDimensions = { width: dimensions.width, height: dimensions.height, format: dimensions.format };
              check(dimensions.format === 'png' && dimensions.width === 1672 && dimensions.height === 941, 'Actual original PNG dimensions/format mismatch for ' + spec.label);
            } catch (error) { errors.push('Original PNG decode failed for ' + spec.label + ': ' + error.message); }
          }
        }
      }
      entry.pass = errors.length === before;
      if (entry.pass && entry.sha256 && entry.sha256 === entry.localSHA256) report.exactMediaHashes++;
      report.entries.push(entry);
    }
    check(report.exactMediaHashes === 21, 'All 21 image byte hashes must match; exact matches: ' + report.exactMediaHashes);
    for (const item of report.restoredOriginalImages) {
      const entry = report.entries.find((candidate) => candidate.nodeId === item.id);
      item.sha256 = entry?.sha256;
      item.localSHA256 = entry?.localSHA256;
      item.originalPNGDimensions = entry?.originalPNGDimensions;
      item.pass = item.pass && entry?.pass === true && item.sha256 === item.expectedSHA256 && item.localSHA256 === item.expectedSHA256;
    }
    check(report.restoredOriginalImages.length === 3 && report.restoredOriginalImages.every((item) => item.pass), 'All three original selected images must pass identity and byte verification');
    for (const item of report.newImageChecks) {
      const entry = report.entries.find((candidate) => candidate.nodeId === item.id);
      item.sha256 = entry?.sha256;
      item.localSHA256 = entry?.localSHA256;
      item.originalPNGDimensions = entry?.originalPNGDimensions;
      item.pass = item.pass && entry?.pass === true && item.sha256 === item.expectedSHA256 && item.localSHA256 === item.expectedSHA256;
    }
    check(report.newImageChecks.length === 2 && report.newImageChecks.every((item) => item.pass), 'Both new restored original image copies must pass exact original PNG verification');
    report.viewport = project.viewport;
  } else errors.push('No valid target project could be loaded');
  report.pass = errors.length === 0;
  const projectOutput = join(WORKSPACE_DIR, 'canvas-restored-v07.json');
  const verificationOutput = join(WORKSPACE_DIR, 'canvas-restored-v07-verification.json');
  if (project) await writeFile(projectOutput, JSON.stringify(project, null, 2) + '\n', 'utf8');
  await writeFile(verificationOutput, JSON.stringify(report, null, 2) + '\n', 'utf8');
  return { report, projectOutput: project ? projectOutput : null, verificationOutput };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = {};
  for (let i = 2; i < process.argv.length; i += 2) {
    const key = process.argv[i];
    if (!key.startsWith('--') || !process.argv[i + 1]) throw new Error('Expected --option value pairs');
    args[key.slice(2).replaceAll('-', '').toLowerCase()] = process.argv[i + 1];
  }
  const result = await verifyRollback({ ExportZip: args.exportzip, Baseline: args.baseline || DEFAULT_BASELINE, FilmRoot: args.filmroot, NewK03: args.newk03, NewK04: args.newk04 });
  console.log(JSON.stringify({ pass: result.report.pass, nodeCount: result.report.nodeCount, connectionCount: result.report.connectionCount, exactMediaHashes: result.report.exactMediaHashes, original64NodesUnchanged: result.report.original64NodesUnchanged, original78EdgesUnchanged: result.report.original78EdgesUnchanged, restoredOriginalImages: result.report.restoredOriginalImages, newImageChecks: result.report.newImageChecks, errors: result.report.errors, projectOutput: result.projectOutput, verificationOutput: result.verificationOutput }));
  if (!result.report.pass) process.exitCode = 1;
}
