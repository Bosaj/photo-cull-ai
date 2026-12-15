// Every language must define the same texts, so no part of the page is left untranslated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LANGS, T } from '../web/i18n.js';

function shape(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? shape(v, `${prefix}${k}.`) : [`${prefix}${k}:${typeof v}`])).sort();
}

test('Arabic, French and English define the same texts', () => {
  assert.deepEqual(LANGS.slice().sort(), ['ar', 'en', 'fr']);
  for (const lang of ['ar', 'fr']) assert.deepEqual(shape(T[lang]), shape(T.en), lang);
});

test('text functions fill in their values', () => {
  for (const lang of LANGS) {
    assert.match(T[lang].summary(3, 2, 1, 1, 1), /3/);
    assert.match(T[lang].reading(1, 4, 'a.jpg'), /a\.jpg/);
  }
});
