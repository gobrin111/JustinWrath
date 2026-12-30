import { expect, test } from 'vitest'
import { type ClientEvent, ClientSession } from '../src/net/client.ts'
import { createLoopback } from '../src/net/connection.ts'
import { HostSession } from '../src/net/host.ts'
import { decodeCommands, decodeSnapshot, encodeCommands } from '../src/net/protocol.ts'
import { Button } from '../src/sim/player.ts'
import { DEFAULT_RULES } from '../src/sim/rules.ts'
import { type Vec3, distance, vec } from '../src/sim/vec.ts'
import { SANDBOX } from '../src/map/sandbox.ts'
import type { GameMap } from '../src/sim/map.ts'
import { box, seeded, testMap } from './fixtures.ts'

/** Host and clients on a fake clock, over links with latency, jitter and loss. */
class Lab {
  now = 0
  map: GameMap = testMap([box(-8, 0, -8, -4, 0.4, -4), box(3, 0, 3, 5, 3, 9)])
  host: HostSession
  clients: ClientSession[] = []
  #mail: { at: number; order: number; deliver: () => void }[] = []
  #order = 0
  #rand = seeded(42)
  constructor(rules = DEFAULT_RULES, map?: GameMap) {
    if (map) this.map = map
    this.host = new HostSession(this.map, rules)
  }

  join(name: string, { latency = 0, jitter = 0, loss = 0 } = {}) {
    let lastReliable = 0
    const [mine, theirs] = createLoopback((deliver, reliable) => {
      if (!reliable && this.#rand() < loss) return
      let at = this.now + latency + this.#rand() * jitter
      if (reliable) at = lastReliable = Math.max(at, lastReliable)
      this.#mail.push({ at, order: this.#order++, deliver })
    })
    this.host.accept(theirs)
    const client = new ClientSession(mine, name, () => this.map)
    const events: ClientEvent[] = []
    client.on((e) => events.push(e))
    this.clients.push(client)
    return { client, events, conn: mine }
  }

  async run(ms: number, each?: () => void) {
    for (const end = this.now + ms; this.now < end; this.now += 4) {
      this.#mail.sort((a, b) => a.at - b.at || a.order - b.order)
      while (this.#mail[0] && this.#mail[0].at <= this.now) this.#mail.shift()!.deliver()
      this.host.update(this.now)
      for (const c of this.clients) c.update(this.now)
      each?.()
      await Promise.resolve()
    }
  }
}

test('prediction matches the host exactly when nothing is lost', async () => {
  const lab = new Lab()
  const { client } = lab.join('A', { latency: 60 })
  await lab.run(1500)
  const rand = seeded(9)
  let last = client.view(lab.now).self!.pos
  let worst = 0
  let i = 0
  await lab.run(8000, () => {
    if (i++ % 60 === 0) client.input = { buttons: Math.floor(rand() * 128), yaw: rand() * 6, pitch: 0 }
    const pos = client.view(lab.now).self!.pos
    worst = Math.max(worst, distance(pos, last))
    last = pos
  })
  client.input = { buttons: 0, yaw: 0, pitch: 0 }
  // Long enough to land from a jump and slide to a stop: until then the client is rightly ahead.
  await lab.run(3000)
  expect(client.view(lab.now).self!.pos).toEqual(lab.host.game.player(client.id!)!.pos)
  // No visible jumps: at most about two ticks of motion between 4 ms frames.
  expect(worst).toBeLessThan(0.45)
})

test('eight players on poor links stay in sync', async () => {
  const lab = new Lab()
  const all = Array.from({ length: 8 }, (_, i) => lab.join(`P${i}`, i ? { latency: 20 * i, jitter: 20, loss: 0.1 } : {}))
  await lab.run(2000)
  const rand = seeded(3)
  let i = 0
  await lab.run(5000, () => {
    if (i++ % 50 === 0) for (const { client } of all) client.input = { buttons: Math.floor(rand() * 16), yaw: rand() * 6, pitch: 0 }
  })
  for (const { client } of all) client.input = { buttons: 0, yaw: 0, pitch: 0 }
  await lab.run(1500)
  for (const { client } of all) {
    const view = client.view(lab.now)
    expect(view.others).toHaveLength(7)
    expect(client.scores).toHaveLength(8)
    for (const p of [view.self!, ...view.others]) {
      expect(distance(p.pos, lab.host.game.player(p.id)!.pos)).toBeLessThan(0.02)
    }
  }
}, 20_000)

test('a laggy player can hit a moving target they are aiming at', async () => {
  const lab = new Lab()
  const target = lab.join('Target')
  const shooter = lab.join('Shooter', { latency: 75, jitter: 10, loss: 0.05 })
  await lab.run(3000)
  const t = lab.host.game.player(target.client.id!)!
  const s = lab.host.game.player(shooter.client.id!)!
  s.pos = vec(0, 0.001, 12)
  t.pos = vec(-6, 0.001, 0)
  target.client.input = { buttons: Button.Right, yaw: 0, pitch: 0 }
  await lab.run(500)
  let frame = 0
  await lab.run(1200, () => {
    const view = shooter.client.view(lab.now)
    const enemy = view.others[0]!
    const me = view.self!.pos
    // Lead the target by the flight time, judging only by what is on the shooter's screen.
    const flight = distance(me, enemy.pos) / DEFAULT_RULES.ladder[0]!.speed
    const x = enemy.pos.x + enemy.vel.x * flight
    const buttons = lab.now < 4700 && frame++ % 100 < 50 ? Button.Fire : 0
    shooter.client.input = { buttons, yaw: Math.atan2(me.x - x, me.z - enemy.pos.z), pitch: -0.05 }
  })
  await lab.run(800)
  const shots = shooter.events.filter((e) => e.type === 'shot' && e.local).length
  const landed = (events: ClientEvent[]) => events.filter((e) => e.type === 'impact' && e.target === target.client.id).length
  expect(shots).toBeGreaterThanOrEqual(3)
  expect(landed(shooter.events)).toBe(shots)
  // The victim's screen shows the same shots landing.
  expect(landed(target.events)).toBe(shots)
})

test('every shot is seen exactly once by everyone, even with heavy packet loss', async () => {
  const lab = new Lab()
  const a = lab.join('A')
  const b = lab.join('B', { latency: 40, jitter: 30, loss: 0.2 })
  await lab.run(3000)
  lab.host.game.player(a.client.id!)!.pos = vec(0, 0.001, 20)
  lab.host.game.player(b.client.id!)!.pos = vec(-15, 0.001, -15)
  let i = 0
  await lab.run(6000, () => { a.client.input = { buttons: i++ % 60 < 30 ? Button.Fire : 0, yaw: 2, pitch: 0.1 } })
  a.client.input = { buttons: 0, yaw: 0, pitch: 0 }
  await lab.run(3000)
  const count = (events: ClientEvent[], type: 'shot' | 'impact') => events.filter((e) => e.type === type).length
  const fired = count(a.events, 'shot')
  expect(fired).toBeGreaterThan(12)
  expect(count(b.events, 'shot')).toBe(fired)
  expect(count(a.events, 'impact')).toBe(fired)
  expect(count(b.events, 'impact')).toBe(fired)
  expect(b.client.view(lab.now).projectiles).toHaveLength(0)
})

test('a weapon picked by a lagging player shows up at once and matches the host', async () => {
  const lab = new Lab({ ...DEFAULT_RULES, freeWeapons: true })
  const { client } = lab.join('A', { latency: 80 })
  await lab.run(1500)
  client.input = { buttons: Button.Weapon2, yaw: 0, pitch: 0 }
  await lab.run(40)
  expect(client.view(lab.now).self!.tier).toBe(1)
  expect(lab.host.game.player(client.id!)!.tier).toBe(0)
  client.input = { buttons: 0, yaw: 0, pitch: 0 }
  let flickered = false
  await lab.run(1000, () => { flickered ||= client.view(lab.now).self!.tier !== 1 })
  expect(flickered).toBe(false)
  expect(lab.host.game.player(client.id!)!.tier).toBe(1)
})

test('rocket jumps are predicted exactly, with no rubber-banding', async () => {
  const launcherOnly = { ...DEFAULT_RULES, ladder: [DEFAULT_RULES.ladder[1]!] }
  const lab = new Lab(launcherOnly)
  const { client } = lab.join('Jumper', { latency: 70 })
  await lab.run(2500)
  let last = client.view(lab.now).self!
  let peak = 0
  let worst = 0
  let t = 0
  // Jump and fire at the floor behind, twice, then stand still.
  await lab.run(3600, () => {
    const beat = t++ % 450
    client.input = { buttons: beat < 20 ? Button.Jump | Button.Fire | Button.Forward : beat < 200 ? Button.Forward : 0, yaw: 0, pitch: -1.3 }
    const self = client.view(lab.now).self!
    peak = Math.max(peak, self.pos.y)
    // Compare each frame's movement with the speed at that moment.
    if (self.life === last.life) worst = Math.max(worst, distance(self.pos, last.pos))
    last = self
  })
  client.input = { buttons: 0, yaw: 0, pitch: 0 }
  await lab.run(3000)
  expect(peak).toBeGreaterThan(4)
  // At about 17 m/s a tick covers 0.28 m; a correction of the whole push would be far more.
  expect(worst).toBeLessThan(0.6)
  expect(client.view(lab.now).self!.pos).toEqual(lab.host.game.player(client.id!)!.pos)
})

test('a pilot with lag flies exactly what the host flies, and the gunner sees it smoothly', async () => {
  const lab = new Lab({ ...DEFAULT_RULES, freeWeapons: true }, SANDBOX)
  const pilot = lab.join('Pilot', { latency: 70 }).client
  const gunner = lab.join('Gunner', { latency: 50 }).client
  await lab.run(2000)
  const beside = (id: number, x: number) => { lab.host.game.player(id)!.pos = vec(x, 0.001, 0) }
  beside(pilot.id!, -16.5)
  beside(gunner.id!, -11.5)
  await lab.run(500)
  pilot.input = { buttons: Button.Use, yaw: 2.9, pitch: 0 }
  await lab.run(200)
  gunner.input = { buttons: Button.Use, yaw: 0, pitch: 0 }
  await lab.run(400)
  expect(lab.host.game.helis[0]!.crew).toEqual([pilot.id, gunner.id])
  gunner.input = { buttons: 0, yaw: 0, pitch: -0.3 }
  let t = 0
  const jumps = { pilot: 0, gunner: 0 }
  const last: Record<string, { x: number; y: number; z: number }> = {}
  const heliOf = (c: ClientSession) => c.view(lab.now).helis[0]!
  pilot.input = () => {
    const s = t++ / 60
    const fire = s > 3 ? Button.Fire : 0
    return { buttons: Button.Stick | fire | (s % 4 < 2.5 ? Button.Forward : 0) | (s % 5 < 1 ? Button.Left : 0), yaw: Math.sin(s * 2) * 0.4, pitch: Math.cos(s * 2.6) * 0.4 }
  }
  await lab.run(9000, () => {
    for (const [name, c] of [['pilot', pilot], ['gunner', gunner]] as const) {
      const { pos } = heliOf(c)
      if (last[name]) jumps[name] = Math.max(jumps[name], distance(pos, last[name]))
      last[name] = pos
    }
  })
  expect(t).toBeGreaterThan(500)
  expect(lab.host.game.helis[0]!.pos.y).toBeGreaterThan(5)
  console.log('largest movement in 4 ms:', jumps)
  // At 35 m/s, 4 ms is 0.14 m. Corrections would show up as more.
  expect(jumps.pilot).toBeLessThan(0.3)
  expect(jumps.gunner).toBeLessThan(0.6)
  // Drop the pilot's input so both settle on the same command, then compare everything.
  pilot.input = { buttons: Button.Stick, yaw: 0, pitch: 0 }
  await lab.run(30)
  const seen: Vec3[] = []
  const truth: Vec3[] = []
  // The pilot sees each position before the host reaches it, so look for each one in the host's record.
  // Record every one it sets, because it sometimes runs two commands in a row.
  const flown = lab.host.game.helis[0]!
  let current = flown.pos
  Object.defineProperty(flown, 'pos', { enumerable: true, get: () => current, set: (p: Vec3) => { current = p; truth.push(p) } })
  await lab.run(1500, () => { seen.push(pilot.view(lab.now + 1e6).helis[0]!.pos) })
  const gap = Math.max(...seen.slice(0, 200).map((s) => Math.min(...truth.map((p) => distance(p, s)))))
  console.log('largest gap between pilot and host:', gap, 'm')
  expect(gap).toBeLessThan(1e-5)
})

test('full rooms, version mismatches and silent players are turned away', async () => {
  const lab = new Lab({ ...DEFAULT_RULES, maxPlayers: 2 })
  lab.join('A')
  const b = lab.join('B')
  await lab.run(100)
  const c = lab.join('C')
  await lab.run(100)
  expect(c.events).toContainEqual({ type: 'end', reason: 'full' })

  b.client.leave()
  await lab.run(100)
  expect(lab.host.game.players).toHaveLength(1)

  const d = lab.join('D')
  await lab.run(100)
  expect(lab.host.game.players).toHaveLength(2)
  lab.clients.splice(lab.clients.indexOf(d.client), 1)
  await lab.run(11_000)
  expect(lab.host.game.players).toHaveLength(1)
})

test('losing the host ends the match', async () => {
  const lab = new Lab()
  const a = lab.join('A')
  await lab.run(200)
  lab.host.close()
  await lab.run(100)
  expect(a.events).toContainEqual({ type: 'end', reason: 'closed' })
})

test('malformed data from peers is ignored', async () => {
  const lab = new Lab()
  const { conn, client } = lab.join('A')
  await lab.run(200)
  for (const junk of [null, 7, 'x', {}, { type: 'hello' }, { type: 'ready' }, []]) conn.sendReliable(junk)
  for (const size of [0, 1, 5, 23, 400]) conn.sendUnreliable(new Uint8Array(size).fill(255).buffer)
  await lab.run(200)
  expect(lab.host.game.players).toHaveLength(1)
  expect(client.view(lab.now).self!.alive).toBe(true)
  const nan = encodeCommands([{ seq: 1, buttons: 0, yaw: NaN, pitch: 0, viewTick: 0 }])
  expect(decodeCommands(nan)).toBeNull()
  expect(decodeSnapshot(new ArrayBuffer(3), DEFAULT_RULES)).toBeNull()
})

test('everyone sees a health pack being taken', async () => {
  const lab = new Lab(DEFAULT_RULES, { ...testMap(), healthPacks: [vec(8, 0, 8), vec(-8, 0, 8)] })
  const a = lab.join('A', { latency: 40 })
  const b = lab.join('B', { latency: 40 })
  await lab.run(500)
  expect(b.client.view(lab.now).packs.map((p) => p.ready)).toEqual([true, true])
  const state = lab.host.game.player(a.client.id!)!
  Object.assign(state, { health: 20, pos: vec(-8, 0.001, 8) })
  await lab.run(300)
  expect(a.client.view(lab.now).self!.health).toBe(70)
  for (const { client, events } of [a, b]) {
    expect(client.view(lab.now).packs.map((p) => p.ready)).toEqual([true, false])
    expect(events.filter((e) => e.type === 'heal')).toEqual([{ type: 'heal', id: a.client.id, pos: vec(-8, 0, 8) }])
  }
})

test("everyone's name reaches the other players", async () => {
  const lab = new Lab()
  const a = lab.join('Justin', { latency: 40 })
  const b = lab.join('Guest', { latency: 40 })
  await lab.run(500)
  for (const [me, them, name] of [[a, b, 'Guest'], [b, a, 'Justin']] as const) {
    const view = me.client.view(lab.now)
    expect(view.others.map((p) => view.scores.find((s) => s.id === p.id)?.name)).toEqual([name])
    expect(view.others[0]!.id).toBe(them.client.id)
  }
})

test('everyone sees a rocket being deflected, including the player it now belongs to', async () => {
  const lab = new Lab({ ...DEFAULT_RULES, freeWeapons: true, spawnProtection: 0, equipDelay: 0 }, testMap())
  const a = lab.join('A', { latency: 40 })
  const b = lab.join('B', { latency: 40 })
  await lab.run(500)
  const [pa, pb] = [lab.host.game.player(a.client.id!)!, lab.host.game.player(b.client.id!)!]
  pa.pos = vec(0, 0.001, 12)
  pb.pos = vec(0, 0.001, 0)
  a.client.input = { buttons: Button.Weapon2, yaw: 0, pitch: 0 }
  // Aimed well to the side of the shooter, up into the sky
  b.client.input = { buttons: Button.Weapon3 | Button.Guard, yaw: Math.PI + 0.7, pitch: 0.5 }
  await lab.run(500)
  expect(a.client.view(lab.now).others[0]!.guarding).toBe(true)
  a.client.input = { buttons: Button.Fire, yaw: 0, pitch: 0 }
  const owners = [new Set<number>(), new Set<number>()]
  await lab.run(900, () => [a, b].forEach(({ client }, i) => {
    for (const p of client.view(lab.now).projectiles) owners[i]!.add(p.shooter)
  }))
  for (const [i, { events }] of [a, b].entries()) {
    expect(owners[i], 'both flights are drawn').toEqual(new Set([a.client.id, b.client.id]))
    expect(events.filter((e) => e.type === 'deflect')).toEqual([expect.objectContaining({ by: b.client.id })])
    expect(events.filter((e) => e.type === 'shot').map((e) => e.shooter), 'only one was fired').toEqual([a.client.id])
  }
  expect(pb.health).toBe(100)
})
