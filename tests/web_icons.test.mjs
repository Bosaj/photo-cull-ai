// Checks that the page has a browser tab icon, a home-screen icon and a logo, and that every file it points to exists.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const web = join(dirname(fileURLToPath(import.meta.url)), '..', 'web')
const PAGES = ["index.html"]

for (const page of PAGES) {
  test(`${page} links a tab icon, a touch icon and the manifest`, () => {
    const html = readFileSync(join(web, page), 'utf8')
    for (const href of ['favicon.svg', 'favicon.ico', 'apple-touch-icon.png', 'manifest.webmanifest']) {
      assert.match(html, new RegExp(`href="${href.replace('.', '\\.')}"`), `${page} should link ${href}`)
      assert.ok(existsSync(join(web, href)), `${href} should exist`)
    }
  })
}

test('the page title has the logo beside it', () => {
  const html = readFileSync(join(web, 'index.html'), 'utf8')
  assert.match(html, /<div class="brand"><img class="logo" src="logo\.svg" alt=""/)
  assert.match(readFileSync(join(web, 'logo.svg'), 'utf8'), /^<svg /)
})

test('every manifest icon exists and the PNGs are real images', () => {
  const man = JSON.parse(readFileSync(join(web, 'manifest.webmanifest'), 'utf8'))
  assert.ok(man.name && man.short_name)
  for (const icon of man.icons) {
    const p = join(web, icon.src)
    assert.ok(existsSync(p), `${icon.src} should exist`)
    if (icon.type === 'image/png') {
      const head = readFileSync(p).subarray(0, 8)
      assert.equal(head.toString('hex'), '89504e470d0a1a0a', `${icon.src} should be a PNG`)
      const size = Number(icon.sizes.split('x')[0])
      assert.equal(readFileSync(p).readUInt32BE(16), size, `${icon.src} should be ${size} px wide`)
    }
  }
  assert.ok(statSync(join(web, 'favicon.ico')).size > 0)
})
