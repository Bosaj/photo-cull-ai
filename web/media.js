// File helpers: EXIF capture time, embedded RAW previews, and a small ZIP
// writer (store only). No DOM access, so Node tests can run it.

export const RAW_EXTENSIONS = ['cr2', 'cr3', 'nef', 'nrw', 'arw', 'srf', 'sr2', 'dng', 'raf', 'orf', 'rw2', 'pef', 'srw', 'x3f', '3fr', 'iiq', 'erf'];

export function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
}

export function isRaw(name) {
  return RAW_EXTENSIONS.includes(extensionOf(name));
}

// Parse "YYYY:MM:DD HH:MM:SS" (+ optional sub-seconds) as seconds on the camera clock.
export function exifDateToSeconds(str, subsec = '') {
  const m = /^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/.exec(str || '');
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  const frac = subsec && /^\d+$/.test(subsec) ? Number(`0.${subsec}`) : 0;
  return ms / 1000 + frac;
}

// Reads DateTimeOriginal (+ SubSecTimeOriginal) from a TIFF structure at `base`.
function readTiffDate(view, base) {
  if (base + 8 > view.byteLength) return null;
  const order = view.getUint16(base);
  const le = order === 0x4949;
  if (!le && order !== 0x4d4d) return null;
  const u16 = (o) => view.getUint16(base + o, le);
  const u32 = (o) => view.getUint32(base + o, le);
  const ascii = (off, count) => {
    let s = '';
    for (let i = 0; i < count && base + off + i < view.byteLength; i++) {
      const c = view.getUint8(base + off + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  };
  const readIfd = (off) => {
    const tags = {};
    if (off <= 0 || base + off + 2 > view.byteLength) return tags;
    const n = u16(off);
    for (let i = 0; i < n; i++) {
      const e = off + 2 + i * 12;
      if (base + e + 12 > view.byteLength) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const count = u32(e + 4);
      if (type === 2) {
        tags[tag] = count <= 4 ? ascii(e + 8, count) : ascii(u32(e + 8), count);
      } else if (type === 4 || type === 13) {
        tags[tag] = u32(e + 8);
      }
    }
    return tags;
  };
  const ifd0 = readIfd(u32(4));
  const exif = ifd0[0x8769] ? readIfd(ifd0[0x8769]) : {};
  const date = exif[0x9003] || exif[0x9004] || ifd0[0x0132];
  return exifDateToSeconds(date, exif[0x9291] || exif[0x9290] || '');
}

// Capture time in seconds from a JPEG (APP1 Exif) or a TIFF-based RAW file.
export function readCaptureTime(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 4) return null;
  if (view.getUint16(0) === 0xffd8) {
    let off = 2;
    while (off + 4 <= view.byteLength) {
      if (view.getUint8(off) !== 0xff) return null;
      const marker = view.getUint8(off + 1);
      if (marker === 0xda || marker === 0xd9) return null;
      const len = view.getUint16(off + 2);
      if (marker === 0xe1 && off + 10 <= view.byteLength && view.getUint32(off + 4) === 0x45786966) {
        return readTiffDate(view, off + 10);
      }
      off += 2 + len;
    }
    return null;
  }
  return readTiffDate(view, 0);
}

// Start offsets of embedded JPEG streams (SOI followed by a marker) in a RAW file.
export function findEmbeddedJpegOffsets(bytes) {
  const out = [];
  for (let i = 0; i + 3 < bytes.length; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      const m = bytes[i + 3];
      if (m === 0xe0 || m === 0xe1 || m === 0xdb || m === 0xc0 || m === 0xc4 || m === 0xdd || m === 0xee) out.push(i);
    }
  }
  return out;
}

// ---------- ZIP (store only) ----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// files: [{ name, text }]  ->  Uint8Array of a ZIP archive
export function buildZip(files) {
  const enc = new TextEncoder();
  const chunks = [];
  const central = [];
  let offset = 0;
  const used = new Set();
  for (const f of files) {
    let name = f.name;
    for (let k = 2; used.has(name); k++) name = f.name.replace(/(\.[^.]*)?$/, `-${k}$1`);
    used.add(name);
    const nameBytes = enc.encode(name);
    const data = typeof f.text === 'string' ? enc.encode(f.text) : f.text;
    const crc = crc32(data);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // UTF-8 names
    local.setUint32(14, crc, true);
    local.setUint32(18, data.length, true);
    local.setUint32(22, data.length, true);
    local.setUint16(26, nameBytes.length, true);
    chunks.push(new Uint8Array(local.buffer), nameBytes, data);
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true);
    cen.setUint16(4, 20, true);
    cen.setUint16(6, 20, true);
    cen.setUint16(8, 0x0800, true);
    cen.setUint32(16, crc, true);
    cen.setUint32(20, data.length, true);
    cen.setUint32(24, data.length, true);
    cen.setUint16(28, nameBytes.length, true);
    cen.setUint32(42, offset, true);
    central.push(new Uint8Array(cen.buffer), nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const cenSize = central.reduce((s, c) => s + c.length, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, files.length, true);
  end.setUint16(10, files.length, true);
  end.setUint32(12, cenSize, true);
  end.setUint32(16, offset, true);
  const parts = [...chunks, ...central, new Uint8Array(end.buffer)];
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let pos = 0;
  for (const p of parts) {
    out.set(p, pos);
    pos += p.length;
  }
  return out;
}
