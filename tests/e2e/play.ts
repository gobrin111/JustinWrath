// Plays the real page in two browsers, through the real broker, and saves screenshots to the folder given.
import assert from 'node:assert/strict'
import { type Page, chromium } from 'playwright'
import { createServer } from 'vite'

const out = process.argv[2] ?? '.'
const server = await createServer({
  server: { port: 0 }, logLevel: 'error', cacheDir: 'node_modules/.vite-play',
  // Bundled up front: finding these late would reload pages in the middle of a test.
  optimizeDeps: { include: ['peerjs', 'three', 'three/addons/geometries/RoundedBoxGeometry.js', 'three/addons/utils/BufferGeometryUtils.js'] },
})
await server.listen()
const base = server.resolvedUrls!.local[0]!
const args = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']
const browser = await chromium.launch({ args })
const errors: string[] = []

async function open(path: string, width = 1280, height = 720): Promise<Page> {
  const page = await (await browser.newContext({ viewport: { width, height } })).newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => { if (m.type() === 'error' || /THREE|WebGL.*error/i.test(m.text())) errors.push(m.text()) })
  await page.goto(base + path)
  return page
}
const shot = (page: Page, name: string) => page.screenshot({ path: `${out}/${name}.png`, timeout: 60_000 })

async function pictures(): Promise<void> {
  const models = await open('tests/e2e/models.html', 1400, 800)
  await models.waitForFunction('window.ready')
  await shot(models, 'models')
  const launcher = await open('tests/e2e/launcher.html', 1400, 800)
  await launcher.waitForFunction('window.ready')
  await shot(launcher, 'launcher-model')
  const stage = await open('tests/e2e/stage.html')
  await stage.waitForFunction('window.ready')
  const scenes: [string, string][] = [
    ['bar', `shoot(-7, 6.4, -0.75, 0, [[2, -3.4, 4.6, 2.2, 0], [3, 0.5, 5.2, 1.6, 1]], 0, [[0, -4.6, 1.5, 4.9, 1.2], [0, -3.4, 1.55, 3.9, 1.2]])`],
    ['launcher', `shoot(5.5, 6.6, 0.75, 1, [[4, -1, 5.4, -1.2, 0]], 0, [[1, 3.4, 1.5, 5.3, -2.2]], [1.2, 1.2, 4.2])`],
    ['kitchen', `shoot(11.4, 3.9, -0.5, 0, [[5, 14.4, -3.6, 2.6, 1]])`],
    ['tatami', `shoot(-6.9, 13, 0.9, 0, [[6, -14, 9.6, -1.9, 0, 0.42]], 0.42)`],
    ['tables', `shoot(-15.2, -7, -1.2, 1, [[7, -9.6, -9, 1.6, 0]])`],
    // The launcher being fed: 84 ticks in all, counting down.
    ...[74, 62, 50, 38, 26, 12].map((left, i): [string, string] =>
      [`reload-${i + 1}`, `shoot(5.5, 6.6, 0.75, 1, [[4, 3, 5.4, -2, 1, 0, { ammo: 0, reload: ${left} }]], 0, [], null, { ammo: 0, reload: ${left} })`]),
  ]
  for (const [name, script] of scenes) {
    const calls = await stage.evaluate(script)
    await shot(stage, name)
    console.log(name, 'draw calls (last pass)', calls)
  }
}

async function mallPictures(): Promise<void> {
  const stage = await open('tests/e2e/stage.html?map=mall')
  await stage.waitForFunction('window.ready')
  const up = 4.2
  const scenes: [string, string][] = [
    ['mall-overview', `shoot(-1.5, 9, -0.12, 0, [[2, 4.5, 5.6, 2.6, 0], [3, -7.8, 2, 2.4, 1, 2.1], [4, 7.6, -8.2, 3, 0, ${up}]], ${up}, [], null, {}, -0.32)`],
    ['mall-ground', `shoot(10.5, 6.8, 0.75, 0, [[5, 6.6, 1.6, -2, 1]], 0, [], null, {}, 0.12)`],
    ['mall-stairs', `shoot(-5.2, -6.4, 2.75, 0, [[6, -7.9, 1.9, 0.4, 0, 2.1]])`],
    ['mall-escalator', `shoot(-4.6, -10.6, -1.5, 0, [[7, 2.2, -9.8, 1.5, 0, 2.31]], 0, [], null, {}, 0.15)`],
    ['mall-upper', `shoot(15.8, 9, 0.3, 0, [[2, 14, -1, 3.4, 0, ${up}]], ${up})`],
  ]
  for (const [name, script] of scenes) {
    await stage.evaluate(script)
    await shot(stage, name)
    console.log(name, await stage.evaluate('triangles()'), 'triangles')
  }
}

async function match(): Promise<void> {
  const host = await open('', 640, 360)
  await host.fill('#name', 'Justin')
  await shot(host, 'menu')
  await host.click('#host')
  await host.waitForSelector('#pause:not([hidden])', { timeout: 40_000 }).catch(async (e) => {
    throw new Error(`Hosting failed, menu says: ${await host.textContent('#status')}`, { cause: e })
  })
  const link = await host.textContent('#link')
  const guest = await open(new URL(link!).hash, 640, 360)
  await guest.fill('#name', 'Guest')
  await guest.click('#join')
  await guest.waitForSelector('#pause:not([hidden])', { timeout: 40_000 }).catch(async (e) => {
    throw new Error(`Joining failed, menu says: ${await guest.textContent('#status')}`, { cause: e })
  })
  await Promise.all([host, guest].map((p) => p.click('#pause h2')))
  await host.waitForFunction(`document.querySelector('#clock').textContent !== ''`, null, { timeout: 20_000 })
  await host.waitForFunction('document.pointerLockElement !== null')
  await host.keyboard.down('KeyW')
  await host.waitForTimeout(800)
  await host.keyboard.up('KeyW')
  // Software rendering is slow, so wait for each shot to show up. A lost click never would.
  for (let shots = 1; shots <= 3; shots++) {
    await host.mouse.click(300, 200)
    await host.waitForFunction(`document.querySelectorAll('#ammo .used').length === ${shots}`, null, { timeout: 5000 })
    await host.waitForTimeout(250)
  }
  const holding = (name: string) =>
    host.waitForFunction(`document.querySelector('#weapon-name').textContent === '${name}'`, null, { timeout: 5000 })
  await host.keyboard.press('Digit2')
  await holding('Ebi Launcher')
  await shot(host, 'launcher-picked')
  await host.keyboard.press('Digit1')
  await holding('Maki Pistol')
  assert.equal(await host.locator('#ammo .used').count(), 3, 'swapping must not reload')
  await host.keyboard.down('Tab')
  await host.waitForTimeout(300)
  await shot(host, 'match')
  assert.equal(await host.locator('#scores tr').count(), 3)
  await host.close()
  await guest.waitForSelector('text=Back to menu', { timeout: 20_000 })
  console.log('guest after host left:', await guest.textContent('#lobby-form p'))
}

try {
  // Optionally just one part: node play.ts <folder> match
  const parts = { pictures, mallPictures, match }
  const only = process.argv[3] as keyof typeof parts | undefined
  if (only) await parts[only]()
  else {
    // The match comes last: software rendering several scenes at once starves its connection.
    await Promise.all([pictures(), mallPictures()])
    await match()
  }
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  if (errors.length) console.log(errors.slice(0, 10))
  await browser.close()
  await server.close()
}
