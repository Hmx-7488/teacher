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
const NOTE_ID = 'text-background-fixed-v08';
const DEFAULT_BASELINE = 'E:/develop/AIGC/亡师课堂/03_assets/canvas-restored-v07.json';
const BACKGROUND_SHA256 = '600E62FE3E9504AA872006A1DFFD71B50AF01344D26CABEEA05FBBD407780790';
const K03_SELECTED_SHA256 = '4315F1B691531CF6B4F4D5B5003ED2159C377CFE310E0F2A7EBA0DBB18E582D3';
const K04_SELECTED_SHA256 = '7073092138880201E8EEEACEF3F4DFC8812F71DB51519CB2044AA9F660927007';
const normalizedHash = (value) => typeof value === 'string' ? value.toUpperCase() : null;
const DISPLAY_HEIGHT = 640 * 941 / 1672;
const close = (value, expected) => typeof value === 'number' && Number.isFinite(value) && Math.abs(value - expected) < 0.001;
const sha256 = (data) => createHash('sha256').update(data).digest('hex').toUpperCase();
const canonical = (value) => JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]])) : item);
const parseJSON = (bytes) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''));

// Reads a genuine browser export and source PNGs; writes only beside this script.
export async function verifyBackground({ ExportZip, Baseline = DEFAULT_BASELINE, FilmRoot, NewK03, NewK04, Background }) {
  if (![ExportZip, FilmRoot, NewK03, NewK04, Background].every((value) => typeof value === 'string' && value.length)) throw new Error('Required: ExportZip, FilmRoot, NewK03, NewK04, Background');
  const filmRoot = resolve(FilmRoot);
  const scope = relative(filmRoot, WORKSPACE_DIR);
  if (scope === '' || (!scope.startsWith('..') && !/^[A-Za-z]:/.test(scope))) throw new Error('Verifier output must stay outside FilmRoot');
  const errors = [];
  const check = (condition, message) => { if (!condition) errors.push(message); return Boolean(condition); };
  const specs = [
    { label: 'K03', id: NewK03, title: 'K03_初次牵手_master_v04.png', x: 3200, source: 'config-film-workflow-v01-K03-image', sha256: K03_SELECTED_SHA256 },
    { label: 'K04', id: NewK04, title: 'K04_三人牵手链_master_v05.png', x: 3900, source: 'config-film-workflow-v01-K04-image', sha256: K04_SELECTED_SHA256 },
    { label: 'Background', id: Background, title: 'ENV04_折返楼梯_用户背景_v01.png', x: 4600, sha256: BACKGROUND_SHA256 }
  ];
  const report = {
    version: 'assets-v08', projectId: PROJECT_ID, reviewStatus: '固定背景替换 · 待人工确认',
    verifiedAt: new Date().toISOString(), exportZip: resolve(ExportZip), baseline: resolve(Baseline),
    nodeCount: null, connectionCount: null, imageCount: null, configCount: null,
    original67NodesUnchanged: false, original80EdgesUnchanged: false,
    exactMediaHashes: 0, all19ConfigsIdle: false, videoOutputs: null,
    explanatoryNoteId: NOTE_ID, explanatoryNoteCheck: null,
    newImageIds: [NewK03, NewK04, Background], newImageChecks: [], newResultEdges: [],
    backgroundExpectedSHA256: BACKGROUND_SHA256,
    pixelReports: { included: false, allPassed: false, checks: [], scope: 'Fixed background outside the subject/shadow mask, protected face cores, and selected PNG identity; does not assert all subject pixels are unchanged.' },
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
    check(Array.isArray(baseline.nodes) && baseline.nodes.length === 67, 'Baseline must contain exactly 67 nodes');
    check(Array.isArray(baseline.connections) && baseline.connections.length === 80, 'Baseline must contain exactly 80 connections');
    check(Array.isArray(baseline.nodes) && new Set(baseline.nodes.map((node) => node.id)).size === 67, 'Baseline node IDs must be unique');
    check(Array.isArray(baseline.connections) && new Set(baseline.connections.map((edge) => edge.id)).size === 80, 'Baseline connection IDs must be unique');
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
    check(nodes.length === 71, 'Expected 71 nodes; observed ' + nodes.length);
    check(connections.length === 82, 'Expected 82 connections; observed ' + connections.length);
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
      report.original67NodesUnchanged = baseline.nodes.length === 67 && changed.length === 0;
      check(report.original67NodesUnchanged, 'Original nodes missing or changed: ' + changed.join(', '));
    }
    if (baseline && Array.isArray(baseline.connections)) {
      const changed = baseline.connections.filter((edge) => canonical(edgeMap.get(edge.id)) !== canonical(edge)).map((edge) => edge.id);
      report.changedOriginalConnectionIds = changed;
      report.original80EdgesUnchanged = baseline.connections.length === 80 && changed.length === 0;
      check(report.original80EdgesUnchanged, 'Original connections missing or changed: ' + changed.join(', '));
    }
    const baselineNodes = Array.isArray(baseline?.nodes) ? baseline.nodes : [];
    const baselineEdges = Array.isArray(baseline?.connections) ? baseline.connections : [];
    const oldNodeIds = new Set(baselineNodes.map((node) => node.id));
    const addedNodes = nodes.filter((node) => !oldNodeIds.has(node.id));
    report.addedNodeIds = addedNodes.map((node) => node.id);
    check(new Set(specs.map((spec) => spec.id)).size === 3 && specs.every((spec) => !oldNodeIds.has(spec.id) && spec.id !== NOTE_ID), 'New K03/K04/background IDs must be distinct and absent from baseline');
    check(addedNodes.length === 4 && addedNodes.filter((node) => node.type === 'text' && node.id === NOTE_ID).length === 1 && addedNodes.filter((node) => node.type === 'image').length === 3, 'Expected only three new image nodes and one designated explanatory text node');
    check(specs.every((spec) => addedNodes.some((node) => node.id === spec.id)), 'All designated new images must be newly added');
    const note = nodeMap.get(NOTE_ID);
    const notePass = Boolean(note && !oldNodeIds.has(NOTE_ID) && note.type === 'text' && typeof note.metadata?.content === 'string' && note.metadata.content.trim().length > 0 && note.position?.x === 3200 && note.position?.y === 5800 && note.width === 1340 && note.height === 230);
    report.explanatoryNoteCheck = { id: NOTE_ID, type: note?.type, title: note?.title, position: note?.position, width: note?.width, height: note?.height, nonemptyContent: typeof note?.metadata?.content === 'string' && note.metadata.content.trim().length > 0, pass: notePass };
    check(notePass, 'Explanatory note is missing, pre-existing, wrong type, empty or has the wrong geometry');
    const oldEdgeIds = new Set(baselineEdges.map((edge) => edge.id));
    const addedEdges = connections.filter((edge) => !oldEdgeIds.has(edge.id));
    report.addedConnectionIds = addedEdges.map((edge) => edge.id);
    check(addedEdges.length === 2, 'Expected exactly two new configuration-to-result connections');
    for (const spec of specs) {
      const node = nodeMap.get(spec.id);
      const item = { id: spec.id, label: spec.label, title: node?.title, exists: Boolean(node), type: node?.type, status: node?.metadata?.status, x: node?.position?.x, y: node?.position?.y, width: node?.width, height: node?.height, naturalWidth: node?.metadata?.naturalWidth, naturalHeight: node?.metadata?.naturalHeight, expectedSHA256: spec.sha256 || null };
      item.pass = Boolean(node && node.type === 'image' && node.title === spec.title && node.metadata?.status === 'success' && node.metadata?.naturalWidth === 1672 && node.metadata?.naturalHeight === 941 && node.position?.x === spec.x && node.position?.y === 6100 && node.width === 640 && close(node.height, DISPLAY_HEIGHT));
      report.newImageChecks.push(item);
      check(item.pass, spec.label + ' new image title/status/dimensions/position/geometry mismatch');
      if (spec.source) {
        const edges = connections.filter((edge) => edge.fromNodeId === spec.source && edge.toNodeId === spec.id);
        const edgePass = edges.length === 1 && addedEdges.some((edge) => edge.id === edges[0]?.id);
        report.newResultEdges.push({ label: spec.label, source: spec.source, target: spec.id, ids: edges.map((edge) => edge.id), pass: edgePass });
        check(edgePass, spec.label + ' must have exactly one new configuration-to-result connection');
      }
    }
    const images = nodes.filter((node) => node.type === 'image');
    report.imageCount = images.length;
    check(images.length === 24, 'Expected exactly 24 image nodes');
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
        const spec = specs.find((item) => item.id === node.id);
        if (spec?.sha256) check(entry.sha256 === spec.sha256 && entry.localSHA256 === spec.sha256, spec.label + ' selected PNG SHA256 mismatch');
        if (spec && zipped) {
          try {
            const dimensions = await sharp(Buffer.from(zipped)).metadata();
            entry.originalPNGDimensions = { width: dimensions.width, height: dimensions.height, format: dimensions.format };
            check(dimensions.format === 'png' && dimensions.width === 1672 && dimensions.height === 941, 'Actual new PNG dimensions/format mismatch for ' + spec.label);
          } catch (error) { errors.push('New PNG decode failed for ' + spec.label + ': ' + error.message); }
        }
      }
      entry.pass = errors.length === before;
      if (entry.pass && entry.sha256 && entry.sha256 === entry.localSHA256) report.exactMediaHashes++;
      report.entries.push(entry);
    }
    check(report.exactMediaHashes === 24, 'All 24 image byte hashes must match; exact matches: ' + report.exactMediaHashes);
    for (const item of report.newImageChecks) {
      const entry = report.entries.find((candidate) => candidate.nodeId === item.id);
      item.sha256 = entry?.sha256;
      item.localSHA256 = entry?.localSHA256;
      item.originalPNGDimensions = entry?.originalPNGDimensions;
      item.pass = item.pass && entry?.pass === true && item.sha256 === item.localSHA256 && (!item.expectedSHA256 || item.sha256 === item.expectedSHA256);
    }
    check(report.newImageChecks.length === 3 && report.newImageChecks.every((item) => item.pass), 'All three new images must pass geometry and exact byte verification');
    report.pixelReports.included = true;
    const backgroundEntry = report.entries.find((entry) => entry.nodeId === Background);
    for (const pixelSpec of [
      { label: 'K03', id: NewK03, filename: 'K03_background-v08-verification.json', selectedSHA256: K03_SELECTED_SHA256, originalSHA256: 'EC375E4F5547D3C58BC6556A035C33DE9D68F546D7642B12E599742A6512F5C2', originalTitle: 'K03_初次牵手_master_v02.png', outsideKey: 'outsideSubjectAndShadowPixelDifferences' },
      { label: 'K04', id: NewK04, filename: 'K04_background-v08-verification.json', selectedSHA256: K04_SELECTED_SHA256, originalSHA256: 'B93CB2EAFBDDD74178831F8602D21EFB21CD15FFACF64909BE642122CFFDAB4A', originalTitle: 'K04_三人牵手链_master_v03.png', outsideKey: 'outsideSubjectPixelDifferences' }
    ]) {
      const before = errors.length;
      const path = resolve(filmRoot, '03_assets', 'processing', pixelSpec.filename);
      const item = { label: pixelSpec.label, nodeId: pixelSpec.id, path, outsideCheckField: pixelSpec.outsideKey, expectedSelectedSHA256: pixelSpec.selectedSHA256, pass: false };
      try {
        const bytes = await readFile(path);
        item.reportFileSHA256 = sha256(bytes);
        const saved = parseJSON(bytes);
        item.reportName = saved.name;
        item.reportPass = saved.pass;
        item.outputSHA256 = normalizedHash(saved.outputSHA256);
        item.backgroundSHA256 = normalizedHash(saved.backgroundSHA256);
        item.originalSHA256 = normalizedHash(saved.originalSHA256);
        item.outsidePixelDifferences = saved[pixelSpec.outsideKey];
        item.facePixelDifferences = saved.facePixelDifferences;
        item.protectedFacePixels = saved.facePixels;
        item.width = saved.width;
        item.height = saved.height;
        const imageEntry = report.entries.find((entry) => entry.nodeId === pixelSpec.id);
        const originalEntries = report.entries.filter((entry) => entry.title === pixelSpec.originalTitle);
        check(saved.pass === true, pixelSpec.label + ' saved pixel report must declare pass:true');
        check(saved.width === 1672 && saved.height === 941, pixelSpec.label + ' pixel-report dimensions mismatch');
        check(saved[pixelSpec.outsideKey] === 0, pixelSpec.label + ' must have zero pixel differences outside the defined subject/shadow region');
        check(saved.facePixelDifferences === 0 && typeof saved.facePixels === 'number' && saved.facePixels > 0, pixelSpec.label + ' must have zero protected face-core differences over a nonempty region');
        check(item.outputSHA256 === pixelSpec.selectedSHA256 && item.outputSHA256 === imageEntry?.sha256 && item.outputSHA256 === imageEntry?.localSHA256, pixelSpec.label + ' saved pixel-report output SHA256 must match the selected ZIP and local PNG');
        check(item.backgroundSHA256 === BACKGROUND_SHA256 && item.backgroundSHA256 === backgroundEntry?.sha256 && item.backgroundSHA256 === backgroundEntry?.localSHA256, pixelSpec.label + ' saved pixel-report background SHA256 must match the fixed background');
        check(item.originalSHA256 === pixelSpec.originalSHA256 && originalEntries.length > 0 && originalEntries.every((entry) => entry.sha256 === item.originalSHA256 && entry.localSHA256 === item.originalSHA256), pixelSpec.label + ' saved pixel-report original SHA256 must match retained original PNGs');
      } catch (error) { errors.push(pixelSpec.label + ' pixel-report read/parse failed: ' + error.message); }
      item.pass = errors.length === before;
      report.pixelReports.checks.push(item);
    }
    report.pixelReports.allPassed = report.pixelReports.checks.length === 2 && report.pixelReports.checks.every((item) => item.pass);
    check(report.pixelReports.allPassed, 'Both saved pixel-composition reports must match the selected assets and pass their stated checks');
    report.viewport = project.viewport;
  } else errors.push('No valid target project could be loaded');
  report.pass = errors.length === 0;
  const projectOutput = join(WORKSPACE_DIR, 'canvas-background-v08.json');
  const verificationOutput = join(WORKSPACE_DIR, 'canvas-background-v08-verification.json');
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
  const result = await verifyBackground({ ExportZip: args.exportzip, Baseline: args.baseline || DEFAULT_BASELINE, FilmRoot: args.filmroot, NewK03: args.newk03, NewK04: args.newk04, Background: args.background });
  console.log(JSON.stringify({ pass: result.report.pass, nodeCount: result.report.nodeCount, connectionCount: result.report.connectionCount, exactMediaHashes: result.report.exactMediaHashes, original67NodesUnchanged: result.report.original67NodesUnchanged, original80EdgesUnchanged: result.report.original80EdgesUnchanged, newImageChecks: result.report.newImageChecks, pixelReports: result.report.pixelReports, errors: result.report.errors, projectOutput: result.projectOutput, verificationOutput: result.verificationOutput }));
  if (!result.report.pass) process.exitCode = 1;
}
