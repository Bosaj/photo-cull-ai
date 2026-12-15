// Photo Cull AI — browser review studio. Everything runs on this device:
// photos are read with the File API and never uploaded.
import {
  ANALYSIS_LONG_SIDE,
  DECISION_DEFAULTS,
  buildXmp,
  computeDhash,
  cullShoot,
  gridFromRGBA,
  scoreExposure,
  scoreSharpnessPhoto,
  sidecarName,
  toCsv,
} from './engine.js';
import { buildZip, findEmbeddedJpegOffsets, isRaw, readCaptureTime } from './media.js';
import { LANGS, T, initialLang, saveLang } from './i18n.js';

const $ = (sel) => document.querySelector(sel);
const state = { photos: [], results: [], overrides: new Map(), filter: 'all', busy: false };
let lang = initialLang();
const t = () => T[lang];
// The progress line is kept as a function so it redraws in a new language.
let progressMsg = null;

const els = {
  input: $('#file-input'),
  folder: $('#folder-input'),
  drop: $('#drop-zone'),
  genre: $('#genre-select'),
  gap: $('#gap-input'),
  progress: $('#progress'),
  summary: $('#summary'),
  grid: $('#results'),
  exportXmp: $('#export-xmp'),
  exportCsv: $('#export-csv'),
  clear: $('#clear-btn'),
  filters: document.querySelectorAll('[data-filter]'),
};

function setBusy(busy, msg = null) {
  state.busy = busy;
  progressMsg = msg;
  const text = msg ? msg(t()) : '';
  els.progress.hidden = !text;
  els.progress.textContent = text;
  els.exportXmp.disabled = busy || !state.results.length;
  els.exportCsv.disabled = busy || !state.results.length;
}

async function decodeRaw(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let best = null;
  for (const off of findEmbeddedJpegOffsets(bytes)) {
    try {
      const bmp = await createImageBitmap(new Blob([bytes.subarray(off)], { type: 'image/jpeg' }));
      if (!best || bmp.width * bmp.height > best.width * best.height) {
        if (best) best.close();
        best = bmp;
      } else {
        bmp.close();
      }
    } catch {
      /* not a decodable preview, try the next one */
    }
  }
  return best;
}

function drawScaled(bmp, longSide) {
  const scale = Math.min(1, longSide / Math.max(bmp.width, bmp.height));
  const w = Math.max(3, Math.round(bmp.width * scale));
  const h = Math.max(3, Math.round(bmp.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  return { canvas, ctx, w, h };
}

async function analyse(file, id) {
  const head = await file.slice(0, 256 * 1024).arrayBuffer();
  let capture = null;
  try {
    capture = readCaptureTime(head);
  } catch {
    capture = null;
  }
  const bmp = isRaw(file.name) ? await decodeRaw(file) : await createImageBitmap(file);
  if (!bmp) throw new Error('no preview');
  const { ctx, w, h } = drawScaled(bmp, ANALYSIS_LONG_SIDE);
  const grid = gridFromRGBA(ctx.getImageData(0, 0, w, h).data, w, h);
  const thumb = drawScaled(bmp, 360);
  bmp.close();
  const blob = await new Promise((res) => thumb.canvas.toBlob(res, 'image/jpeg', 0.82));
  return {
    id,
    filename: file.name,
    timestampSec: capture ?? file.lastModified / 1000,
    timeSource: capture != null ? 'camera' : 'file',
    dhash: computeDhash(grid),
    sharpness: scoreSharpnessPhoto(grid),
    exposure: scoreExposure(grid),
    thumbUrl: URL.createObjectURL(blob),
    raw: isRaw(file.name),
  };
}

async function addFiles(fileList) {
  if (state.busy) return;
  const files = [...fileList].filter((f) => f.type.startsWith('image/') || isRaw(f.name));
  if (!files.length) {
    setBusy(false, (L) => L.noPhotos);
    return;
  }
  const skipped = [];
  for (let i = 0; i < files.length; i++) {
    const [n, name] = [i + 1, files[i].name];
    setBusy(true, (L) => L.reading(n, files.length, name));
    try {
      state.photos.push(await analyse(files[i], `p${state.photos.length}-${files[i].name}`));
    } catch {
      skipped.push(files[i].name);
    }
    if (i % 4 === 3) await new Promise((r) => setTimeout(r));
  }
  const more = skipped.length > 5 ? '…' : '';
  const list = `${skipped.slice(0, 5).join(', ')}${more}`;
  setBusy(false, skipped.length ? (L) => L.skipped(skipped.length, list) : null);
  recompute();
}

function recompute() {
  const gap = Math.max(0, Number(els.gap.value) || 0);
  state.results = cullShoot(state.photos, els.genre.value, gap);
  render();
}

function finalOf(r) {
  const o = state.overrides.get(r.id);
  if (!o) return r;
  return { ...r, decision: o, ...DECISION_DEFAULTS[o], overridden: true };
}

function render() {
  const byId = new Map(state.photos.map((p) => [p.id, p]));
  const finals = state.results.map(finalOf);
  const counts = { pick: 0, hold: 0, reject: 0 };
  finals.forEach((r) => counts[r.decision]++);
  const groups = new Set(finals.map((r) => r.burstId)).size;
  const L = t();
  els.summary.textContent = finals.length
    ? L.summary(finals.length, groups, counts.pick, counts.hold, counts.reject)
    : L.empty;
  els.exportXmp.disabled = state.busy || !finals.length;
  els.exportCsv.disabled = state.busy || !finals.length;
  els.clear.disabled = state.busy || !finals.length;

  const frag = document.createDocumentFragment();
  let currentBurst = null;
  let row = null;
  for (const r of finals) {
    if (state.filter !== 'all' && r.decision !== state.filter) continue;
    if (r.burstId !== currentBurst) {
      currentBurst = r.burstId;
      const section = document.createElement('section');
      section.className = 'burst';
      const h = document.createElement('h3');
      const n = Number(r.burstId.slice(6));
      h.textContent = r.burstSize > 1 ? L.groupSimilar(n, r.burstSize) : L.group(n);
      row = document.createElement('div');
      row.className = 'row';
      section.append(h, row);
      frag.append(section);
    }
    const p = byId.get(r.id);
    const card = document.createElement('article');
    card.className = `card ${r.decision}`;
    card.innerHTML = `
      <img alt="" loading="lazy" />
      <div class="meta">
        <div class="name"></div>
        <div class="scores">${L.sharp} <b>${Math.round(r.sharpness)}</b> · ${L.exposure} <b>${Math.round(r.exposure)}</b> · ${L.score} <b>${Math.round(r.composite)}</b></div>
        <div class="actions" role="group" aria-label="${L.decision}">
          <button type="button" data-set="pick">${L.actions.pick}</button>
          <button type="button" data-set="hold">${L.actions.hold}</button>
          <button type="button" data-set="reject">${L.actions.reject}</button>
        </div>
      </div>`;
    card.querySelector('img').src = p.thumbUrl;
    const name = card.querySelector('.name');
    name.textContent = `${r.filename}${p.raw ? ` · ${L.rawPreview}` : ''}`;
    name.title = L.groupedBy(L.timeSource[p.timeSource]);
    card.querySelectorAll('[data-set]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.set === r.decision));
      b.addEventListener('click', () => {
        const orig = state.results.find((x) => x.id === r.id).decision;
        if (b.dataset.set === orig) state.overrides.delete(r.id);
        else state.overrides.set(r.id, b.dataset.set);
        render();
      });
    });
    row.append(card);
  }
  els.grid.replaceChildren(frag);
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

els.exportXmp.addEventListener('click', () => {
  const finals = state.results.map(finalOf);
  const files = finals.map((r) => ({ name: sidecarName(r.filename), text: buildXmp(r) }));
  download('photo-cull-sidecars.zip', buildZip(files), 'application/zip');
});
els.exportCsv.addEventListener('click', () => {
  download('photo-cull-report.csv', toCsv(state.results.map(finalOf)), 'text/csv');
});
els.clear.addEventListener('click', () => {
  state.photos.forEach((p) => URL.revokeObjectURL(p.thumbUrl));
  state.photos = [];
  state.overrides.clear();
  setBusy(false, null);
  recompute();
});
els.input.addEventListener('change', () => {
  addFiles(els.input.files);
  els.input.value = '';
});
els.folder.addEventListener('change', () => {
  addFiles(els.folder.files);
  els.folder.value = '';
});
els.genre.addEventListener('change', recompute);
els.gap.addEventListener('change', recompute);
els.filters.forEach((b) =>
  b.addEventListener('click', () => {
    state.filter = b.dataset.filter;
    els.filters.forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    render();
  }),
);
['dragenter', 'dragover'].forEach((t) =>
  els.drop.addEventListener(t, (e) => {
    e.preventDefault();
    els.drop.classList.add('over');
  }),
);
['dragleave', 'drop'].forEach((t) => els.drop.addEventListener(t, () => els.drop.classList.remove('over')));
els.drop.addEventListener('drop', (e) => {
  e.preventDefault();
  addFiles(e.dataTransfer.files);
});

function applyLang(next) {
  lang = next;
  saveLang(lang);
  const L = t();
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.title = L.docTitle;
  document.querySelectorAll('[data-t]').forEach((n) => { n.textContent = L[n.dataset.t]; });
  [...els.genre.options].forEach((o) => { o.textContent = L.genres[o.value]; });
  els.filters.forEach((b) => { b.textContent = L.filters[b.dataset.filter]; });
  document.getElementById('filter-group').setAttribute('aria-label', L.show);
  const group = document.getElementById('lang-group');
  group.setAttribute('aria-label', L.langLabel);
  group.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.lang === lang)));
  setBusy(state.busy, progressMsg);
  render();
}

for (const code of LANGS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.dataset.lang = code;
  b.lang = code;
  b.textContent = T[code].langName;
  b.addEventListener('click', () => applyLang(code));
  document.getElementById('lang-group').append(b);
}
applyLang(lang);
