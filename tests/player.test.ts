import { expect, test } from 'vitest'
import { Button, createPlayer, equipTier, stepPlayer } from '../src/sim/player.ts'
import { DEFAULT_RULES as rules } from '../src/sim/rules.ts'
import { vec } from '../src/sim/vec.ts'
import { box, seeded, testMap } from './fixtures.ts'

function walker(extra = [] as ReturnType<typeof box>[], tier = 0) {
  const p = { ...createPlayer(1), alive: true, health: 100, pos: vec(0, 0.01, 0) }
  equipTier(p, tier, rules)
  const ctx = { collision: testMap(extra).collision, rules, frozen: false }
  let seq = 0
  const run = (n: number, buttons: number, yaw = 0) => {
    let shots = 0
    for (let i = 0; i < n; i++) if (stepPlayer(p, { seq: ++seq, buttons, yaw, pitch: 0, viewTick: 0 }, ctx)) shots++
    return shots
  }
  run(10, 0)
  return { p, run }
}

test('walks and sprints at the configured speeds', () => {
  const { p, run } = walker()
  run(60, Button.Forward)
  expect(-p.vel.z).toBeCloseTo(rules.move.walk, 1)
  run(60, Button.Forward | Button.Sprint)
  expect(-p.vel.z).toBeCloseTo(rules.move.sprint, 1)
  run(60, 0)
  expect(p.vel.z).toBeCloseTo(0, 1)
  expect(p.onGround).toBe(true)
})

test('jumps once per press and lands', () => {
  const { p, run } = walker()
  run(1, Button.Jump)
  expect(p.onGround).toBe(false)
  run(120, Button.Jump)
  expect(p.onGround).toBe(true)
  expect(p.pos.y).toBeCloseTo(0, 2)
})

test('walls block, and moving at an angle slides along them', () => {
  const { p, run } = walker([box(-30, 0, -3, 30, 5, -2)])
  run(120, Button.Forward)
  expect(p.pos.z).toBeCloseTo(-1.65, 2)
  run(60, Button.Forward, -Math.PI / 4)
  expect(p.pos.x).toBeGreaterThan(2)
  expect(p.pos.z).toBeCloseTo(-1.65, 2)
})

test('climbs stairs and walks back down without leaving the ground', () => {
  const { p, run } = walker([box(-5, 0, -9, 5, 0.4, -2), box(-5, 0.4, -9, 5, 0.8, -3)])
  run(65, Button.Forward)
  expect(p.pos.y).toBeCloseTo(0.8, 2)
  for (let i = 0; i < 80; i++) { run(1, Button.Back); expect(p.onGround).toBe(true) }
  expect(p.pos.y).toBeCloseTo(0, 2)
})

test('cannot stand up under a low ceiling', () => {
  const { p, run } = walker([box(-5, 1.4, -4, 5, 3, -1)])
  run(80, Button.Forward | Button.Crouch)
  run(5, 0)
  expect(p.crouched).toBe(true)
  run(120, Button.Back)
  expect(p.crouched).toBe(false)
})

test('random input never escapes a closed, cluttered room', () => {
  const walls = [box(-6, 0, -6, 6, 9, -5), box(-6, 0, 5, 6, 9, 6), box(-6, 0, -6, -5, 9, 6), box(5, 0, -6, 6, 9, 6)]
  const clutter = [box(1, 0, 1, 2, 0.4, 3), box(-3, 0, -3, -2, 1, -1), box(-2, 0, -3, -1.2, 2, -2), box(2, 1.5, -4, 4, 2, -1)]
  for (let s = 1; s <= 20; s++) {
    const rand = seeded(s * 7919)
    const { p, run } = walker([...walls, ...clutter])
    for (let i = 0; i < 300; i++) {
      run(8, Math.floor(rand() * 128), rand() * 7)
      if (Math.abs(p.pos.x) > 4.66 || Math.abs(p.pos.z) > 4.66 || p.pos.y < -0.01) throw new Error(`escaped: ${JSON.stringify(p.pos)}`)
    }
  }
})

test('the pistol fires once per press, holds eight, then reloads', () => {
  const { p, run } = walker()
  run(30, 0)
  expect(run(60, Button.Fire)).toBe(1)
  const { interval, magazine, reload } = rules.ladder[0]!
  expect(magazine).toBe(8)
  let fired = 1
  for (let i = 0; i < 12; i++) { run(interval, 0); if (p.reload === 0) fired += run(1, Button.Fire) }
  expect(fired).toBe(8)
  run(reload, 0)
  expect(p.ammo).toBe(8)
})

test('automatic weapons follow their interval', () => {
  const auto = { ...rules, ladder: [{ ...rules.ladder[0]!, automatic: true, interval: 6 }] }
  const { p } = walker()
  equipTier(p, 0, auto)
  let shots = 0
  const ctx = { collision: testMap().collision, rules: auto, frozen: false }
  for (let i = 0; i < 18 + 36; i++) if (stepPlayer(p, { seq: 0, buttons: Button.Fire, yaw: 0, pitch: 0, viewTick: 0 }, ctx)) shots++
  expect(shots).toBe(7)
})
