// Plays the real page in two browsers, through the real broker, and saves screenshots to the folder given.
import assert from 'node:assert/strict'
import { type Page, chromium } from 'playwright'
import { createServer } from 'vite'
import type { HeliState } from '../../src/sim/heli.ts'
import type { PlayerState } from '../../src/sim/player.ts'
import { angleBetween, rotate, vec } from '../../src/sim/vec.ts'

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
    ['knife', `shoot(5.5, 6.6, 0.75, 2, [[4, 3.6, 5, -2.4, 2]])`],
    ...[0.04, 0.085, 0.13, 0.25, 0.04, 0.09, 0.14, 0.25].map((t, i): [string, string] => [`knife-swing-${i + 1}`, `swing(${t}, ${i > 3}, 5.5, 6.6, 0.75, 2, [[4, 3.6, 5, -2.4, 2]])`]),
    ['deflect', `shoot(5.5, 6.6, 0.75, 2, [[4, 3.6, 5, -2.4, 2, 0, { guarding: true }]], 0, [], null, { guarding: true })`],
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
    ['mall-pack', `shoot(9.4, -5.4, ${Math.atan2(-1.6, 2.2)}, 0, [], 0, [], null, {}, -0.28)`],
    ['mall-pack-far', `shoot(-5.5, 6.6, ${Math.PI / 2}, 0, [], 0, [], null, {}, -0.08)`],
    ['mall-pack-upper', `shoot(6.5, 9.2, ${-Math.PI / 2 - 0.1}, 0, [], ${up}, [], null, {}, -0.12)`],
  ]
  for (const [name, script] of scenes) {
    await stage.evaluate(script)
    await shot(stage, name)
    console.log(name, await stage.evaluate('triangles()'), 'triangles')
  }
}

async function sandboxPictures(): Promise<void> {
  const stage = await open('tests/e2e/stage.html?map=sandbox')
  await stage.waitForFunction('window.ready')
  const crew = '[[2, 240, 0], [3, 240, 1, { yaw: 0.5, pitch: -0.4 }]]'
  const scenes: [string, string][] = [
    ['heli-side', `fly({ helis: [[0, 1.36, 0, 0]], others: ${crew}, at: [7.5, 0.6, 0.6, 1.5, 0] })`],
    ['heli-reload', `fly({ helis: [[0, 1.36, 0, 0]], others: [[2, 240, 0, { ammo: 0, reload: 130 }], [3, 240, 1]], at: [-3.6, 0, -4.6, -2.7, -0.1] })`],
    ['heli-pilot', `fly({ helis: [[0, 25, 0, 0.2, 0.3, -0.25], [30, 30, -60, 1.2, -0.3]], seat: 0, others: [[3, 240, 1]] })`],
    ['heli-gunner', `fly({ helis: [[0, 25, 0, 0.2, 0, -0.15], [14, 1.36, -60, 0]], seat: 1, others: [[2, 240, 0]], look: { yaw: 0.1, pitch: -0.35 } })`],
  ]
  for (const [name, script] of scenes) {
    await stage.evaluate(script)
    await shot(stage, name)
  }
}

/** Walk to a helicopter, get in and fly it, with nothing but mouse and keyboard. */
async function flight(): Promise<void> {
  const page = await open('', 640, 360)
  await page.selectOption('#map', 'sandbox')
  await page.click('#host')
  await page.waitForSelector('#pause:not([hidden])', { timeout: 40_000 })
  await page.click('#pause h2')
  await page.waitForFunction('document.pointerLockElement !== null')
  const state = () => page.evaluate(`(() => { const v = match.client.view(performance.now()); return { self: v.self, helis: v.helis } })()`) as
    Promise<{ self: PlayerState; helis: HeliState[] }>
  // Sent as events, because a simulated pointer would run into the edge of the window.
  const move = (dx: number, dy: number) =>
    page.evaluate(`dispatchEvent(new MouseEvent('mousemove', { movementX: ${dx}, movementY: ${dy} }))`)
  await page.waitForFunction('match.client.view(performance.now()).self?.alive')
  await page.keyboard.down('KeyW')
  await page.keyboard.down('ShiftLeft')
  for (let i = 0; i < 150; i++) {
    const { self, helis } = await state()
    const [near] = helis.map((h) => ({ x: h.pos.x - self.pos.x, z: h.pos.z - self.pos.z })).sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))
    if (Math.hypot(near!.x, near!.z) < 3) break
    const turn = angleBetween(self.yaw, Math.atan2(-near!.x, -near!.z))
    if (Math.abs(turn) > 0.03) await move(-turn / 0.0022, 0)
    await page.waitForTimeout(80)
  }
  await page.keyboard.up('KeyW')
  await page.keyboard.up('ShiftLeft')
  console.log('walked to', JSON.stringify((await state()).self.pos))
  await page.waitForFunction(`document.querySelector('#prompt').textContent === '[E] Fly the helicopter'`, null, { timeout: 5000 })
  await page.keyboard.press('KeyE')
  await page.waitForFunction(`document.querySelector('#weapon-name').textContent === 'Ebi Pods'`, null, { timeout: 5000 })
  await page.keyboard.down('KeyW')
  await page.waitForFunction('match.client.view(performance.now()).helis.some((h) => h.pos.y > 12)', null, { timeout: 15_000 })
  // Like a real stick: pushing the mouse forward lowers the nose.
  await move(0, -110)
  await page.waitForTimeout(1200)
  // A simulated click also reports a jump of the pointer, which would throw the stick over.
  await page.evaluate(`dispatchEvent(new MouseEvent('mousedown')); dispatchEvent(new MouseEvent('mouseup'))`)
  await page.waitForTimeout(300)
  await shot(page, 'flight')
  const { self, helis } = await state()
  const mine = helis.find((h) => h.id === self.vehicle)!
  const nose = rotate(mine.rot, vec(0, 0, -1))
  console.log('flying at', Math.hypot(mine.vel.x, mine.vel.z).toFixed(1), 'm/s, nose', nose.y.toFixed(2), 'height', mine.pos.y.toFixed(1), 'rockets', self.ammo)
  assert.ok(nose.y < -0.1, 'mouse forward should lower the nose')
  assert.ok(mine.vel.x * nose.x + mine.vel.z * nose.z > 1, 'and fly forward')
  assert.ok(self.ammo < 8, 'and fire a rocket')
  await page.keyboard.up('KeyW')
  await page.keyboard.press('Digit2')
  await page.waitForFunction(`document.querySelector('#weapon-name').textContent === 'Wasabi Gun'`, null, { timeout: 5000 })
  await page.keyboard.press('KeyE')
  await page.waitForFunction(`document.querySelector('#weapon-name').textContent === 'Maki Pistol'`, null, { timeout: 5000 })
  await page.close()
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
  await host.keyboard.press('Digit3')
  await holding('Sashimi Knife')
  await host.evaluate(`match.client.on((e) => { if (e.type === 'shot' && e.local) window.swung = e.weapon.id })`)
  // Nothing can be used until it has been drawn.
  await host.waitForFunction('match.client.view(performance.now()).self.cooldown === 0', null, { timeout: 5000 })
  await host.mouse.click(300, 200)
  await host.waitForFunction(`window.swung === 'sashimi-knife'`, null, { timeout: 5000 })
  await shot(host, 'knife-picked')
  await host.mouse.down({ button: 'right' })
  await host.waitForFunction(`document.querySelector('#weapon-name').textContent === 'Deflecting'`, null, { timeout: 5000 })
  await host.mouse.up({ button: 'right' })
  await holding('Sashimi Knife')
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
  const parts = { pictures, mallPictures, sandboxPictures, match, flight }
  const only = process.argv[3] as keyof typeof parts | undefined
  if (only) await parts[only]()
  else {
    // The match comes last: software rendering several scenes at once starves its connection.
    await Promise.all([pictures(), mallPictures(), sandboxPictures()])
    await match()
    await flight()
  }
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  if (errors.length) console.log(errors.slice(0, 10))
  await browser.close()
  await server.close()
}
