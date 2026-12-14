// Browser port of src/photo_cull_ai/core.py (sharpness, exposure, bursts,
// ranking, XMP). Pure functions with no DOM access, so Node tests can run it.
// A luma grid is { w, h, data: Float32Array } with values in 0..1.

export const GENRE_WEIGHT_PRESETS = {
  events: { sharpness: 0.35, exposure: 0.2, eyes_open: 0.3, expression: 0.15 },
  portrait: { sharpness: 0.35, exposure: 0.2, eyes_open: 0.3, expression: 0.15 },
  street: { sharpness: 0.5, exposure: 0.3, eyes_open: 0.1, expression: 0.1 },
  landscape: { sharpness: 0.6, exposure: 0.4, eyes_open: 0.0, expression: 0.0 },
};

// Same calibration as MultiScaleSharpnessScorer.PHOTO_RAW_FLOOR / _CEIL.
export const PHOTO_RAW_FLOOR = 0.0002;
export const PHOTO_RAW_CEIL = 0.008;
export const ANALYSIS_LONG_SIDE = 512;

const round2 = (v) => Math.round(v * 100) / 100;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function gridFromRows(rows) {
  const h = rows.length;
  const w = h ? rows[0].length : 0;
  const data = new Float64Array(w * h);
  rows.forEach((row, y) => row.forEach((v, x) => { data[y * w + x] = v; }));
  return { w, h, data };
}

// Rec. 709 luma from RGBA bytes.
export function gridFromRGBA(rgba, w, h) {
  const data = new Float32Array(w * h);
  for (let i = 0, p = 0; i < data.length; i++, p += 4) {
    data[i] = (0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) / 255;
  }
  return { w, h, data };
}

function laplacianVariance({ w, h, data }) {
  if (h < 3 || w < 3) throw new Error('Luminance grid must be at least 3x3.');
  let sum = 0;
  let n = 0;
  const lap = new Float64Array((w - 2) * (h - 2));
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const v = data[i - w] + data[i + w] + data[i - 1] + data[i + 1] - 4 * data[i];
      lap[n++] = v;
      sum += v;
    }
  }
  const mean = sum / n;
  let acc = 0;
  for (let k = 0; k < n; k++) acc += (lap[k] - mean) ** 2;
  return acc / n;
}

function edgeFrequencyEnergy({ w, h, data }) {
  let energy = 0;
  let count = 0;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const gx = Math.abs(data[i + 1] - data[i - 1]);
      const gy = Math.abs(data[i + w] - data[i - w]);
      energy += Math.hypot(gx, gy);
      count++;
    }
  }
  return energy / Math.max(1, count);
}

// Matches _downsample_2x: steps of 2 while index < size - 1.
function downsample2x({ w, h, data }) {
  const ow = Math.ceil((w - 1) / 2);
  const oh = Math.ceil((h - 1) / 2);
  const out = new Float64Array(Math.max(0, ow * oh));
  for (let y = 0; y < oh; y++) {
    for (let x = 0; x < ow; x++) {
      const i = 2 * y * w + 2 * x;
      out[y * ow + x] = 0.25 * (data[i] + data[i + 1] + data[i + w] + data[i + w + 1]);
    }
  }
  return { w: ow, h: oh, data: out };
}

export function rawSharpness(grid) {
  const v1 = laplacianVariance(grid);
  const e1 = edgeFrequencyEnergy(grid);
  const down = downsample2x(grid);
  const v2 = down.w >= 3 && down.h >= 3 ? laplacianVariance(down) : v1;
  return 0.55 * v1 + 0.25 * v2 + 0.2 * e1 * e1;
}

// Patch curve, identical to MultiScaleSharpnessScorer.score_sharpness.
export function scoreSharpness(grid) {
  const combined = rawSharpness(grid);
  return round2(clamp(100 * (1 - Math.exp(-combined * 18)), 0, 100));
}

// Whole-photo curve, identical to MultiScaleSharpnessScorer.score_sharpness_photo.
export function scoreSharpnessPhoto(grid) {
  const raw = Math.max(rawSharpness(grid), 1e-12);
  const lo = Math.log10(PHOTO_RAW_FLOOR);
  const hi = Math.log10(PHOTO_RAW_CEIL);
  return round2(clamp((100 * (Math.log10(raw) - lo)) / (hi - lo), 0, 100));
}

export function scoreExposure({ data }) {
  const n = data.length;
  if (!n) throw new Error('Empty luminance grid.');
  let sum = 0;
  let hi = 0;
  let lo = 0;
  for (let i = 0; i < n; i++) {
    const px = data[i];
    sum += px;
    if (px >= 0.96) hi++;
    if (px <= 0.04) lo++;
  }
  const centerPenalty = Math.abs(sum / n - 0.48) * 90;
  const clipPenalty = ((hi + lo) / n) * 140;
  return round2(clamp(100 - centerPenalty - clipPenalty, 0, 100));
}

// 64-bit dHash as a BigInt, same sampling as BurstGrouper.compute_dhash.
export function computeDhash({ w, h, data }) {
  if (!w || !h) throw new Error('Grid cannot be empty.');
  let bits = 0n;
  for (let r = 0; r < 8; r++) {
    const sy = Math.min(h - 1, Math.floor((r * h) / 8));
    for (let c = 0; c < 8; c++) {
      const sx0 = Math.min(w - 1, Math.floor((c * w) / 9));
      const sx1 = Math.min(w - 1, Math.floor(((c + 1) * w) / 9));
      bits = (bits << 1n) | (data[sy * w + sx0] > data[sy * w + sx1] ? 1n : 0n);
    }
  }
  return bits;
}

export function hammingDistance(a, b) {
  let x = a ^ b;
  let n = 0;
  while (x) {
    n += Number(x & 1n);
    x >>= 1n;
  }
  return n;
}

// photos: [{ id, filename, timestampSec, dhash }]
export function groupBursts(photos, maxTimeGapSec = 2.0, maxHammingDist = 12) {
  if (!photos.length) return [];
  const ordered = [...photos].sort((a, b) => a.timestampSec - b.timestampSec);
  const groups = [[ordered[0]]];
  for (const cand of ordered.slice(1)) {
    const group = groups[groups.length - 1];
    const anchor = group[group.length - 1];
    const dt = cand.timestampSec - anchor.timestampSec;
    if (dt <= maxTimeGapSec && hammingDistance(cand.dhash, anchor.dhash) <= maxHammingDist) {
      group.push(cand);
    } else {
      groups.push([cand]);
    }
  }
  return groups;
}

// The browser build has no face model yet, so eyes and expression are not
// measured. Their weight is spread over the measured scores instead of
// rewarding every frame with the Python engine's no-face defaults.
export function compositeScore(scores, genre) {
  const w = GENRE_WEIGHT_PRESETS[genre];
  if (!w) throw new Error(`Unsupported genre preset: ${genre}`);
  let total = 0;
  let weight = 0;
  for (const key of ['sharpness', 'exposure', 'eyes_open', 'expression']) {
    if (scores[key] == null || !w[key]) continue;
    total += w[key] * scores[key];
    weight += w[key];
  }
  return round2(weight ? total / weight : 0);
}

// photos: [{ id, filename, timestampSec, dhash, sharpness, exposure }]
export function cullShoot(photos, genre = 'events', maxBurstGapSec = 2.0) {
  const bursts = groupBursts(photos, maxBurstGapSec);
  const results = [];
  bursts.forEach((burst, idx) => {
    const burstId = `burst-${String(idx + 1).padStart(3, '0')}`;
    const scored = burst.map((p) => ({
      p,
      comp: compositeScore({ sharpness: p.sharpness, exposure: p.exposure }, genre),
    }));
    const best = scored.reduce((a, b) => (b.comp > a.comp ? b : a));
    for (const { p, comp } of scored) {
      let decision;
      let rating;
      let label;
      if (p === best.p && comp >= 45) {
        decision = 'pick';
        rating = comp >= 75 ? 5 : 4;
        label = 'Green';
      } else if (comp < 40) {
        decision = 'reject';
        rating = 1;
        label = 'Red';
      } else {
        decision = 'hold';
        rating = 3;
        label = 'Yellow';
      }
      results.push({
        id: p.id,
        filename: p.filename,
        burstId,
        burstSize: burst.length,
        sharpness: p.sharpness,
        exposure: p.exposure,
        composite: comp,
        decision,
        rating,
        label,
      });
    }
  });
  return results;
}

export const DECISION_DEFAULTS = {
  pick: { rating: 5, label: 'Green' },
  hold: { rating: 3, label: 'Yellow' },
  reject: { rating: 1, label: 'Red' },
};

const xmlEscape = (s) =>
  String(s).replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]);

// Same fields as XMPSidecarExporter.build_xmp_xml.
export function buildXmp({ filename, decision, rating, label }) {
  const urgency = { pick: '1', reject: '-1', hold: '0' }[decision];
  return (
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    `<rdf:Description rdf:about="${xmlEscape(filename)}" ` +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
    'xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/" ' +
    `xmp:Rating="${rating}" xmp:Label="${xmlEscape(label)}" photoshop:Urgency="${urgency}" />` +
    '</rdf:RDF></x:xmpmeta>'
  );
}

export function sidecarName(filename) {
  const dot = filename.lastIndexOf('.');
  return `${dot > 0 ? filename.slice(0, dot) : filename}.xmp`;
}

export function toCsv(results) {
  const head = ['filename', 'burst', 'decision', 'rating', 'label', 'sharpness', 'exposure', 'composite'];
  const esc = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
  const lines = results.map((r) =>
    [r.filename, r.burstId, r.decision, r.rating, r.label, r.sharpness, r.exposure, r.composite].map(esc).join(','),
  );
  return [head.join(','), ...lines].join('\n') + '\n';
}
