// Real browsers, real WebRTC, real PeerJS broker. Needs internet access.
import assert from 'node:assert/strict'
import { type Page, chromium, firefox } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { port: 0 }, logLevel: 'error', cacheDir: 'node_modules/.vite-e2e', optimizeDeps: { include: ['peerjs'] } })
await server.listen()
const url = `${server.resolvedUrls!.local[0]}tests/e2e/page.html`
const browsers = await Promise.all([chromium.launch(), firefox.launch()])

async function open(browser: (typeof browsers)[number], label: string): Promise<Page> {
  const page = await (await browser.newContext()).newPage()
  page.on('console', (m) => m.type() !== 'debug' && console.log(`[${label}]`, m.text()))
  page.on('pageerror', (e) => console.log(`[${label}] ERROR`, e.message))
  await page.goto(url)
  await page.waitForFunction('window.jw')
  return page
}

try {
  const [host, guest, fox] = await Promise.all([
    open(browsers[0]!, 'host'), open(browsers[0]!, 'guest'), open(browsers[1]!, 'firefox'),
  ])
  const code: string = await host.evaluate(`jw.createMatch({ name: 'Host', map: testMap() }).then((m) => (window.m = m).code)`)
  console.log('room', code)
  const join = (page: Page, name: string, room = code) => page.evaluate(
    `jw.joinMatch({ name: '${name}', code: '${room}', loadMap: () => testMap() }).then((m) => { window.m = m; m.client.on((e) => { if (e.type === 'end') window.ended = e.reason }) })`)
  await Promise.all([
    join(guest, 'Guest', code.toLowerCase()), join(fox, 'Fox'),
    assert.rejects(join(await open(browsers[0]!, 'lost'), 'Lost', 'NOSUCH'), /No such room/),
  ])

  const pages = [host, guest, fox]
  await Promise.all(pages.map((p) => p.waitForFunction(
    `m.client.phase === 'playing' && m.client.scores.length === 3 && m.client.view(performance.now()).others.length === 2`,
    null, { timeout: 15_000 })))
  console.log('three players connected and playing')

  // Move the guest and check that every browser agrees on where they ended up.
  await guest.evaluate(`m.client.input = { buttons: jw.Button.Forward, yaw: 1, pitch: 0 }`)
  await guest.waitForTimeout(1500)
  await guest.evaluate(`m.client.input = { buttons: 0, yaw: 1, pitch: 0 }`)
  await guest.waitForTimeout(1000)
  const id = await guest.evaluate(`m.client.id`)
  const seen = await Promise.all(pages.map((p) => p.evaluate(
    `(() => { const v = m.client.view(performance.now()); return [v.self, ...v.others].find((o) => o.id === ${id}).pos })()`,
  ) as Promise<{ x: number; y: number; z: number }>))
  console.log('guest position as seen by each browser', seen)
  for (const p of seen) assert.ok(Math.hypot(p.x - seen[0]!.x, p.z - seen[0]!.z) < 0.02)
  console.log('rtt ms:', await guest.evaluate(`m.client.rtt`), await fox.evaluate(`m.client.rtt`))

  await fox.close({ runBeforeUnload: false })
  await host.waitForFunction(`m.client.scores.length === 2`, null, { timeout: 15_000 })
  await host.evaluate(`m.leave()`)
  await guest.waitForFunction(`window.ended`, null, { timeout: 15_000 })
  console.log('guest told the match ended:', await guest.evaluate(`window.ended`))
  console.log('PASS')
} finally {
  await Promise.all(browsers.map((b) => b.close()))
  await server.close()
}
