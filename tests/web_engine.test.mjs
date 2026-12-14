// Checks that the browser engine (web/engine.js) matches the Python engine
// on fixed grids, and that the ZIP and EXIF helpers in web/media.js work.
// Fixtures come from src/photo_cull_ai/core.py; regenerate them when it changes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  buildXmp, computeDhash, cullShoot, gridFromRows, hammingDistance,
  scoreExposure, scoreSharpness, scoreSharpnessPhoto, sidecarName, toCsv,
} from '../web/engine.js';
import { buildZip, crc32, exifDateToSeconds, findEmbeddedJpegOffsets, readCaptureTime } from '../web/media.js';

const cases = JSON.parse(readFileSync(new URL('./fixtures/engine_cases.json', import.meta.url)));

for (const c of cases) {
  test(`matches Python scores: ${c.name}`, () => {
    const g = gridFromRows(c.grid);
    assert.ok(Math.abs(scoreSharpness(g) - c.sharpness) <= 0.011, 'patch sharpness');
    assert.ok(Math.abs(scoreSharpnessPhoto(g) - c.sharpness_photo) <= 0.011, 'photo sharpness');
    assert.ok(Math.abs(scoreExposure(g) - c.exposure) <= 0.011, 'exposure');
    assert.equal(computeDhash(g).toString(), c.dhash);
  });
}

test('sharp frame wins its burst, blurred duplicate is not picked', () => {
  const photos = [
    { id: 'a', filename: 'IMG_1.CR2', timestampSec: 10, dhash: 0n, sharpness: 90, exposure: 80 },
    { id: 'b', filename: 'IMG_2.CR2', timestampSec: 10.5, dhash: 1n, sharpness: 30, exposure: 80 },
    { id: 'c', filename: 'IMG_3.CR2', timestampSec: 100, dhash: 0n, sharpness: 5, exposure: 10 },
  ];
  const r = Object.fromEntries(cullShoot(photos, 'landscape').map((x) => [x.id, x]));
  assert.equal(r.a.decision, 'pick');
  assert.equal(r.a.rating, 5);
  assert.equal(r.b.decision, 'hold');
  assert.equal(r.a.burstId, r.b.burstId);
  assert.equal(r.c.decision, 'reject');
  assert.notEqual(r.c.burstId, r.a.burstId);
});

test('hamming distance counts differing bits', () => {
  assert.equal(hammingDistance(0b1011n, 0b0001n), 2);
});

test('XMP sidecar and CSV output', () => {
  const xmp = buildXmp({ filename: 'a&b.NEF', decision: 'reject', rating: 1, label: 'Red' });
  assert.match(xmp, /xmp:Rating="1"/);
  assert.match(xmp, /photoshop:Urgency="-1"/);
  assert.match(xmp, /rdf:about="a&amp;b.NEF"/);
  assert.equal(sidecarName('DSC_0001.NEF'), 'DSC_0001.xmp');
  const csv = toCsv([{ filename: 'x,y.jpg', burstId: 'burst-001', decision: 'pick', rating: 5, label: 'Green', sharpness: 1, exposure: 2, composite: 3 }]);
  assert.match(csv, /^filename,burst/);
  assert.match(csv, /"x,y.jpg",burst-001,pick/);
});

test('ZIP archive has valid headers and CRC', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
  const zip = buildZip([{ name: 'a.xmp', text: 'hello' }, { name: 'a.xmp', text: 'again' }]);
  const view = new DataView(zip.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(zip.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(zip.length - 22 + 10, true), 2);
  assert.ok(Buffer.from(zip).includes('a-2.xmp'));
});

test('reads EXIF capture time from a JPEG', () => {
  // Minimal JPEG: SOI + APP1 Exif with IFD0 -> ExifIFD -> DateTimeOriginal.
  const date = '2026:03:04 05:06:07\0';
  const tiff = Buffer.alloc(8 + 2 + 12 + 4 + 2 + 12 + 4 + date.length);
  tiff.write('II', 0); tiff.writeUInt16LE(42, 2); tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x8769, 10); tiff.writeUInt16LE(4, 12); tiff.writeUInt32LE(1, 14); tiff.writeUInt32LE(26, 18);
  tiff.writeUInt32LE(0, 22);
  tiff.writeUInt16LE(1, 26);
  tiff.writeUInt16LE(0x9003, 28); tiff.writeUInt16LE(2, 30); tiff.writeUInt32LE(date.length, 32); tiff.writeUInt32LE(44, 36);
  tiff.writeUInt32LE(0, 40);
  tiff.write(date, 44, 'latin1');
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const len = Buffer.alloc(2); len.writeUInt16BE(app1.length + 2);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), len, app1, Buffer.from([0xff, 0xd9])]);
  const ab = jpeg.buffer.slice(jpeg.byteOffset, jpeg.byteOffset + jpeg.length);
  assert.equal(readCaptureTime(ab), exifDateToSeconds('2026:03:04 05:06:07'));
  assert.equal(exifDateToSeconds('2026:03:04 05:06:07', '5') - exifDateToSeconds('2026:03:04 05:06:07'), 0.5);
});

test('finds embedded JPEG previews in a RAW byte stream', () => {
  const bytes = new Uint8Array([0, 1, 0xff, 0xd8, 0xff, 0xdb, 9, 9, 0xff, 0xd8, 0xff, 0xe1, 0xff, 0xd8, 0x00]);
  assert.deepEqual(findEmbeddedJpegOffsets(bytes), [2, 8]);
});
