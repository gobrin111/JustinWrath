import { expect, test } from 'vitest'
import { SANDBOX } from '../src/map/sandbox.ts'
import { Game, type GameEvent } from '../src/sim/game.ts'
import { FIRST_HELI_ID, GUN, GUNNER, POD, POD_FOCUS, type Stick, aimOf, createHeli, stepHeli, sweepHeli } from '../src/sim/heli.ts'
import { Button, createPlayer } from '../src/sim/player.ts'
import { DEFAULT_RULES as rules, type Rules, ticks } from '../src/sim/rules.ts'
import { distance, lookDir, normalizeQuat, rotate, vec, yawQuat } from '../src/sim/vec.ts'
import { seeded } from './fixtures.ts'

const context = { collision: SANDBOX.collision, rules, frozen: false, flight: SANDBOX.flight }
const HELI = FIRST_HELI_ID

function flyer(height = 1.36) {
  const h = createHeli(HELI, { pos: vec(0, height - 1.36, 0), yaw: 0 }, rules.heli)
  if (height > 2) Object.assign(h, { onGround: false, lift: 1 })
  let damage = 0
  const fly = (seconds: number, stick: Partial<Stick> = {}) => {
    for (let i = 0; i < seconds * 60; i++) {
      damage += stepHeli(h, { manned: true, lift: 0, turn: 0, roll: 0, pitch: 0, ...stick }, context)
    }
  }
  return { h, fly, get damage() { return damage } }
}
const upOf = (h: { rot: Parameters<typeof rotate>[0] }) => rotate(h.rot, vec(0, 1, 0)).y

test('takes off, hovers hands-off, and lands gently', () => {
  const f = flyer()
  f.fly(3, { lift: 1 })
  expect(f.h.pos.y).toBeGreaterThan(12)
  f.fly(6)
  const y = f.h.pos.y
  f.fly(3)
  expect(f.h.pos.y).toBeCloseTo(y, 0)
  // Ease down in short taps
  for (let i = 0; i < 100 && !f.h.onGround; i++) { f.fly(0.12, { lift: -1 }); f.fly(0.3) }
  expect(f.h.onGround).toBe(true)
  expect(f.damage).toBe(0)
})

test('tilting forward flies forward, loses height without extra lift, and does not level itself', () => {
  const f = flyer(60)
  f.fly(0.4, { pitch: -1 })
  const tilt = upOf(f.h)
  expect(tilt).toBeLessThan(0.95)
  f.fly(3)
  expect(upOf(f.h)).toBeLessThan(0.97)
  expect(f.h.pos.z).toBeLessThan(-10)
  expect(f.h.pos.y).toBeLessThan(59)
  const g = flyer(60)
  g.fly(0.4, { pitch: -1 })
  g.fly(5, { lift: 1 })
  console.log('top speed', Math.hypot(g.h.vel.x, g.h.vel.z).toFixed(1), 'm/s')
  expect(Math.hypot(g.h.vel.x, g.h.vel.z)).toBeGreaterThan(18)
})

test('sticks turn it the right way', () => {
  const nose = (f: ReturnType<typeof flyer>) => rotate(f.h.rot, vec(0, 0, -1))
  const up = flyer(60); up.fly(0.3, { pitch: 1 })
  expect(nose(up).y).toBeGreaterThan(0.1)
  const left = flyer(60); left.fly(0.3, { turn: 1 })
  expect(nose(left).x).toBeLessThan(-0.1)
  const right = flyer(60); right.fly(0.3, { roll: 1 })
  expect(rotate(right.h.rot, vec(1, 0, 0)).y).toBeLessThan(-0.1)
  right.fly(2)
  expect(right.h.pos.x).toBeGreaterThan(1)
})

test('a full roll is possible with enough height', () => {
  const f = flyer(80)
  let lowest = 1
  for (let i = 0; i < 40; i++) { f.fly(0.1, { roll: 1 }); lowest = Math.min(lowest, upOf(f.h)) }
  expect(lowest).toBeLessThan(-0.9)
  expect(f.damage).toBe(0)
})

test('hard landings hurt, and landing upside down is fatal', () => {
  const hard = flyer(40)
  hard.fly(8, { lift: -1 })
  console.log('full-speed drop costs', Math.round(hard.damage), 'of', rules.heli.health)
  expect(hard.damage).toBeGreaterThan(80)
  const flipped = flyer(20)
  flipped.fly(1.5, { roll: 1 })
  flipped.fly(6)
  expect(flipped.damage).toBeGreaterThan(rules.heli.health)
})

test('the edges and ceiling hold it in without damage', () => {
  for (const [roll, pitch] of [[0, -1], [0.7, -0.7], [0, 1]] as const) {
    const f = flyer(60)
    f.fly(0.45, { roll, pitch })
    for (let i = 0; i < 40; i++) f.fly(1, { lift: f.h.pos.y < 50 ? 1 : 0 })
    expect(Math.abs(f.h.pos.x)).toBeLessThan(199)
    expect(Math.abs(f.h.pos.z)).toBeLessThan(199)
  }
  const high = flyer(60)
  high.fly(60, { lift: 1 })
  expect(high.h.pos.y).toBeGreaterThan(95)
  expect(high.h.pos.y).toBeLessThan(115)
  expect(high.damage).toBe(0)
})

test('shots only hit where the hull is, whichever way it is turned', () => {
  const craft = { pos: vec(5, 20, 5), rot: yawQuat(Math.PI / 2) }
  // Facing -X, so the tail is on the +X side.
  expect(sweepHeli(vec(9, 20.7, 0), vec(0, 0, 10), 0.05, craft)).not.toBeNull()
  expect(sweepHeli(vec(1, 20.7, 0), vec(0, 0, 10), 0.05, craft)).toBeNull()
  expect(sweepHeli(vec(5, 30, 5), vec(0, -20, 0), 0.05, craft)).toBeCloseTo((10 - 2) / 20, 1)
})

test('both pods are aimed at the same far spot', () => {
  const p = { ...createPlayer(1), vehicle: HELI, seat: 0 }
  const craft = { pos: vec(1, 30, 2), rot: normalizeQuat({ x: 0.2, y: 0.4, z: -0.1, w: 0.9 }) }
  const ends = [3, 4].map((ammo) => {
    const a = aimOf({ ...p, ammo }, craft)
    expect(distance(a.origin, craft.pos)).toBeCloseTo(Math.hypot(POD.x, POD.y, POD.z), 3)
    const d = lookDir(a.yaw, a.pitch)
    const l = POD_FOCUS + POD.z
    return vec(a.origin.x + d.x * l, a.origin.y + d.y * l, a.origin.z + d.z * l)
  })
  expect(distance(ends[0]!, ends[1]!)).toBeLessThan(0.2)
})

/** Three players on the sandbox: A and B beside the first helicopter, C in the open. */
function scene(change: Partial<Rules> = {}) {
  const game = new Game(SANDBOX, { ...rules, spawnProtection: 0, equipDelay: 0, freeWeapons: true, ...change }, seeded())
  for (const [i, name] of ['A', 'B', 'C'].entries()) game.addPlayer(i + 1, name)
  const [a, b, c] = [1, 2, 3].map((id) => game.player(id)!) as [ReturnType<typeof createPlayer>, ReturnType<typeof createPlayer>, ReturnType<typeof createPlayer>]
  a.pos = vec(-16.5, 0.001, 0)
  b.pos = vec(-11.5, 0.001, 0)
  c.pos = vec(-14, 0.001, -40)
  const events: GameEvent[] = []
  let seq = 0
  type Held = { buttons?: number; yaw?: number; pitch?: number }
  const run = (n: number, held: [Held?, Held?, Held?] = []) => {
    for (let i = 0; i < n; i++) {
      seq++
      for (const id of [1, 2, 3]) {
        const { buttons = 0, yaw = 0, pitch = 0 } = held[id - 1] ?? {}
        game.queueCommand(id, { seq, buttons, yaw, pitch, viewTick: game.tick })
      }
      game.step()
      events.push(...game.takeEvents())
    }
  }
  return { game, a, b, c, run, events, heli: () => game.helis[0]! }
}
const USE = { buttons: Button.Use }

test('first in flies, second gets the gun; holding the key does not hop in and out', () => {
  const { a, b, run, heli } = scene()
  run(30, [USE])
  run(1)
  run(1, [undefined, USE])
  expect(heli().crew).toEqual([1, 2])
  expect([a.vehicle, a.seat, a.ammo, b.seat, b.ammo]).toEqual([HELI, 0, 8, GUNNER, 60])
  // The gun seat is taken, so asking for it does nothing. Once it is free, it works.
  run(1, [{ buttons: Button.Weapon2 }])
  expect(a.seat).toBe(0)
  run(1, [undefined, USE])
  expect([b.vehicle, b.ammo, heli().crew[1]]).toEqual([0, 8, 0])
  run(1, [{ buttons: Button.Weapon2 }])
  expect([a.seat, a.ammo]).toEqual([1, 60])
})

test('nobody can board from far away or a full helicopter', () => {
  const { a, c, run } = scene()
  run(1, [USE, USE, USE])
  expect(a.vehicle).toBe(HELI)
  expect(c.vehicle).toBe(0)
  c.pos = vec(-14, 0.001, 2.5)
  run(1)
  run(1, [undefined, undefined, USE])
  expect(c.vehicle).toBe(0)
})

test('flying carries the gunner along, bailing out keeps the speed, and swapping seats does not refill ammo', () => {
  const { a, b, run, heli } = scene()
  run(1, [USE, USE])
  run(180, [{ buttons: Button.Forward | Button.Stick }])
  expect(heli().pos.y).toBeGreaterThan(8)
  expect(b.pos).toEqual(heli().pos)
  run(1, [{ buttons: Button.Fire | Button.Stick }])
  expect(a.ammo).toBe(7)
  run(1, [undefined, USE])
  expect(b.vehicle).toBe(0)
  expect(distance(b.pos, heli().pos)).toBeGreaterThan(2)
  expect(b.vel.y).toBeGreaterThan(2)
  run(1, [{ buttons: Button.Weapon2 | Button.Stick }])
  run(1, [{ buttons: Button.Weapon1 | Button.Stick }])
  expect([a.seat, a.ammo]).toEqual([0, 7])
})

test('shooting it down kills the crew, credits the shooter, and a new one arrives', () => {
  const { game, a, b, c, run, events, heli } = scene()
  run(1, [USE, USE])
  c.tier = 1
  let shots = 0
  // C looks back along +Z, slightly up at the hull. Only the rocket launcher is used.
  for (; shots < 12 && heli().alive; shots++) {
    c.ammo = 1
    c.reload = c.cooldown = 0
    run(1, [undefined, undefined, { buttons: Button.Fire, yaw: Math.PI }])
    run(130, [undefined, undefined, { yaw: Math.PI }])
  }
  console.log('launcher hits to shoot it down:', shots)
  expect(shots).toBeLessThanOrEqual(4)
  expect([a.alive, b.alive]).toEqual([false, false])
  expect(events.filter((e) => e.type === 'kill')).toEqual([1, 2].map((victim) =>
    expect.objectContaining({ killer: 3, victim, weapon: 'ebi-launcher' })))
  expect(game.scores.find((s) => s.id === 3)!.kills).toBe(2)
  run(rules.heli.respawn + 2)
  expect([heli().alive, heli().health, heli().crew]).toEqual([true, 400, [0, 0]])
  expect([a.alive, a.vehicle]).toEqual([true, 0])
})

test('rockets come out of alternate pods and hurt people on the ground, never the crew', () => {
  const { game, a, b, c, run, events, heli } = scene()
  run(1, [USE, USE])
  c.pos = vec(-14, 0.001, -POD_FOCUS)
  const origins = new Set<number>()
  for (let i = 0; i < 40; i++) {
    run(1, [{ buttons: Button.Fire | Button.Stick }])
    for (const s of game.shots) if (s.shooter === 1) origins.add(Math.round((s.origin.x + 14) * 10) / 10)
  }
  run(80)
  expect([...origins].sort()).toEqual([-1.7, 1.7])
  expect(c.alive).toBe(false)
  expect([a.alive, a.health, b.alive, heli().health]).toEqual([true, 100, true, 400])
  expect(events).toContainEqual(expect.objectContaining({ type: 'kill', killer: 1, victim: 3, weapon: 'ebi-pods' }))
})

test('the gunner hits what they aim at, from the gun', () => {
  const { game, c, run } = scene()
  run(1, [USE, USE])
  const from = vec(-14 + GUN.x, 1.36 + GUN.y, GUN.z)
  const yaw = 0
  const pitch = Math.atan2(0.9 - from.y, 40 + GUN.z)
  run(90, [undefined, { buttons: Button.Fire, yaw, pitch }])
  expect(game.shots[0]?.weapon).toBe('wasabi-gun')
  expect(c.alive).toBe(false)
})

test('a pilot who disconnects or dies leaves an empty helicopter that comes down and goes home', () => {
  const { game, run, heli } = scene()
  run(1, [USE])
  run(200, [{ buttons: Button.Forward | Button.Stick }])
  game.removePlayer(1)
  expect(heli().crew).toEqual([0, 0])
  run(rules.heli.respawn + rules.heli.abandoned + ticks(15))
  expect(heli().alive).toBe(true)
  expect(distance(heli().pos, vec(-14, 1.36, 0))).toBeLessThan(0.1)
})

test('helicopter kills never move anyone up in the normal gun game', () => {
  const { a, b, c, run } = scene({ freeWeapons: false, killsPerTier: 1 })
  run(1, [USE])
  b.pos = vec(80, 0.001, 80)
  c.pos = vec(-14, 0.001, -POD_FOCUS)
  run(60, [{ buttons: Button.Fire | Button.Stick }])
  run(80)
  expect(c.alive).toBe(false)
  expect(a.tier).toBe(0)
})
