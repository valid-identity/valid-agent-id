import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { seeded, toAgent } from '../src/agent.ts'
import { newKey, open, seal } from '../src/seal.ts'

test('sealed text opens with its own key only', () => {
  const mine = newKey()
  const sealed = seal('Invoice for December', mine)
  assert.equal(open(sealed, mine), 'Invoice for December')
  assert.equal(open(sealed, newKey()), null)
  assert.notDeepEqual(sealed, seal('Invoice for December', mine))
})

test('opened emails keep line breaks, and lose the marks that disguise text', async () => {
  const { createServer } = await import('vite')
  const vite = await createServer({ cacheDir: 'node_modules/.vite-test', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' })
  try {
    const { tidy } = await vite.ssrLoadModule('/src/vault.ts')
    assert.equal(tidy('one\n\ntwo\u0007\u202Egpj\r'), 'one\n\ntwogpj')
  } finally { await vite.close() }
})

test('agent names become safe addresses', () => {
  assert.equal(toAgent('<b>Budi</b> Jr').email, 'bbudib-jr@valididentity.pro')
  assert.equal(toAgent('  ').name, 'Nova')
  assert.equal(toAgent('日本').slug, 'agent')
  assert.equal(seeded('nova')(), seeded('nova')())
})

test('every page has text, a title and a description of its own, and never says "its"', async () => {
  const { createServer } = await import('vite')
  const vite = await createServer({ cacheDir: 'node_modules/.vite-test', optimizeDeps: { noDiscovery: true }, server: { middlewareMode: true, ws: false }, appType: 'custom', logLevel: 'error' })
  try {
    const { head, PAGES, render } = await vite.ssrLoadModule('/src/server.tsx')
    const heads = PAGES.map(({ path }: { path: string }) => head(path))
    assert.equal(new Set(heads.map((h: string) => h.match(/<title>.*<\/title>/)![0])).size, PAGES.length)
    for (const { path, title, description } of PAGES) {
      const html = render(path)
      assert.equal(html.match(/<h1/g).length, 1, path)
      assert.ok(title.length <= 62 && description.length <= 170, `${path}: ${title.length}, ${description.length}`)
      assert.doesNotMatch(`${html} ${title} ${description}`, /\bits\b|private test|\u2014/i, path)
    }
    assert.match(head('/faq/'), /"@type":"FAQPage"/)
    assert.match(head('/nothing'), /noindex/)
  } finally { await vite.close() }
})

// Without this mark, Cloudflare swaps every address in the text for "[email protected]".
test('the page is marked so Cloudflare keeps email addresses readable', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
  assert.match(html, /<!--email_off-->\s*<div id="root">[\s\S]*<\/div>\s*<!--\/email_off-->/)
})

test('the phone signs the same words the computer checks', async () => {
  const { approvalMessage: site } = await import('../src/approve.ts')
  const { approvalMessage: app } = await import('../../app/src/approvals.mjs')
  for (const answer of ['allow', 'deny'] as const) {
    const input = { name: 'nova', id: 'ab'.repeat(16), answer, hash: 'cd'.repeat(32) }
    assert.equal(site(input), app(input))
  }
})

test('a question locked by the program opens on the phone page', async () => {
  const { lockFor, hashOf: hashHere } = await import('../../app/connector/phone.mjs')
  const { openWith, hashOf } = await import('../src/approve.ts')
  const key = 'ef'.repeat(32)
  const plain = JSON.stringify({ name: 'nova', title: 'Sign in to github.com?', text: 'Nova wants to sign in', at: 1 })
  assert.equal(await openWith(key, await lockFor(key, plain)), plain)
  assert.equal(await hashOf(plain), await hashHere(plain))
  await assert.rejects(openWith('00'.repeat(32), await lockFor(key, plain)))
})
