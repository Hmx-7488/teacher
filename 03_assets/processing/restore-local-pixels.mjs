import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const sharp = require('E:/develop/AIGC/VOZEB/VOZEB-PRO/web/node_modules/sharp');
const hash = (buffer) => createHash('sha256').update(buffer).digest('hex');
const samePath = (a, b) => resolve(a).toLowerCase() === resolve(b).toLowerCase();

function polygonList(value, label, width, height, required = false) {
  const list = value || [];
  if (!Array.isArray(list) || (required && !list.length)) throw new Error(`${label} must be a nonempty polygon array`);
  return list.map((polygon) => {
    if (!Array.isArray(polygon) || polygon.length < 3) throw new Error(`${label} polygon needs at least three points`);
    for (const point of polygon) {
      if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite) || point[0] < 0 || point[1] < 0 || point[0] > width || point[1] > height) throw new Error(`${label} point is outside the image`);
    }
    return polygon;
  });
}

function inside(x, y, polygon) {
  let hit = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j];
    const [bx, by] = polygon[i];
    const cross = (x - ax) * (by - ay) - (y - ay) * (bx - ax);
    if (cross === 0 && x >= Math.min(ax, bx) && x <= Math.max(ax, bx) && y >= Math.min(ay, by) && y <= Math.max(ay, by)) return true;
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) hit = !hit;
  }
  return hit;
}

function edgeDistance(x, y, polygon, width, height) {
  let result = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j];
    const [bx, by] = polygon[i];
    if ((ax === 0 && bx === 0) || (ax === width && bx === width) || (ay === 0 && by === 0) || (ay === height && by === height)) continue;
    const dx = bx - ax;
    const dy = by - ay;
    const length = dx * dx + dy * dy;
    const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
    result = Math.min(result, Math.hypot(x - (ax + t * dx), y - (ay + t * dy)));
  }
  return result;
}

function box() { return { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }; }
function include(bounds, x, y) { bounds.left = Math.min(bounds.left, x); bounds.top = Math.min(bounds.top, y); bounds.right = Math.max(bounds.right, x); bounds.bottom = Math.max(bounds.bottom, y); }
function finish(bounds) { return Number.isFinite(bounds.left) ? { ...bounds, width: bounds.right - bounds.left + 1, height: bounds.bottom - bounds.top + 1 } : null; }

async function decode(input) {
  const metadata = await sharp(input).metadata();
  if (metadata.format !== 'png' || metadata.depth !== 'uchar' || metadata.space !== 'srgb') throw new Error('Inputs must be 8-bit RGB/RGBA PNG; no implicit color conversion is performed');
  const decoded = await sharp(input).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (decoded.info.channels !== 4) throw new Error('Expected four decoded RGBA channels');
  return { ...decoded, metadata };
}

async function requireNew(path) {
  try { await access(path); } catch (error) { if (error.code === 'ENOENT') return; throw error; }
  throw new Error(`Output already exists; refusing to overwrite: ${path}`);
}

export async function restoreJob(job) {
  job = {
    ...job,
    name: job.name ?? job.id,
    candidate: job.candidate ?? job.edited,
    validation: job.validation ?? job.validationPath ?? job.verification,
    featherPixels: job.featherPixels ?? job.featherPx ?? 8
  };
  for (const key of ['original', 'candidate', 'output']) if (typeof job[key] !== 'string' || !job[key]) throw new Error(`Missing ${key} path`);
  const originalPath = resolve(job.original);
  const candidatePath = resolve(job.candidate);
  const outputPath = resolve(job.output);
  const validationPath = resolve(job.validation || job.validationPath || `${outputPath}.verification.json`);
  const maskPath = job.maskOutput ? resolve(job.maskOutput) : null;
  for (const destination of [outputPath, validationPath, maskPath].filter(Boolean)) {
    if (samePath(destination, originalPath) || samePath(destination, candidatePath)) throw new Error('Destination must not overwrite either input');
    await requireNew(destination);
  }
  const [originalFile, candidateFile] = await Promise.all([readFile(originalPath), readFile(candidatePath)]);
  const [original, candidate] = await Promise.all([decode(originalFile), decode(candidateFile)]);
  const { width, height } = original.info;
  if (candidate.info.width !== width || candidate.info.height !== height) throw new Error(`Dimension mismatch: original ${width}x${height}, candidate ${candidate.info.width}x${candidate.info.height}; automatic resizing is prohibited`);
  const roiPolygons = polygonList(job.roiPolygons, 'roiPolygons', width, height, true);
  const protectedPolygons = polygonList(job.protectedPolygons || job.protectPolygons, 'protectedPolygons', width, height);
  const unprotectPolygons = polygonList(job.unprotectPolygons, 'unprotectPolygons', width, height);
  const featherPixels = job.featherPixels ?? 8;
  if (!Number.isFinite(featherPixels) || featherPixels < 0) throw new Error('featherPixels must be nonnegative');

  const pixels = width * height;
  const roiMask = new Uint8Array(pixels);
  const protectedMask = new Uint8Array(pixels);
  const mask = new Uint8Array(pixels);
  const output = Buffer.from(original.data);
  let roiPixelCount = 0;
  let protectedPixelCount = 0;
  let protectedInsideROIPixelCount = 0;
  let unprotectedInsideROIPixelCount = 0;
  let nonZeroMaskPixels = 0;
  const maskBounds = box();

  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pixel = y * width + x;
    const px = x + 0.5;
    const py = y + 0.5;
    const containing = roiPolygons.filter((polygon) => inside(px, py, polygon));
    const inROI = containing.length > 0;
    const inPerson = protectedPolygons.some((polygon) => inside(px, py, polygon));
    const explicitlyUnprotected = unprotectPolygons.some((polygon) => inside(px, py, polygon));
    const protectedPixel = inPerson && !explicitlyUnprotected;
    if (inROI) { roiMask[pixel] = 1; roiPixelCount++; }
    if (protectedPixel) { protectedMask[pixel] = 1; protectedPixelCount++; if (inROI) protectedInsideROIPixelCount++; }
    if (inROI && inPerson && explicitlyUnprotected) unprotectedInsideROIPixelCount++;
    if (!inROI || protectedPixel) continue;
    let weight = 1;
    if (featherPixels > 0) {
      const distance = Math.max(...containing.map((polygon) => edgeDistance(px, py, polygon, width, height)));
      const t = Math.min(1, distance / featherPixels);
      weight = t * t * (3 - 2 * t);
    }
    const alpha = Math.round(weight * 255);
    if (!alpha) continue;
    mask[pixel] = alpha;
    nonZeroMaskPixels++;
    include(maskBounds, x, y);
    const offset = pixel * 4;
    for (let channel = 0; channel < 4; channel++) output[offset + channel] = Math.round((original.data[offset + channel] * (255 - alpha) + candidate.data[offset + channel] * alpha) / 255);
  }
  if (!nonZeroMaskPixels) throw new Error('The supplied polygons leave no nonzero editable pixels');

  const png = await sharp(output, { raw: { width, height, channels: 4 } }).png().toBuffer();
  await mkdir(dirname(outputPath), { recursive: true });
  await mkdir(dirname(validationPath), { recursive: true });
  await writeFile(outputPath, png, { flag: 'wx' });
  const writtenFile = await readFile(outputPath);
  const actual = await decode(writtenFile);
  const changedBounds = box();
  let changedPixels = 0;
  let outsideROIPixelDifferences = 0;
  let protectedPixelDifferences = 0;
  let zeroMaskPixelDifferences = 0;
  let unprotectedBandChangedPixels = 0;
  const sameDimensions = actual.info.width === width && actual.info.height === height;
  if (sameDimensions) for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const pixel = y * width + x;
    const offset = pixel * 4;
    const changed = [0, 1, 2, 3].some((channel) => actual.data[offset + channel] !== original.data[offset + channel]);
    if (!changed) continue;
    changedPixels++;
    include(changedBounds, x, y);
    if (!roiMask[pixel]) outsideROIPixelDifferences++;
    if (protectedMask[pixel]) protectedPixelDifferences++;
    if (!mask[pixel]) zeroMaskPixelDifferences++;
    if (protectedPolygons.some((polygon) => inside(x + 0.5, y + 0.5, polygon)) && unprotectPolygons.some((polygon) => inside(x + 0.5, y + 0.5, polygon))) unprotectedBandChangedPixels++;
  }
  const validation = {
    version: 'stairs-local-pixel-restoration-v01', name: job.name || null,
    createdAt: new Date().toISOString(),
    original: originalPath, candidate: candidatePath, output: outputPath,
    width, height, channels: 4, sharpVersion: sharp.versions.sharp,
    originalSHA256: hash(originalFile), candidateSHA256: hash(candidateFile), outputSHA256: hash(writtenFile),
    roiPolygons, protectedPolygons, unprotectPolygons, featherPixels,
    polygonSampling: 'pixel center; boundary included',
    protectionRule: 'inside protectedPolygons AND NOT inside unprotectPolygons; unprotect can only edit inside ROI',
    featherRule: 'inward-only smoothstep; mask is exactly zero outside ROI and inside effective protection',
    roiPixelCount, protectedPixelCount, protectedInsideROIPixelCount, unprotectedInsideROIPixelCount,
    actualMask: { nonZeroPixelCount: nonZeroMaskPixels, bounds: finish(maskBounds), bboxConvention: 'right/bottom inclusive', maskSHA256: hash(mask) },
    actualChanges: { changedPixelCount: changedPixels, bounds: finish(changedBounds), unprotectedBandChangedPixels },
    differences: { outsideROIPixelDifferences, protectedPixelDifferences, zeroMaskPixelDifferences },
    originalHadICCProfile: Boolean(original.metadata.icc), outputHadICCProfile: Boolean(actual.metadata.icc),
    sameDimensions,
    pass: sameDimensions && outsideROIPixelDifferences === 0 && protectedPixelDifferences === 0 && zeroMaskPixelDifferences === 0
  };
  if (maskPath) {
    await mkdir(dirname(maskPath), { recursive: true });
    await writeFile(maskPath, await sharp(mask, { raw: { width, height, channels: 1 } }).png().toBuffer(), { flag: 'wx' });
    validation.maskOutput = maskPath;
  }
  await writeFile(validationPath, `${JSON.stringify(validation, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
  if (!validation.pass) throw new Error(`Pixel preservation validation failed; inspect ${validationPath}`);
  return { name: validation.name, output: outputPath, validation: validationPath, pass: true, changedPixels, nonZeroMaskPixels, outsideROIPixelDifferences, protectedPixelDifferences, zeroMaskPixelDifferences };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const index = process.argv.indexOf('--config');
  const configPath = index >= 0 ? process.argv[index + 1] : process.argv[2];
  if (!configPath) throw new Error('Usage: node restore-local-pixels.mjs --config <config.json>');
  const config = JSON.parse(await readFile(resolve(configPath), 'utf8'));
  const jobs = config.jobs || [config];
  for (const job of jobs) console.log(JSON.stringify(await restoreJob(job)));
}
