import { expect, test } from 'vitest'
import { MAPS } from '../src/map/index.ts'
import { SolidWorld } from '../src/sim/collision.ts'
import { validateMap } from '../src/sim/map.ts'
import { Button, CROUCH_HEIGHT, RADIUS, STAND_HEIGHT, createPlayer, equipTier, stepPlayer } from '../src/sim/player.ts'
import { DEFAULT_RULES as rules } from '../src/sim/rules.ts'
import { distance, vec } from '../src/sim/vec.ts'
import { box, seeded } from './fixtures.ts'

const fits = (world: SolidWorld, x: number, y: number, z: number, height = STAND_HEIGHT): boolean =>
  !world.overlaps(vec(x, y + height / 2, z), vec(RADIUS, height / 2, RADIUS))

for (const { name, map } of MAPS) {
  const world = map.collision as SolidWorld

  test(`${name}: valid, with room for everyone to spawn on solid ground`, () => {
    validateMap(map)
    expect(map.spawns.length).toBeGreaterThanOrEqual(16)
    for (const { pos } of map.spawns) {
      expect(fits(world, pos.x, pos.y, pos.z), `spawn ${pos.x},${pos.y},${pos.z} is inside something`).toBe(true)
      expect(fits(world, pos.x, pos.y - 0.1, pos.z), `spawn ${pos.x},${pos.y},${pos.z} is in the air`).toBe(false)
    }
  })

  test(`${name}: every spawn can be reached on foot from every other`, () => {
    // The sandbox is huge and has nothing to squeeze between.
    const cell = map.id === 'sandbox' ? 2 : 0.3
    const levels = new Map<string, number[]>()
    const queue: [number, number, number][] = []
    /** Stand on whatever is here, going up or down by at most one step. */
    const visit = (i: number, j: number, from: number) => {
      const [x, z] = [i * cell, j * cell]
      const top = from + rules.move.stepHeight - 0.01
      if (!fits(world, x, top, z, CROUCH_HEIGHT)) return
      const half = vec(RADIUS, CROUCH_HEIGHT / 2, RADIUS)
      const drop = 0.9
      const hit = world.sweep(vec(x, top + half.y, z), half, vec(0, -drop, 0))
      if (!hit) return
      const y = top - hit.t * drop + 0.001
      const known = levels.get(`${i},${j}`) ?? []
      if (known.some((k) => Math.abs(k - y) < 0.1)) return
      levels.set(`${i},${j}`, [...known, y])
      queue.push([i, j, y])
    }
    const cellOf = (v: number) => Math.round(v / cell)
    const first = map.spawns[0]!.pos
    visit(cellOf(first.x), cellOf(first.z), first.y)
    while (queue.length) {
      const [i, j, y] = queue.pop()!
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) visit(i + di, j + dj, y)
    }
    for (const { pos } of map.spawns) {
      const near = [-1, 0, 1].some((di) => [-1, 0, 1].some((dj) =>
        levels.get(`${cellOf(pos.x) + di},${cellOf(pos.z) + dj}`)?.some((y) => Math.abs(y - pos.y) < 0.3)))
      expect(near, `spawn ${pos.x},${pos.y},${pos.z} is cut off`).toBe(true)
    }
    for (const pos of map.healthPacks ?? []) {
      const at = `health pack ${pos.x},${pos.y},${pos.z}`
      expect(fits(world, pos.x, pos.y + 0.02, pos.z), `${at} is inside something`).toBe(true)
      expect(levels.get(`${cellOf(pos.x)},${cellOf(pos.z)}`)?.some((y) => Math.abs(y - pos.y) < 0.1), `${at} is cut off`).toBe(true)
      for (const s of map.spawns) expect(distance(s.pos, pos), `${at} is on a spawn`).toBeGreaterThan(2.5)
    }
  }, 20_000)

  test(`${name}: nobody can get out or stuck inside anything`, () => {
    const rand = seeded(77)
    map.spawns.forEach(({ pos }) => {
      const p = { ...createPlayer(1), alive: true, health: 100, pos: { ...pos } }
      equipTier(p, 0, rules)
      for (let i = 0; i < 60; i++) {
        // Now and then, thrown about as if by a rocket
        if (i % 6 === 0) { p.vel = vec(rand() * 30 - 15, rand() * 20, rand() * 30 - 15); p.onGround = false }
        const cmd = { seq: 0, buttons: Math.floor(rand() * 128) | Button.Forward, yaw: rand() * 7, pitch: 0, viewTick: 0 }
        for (let k = 0; k < 15; k++) stepPlayer(p, cmd, { collision: world, rules, frozen: false })
        const at = `${p.pos.x},${p.pos.y},${p.pos.z}`
        expect(p.pos.y, `fell out at ${at}`).toBeGreaterThan(-0.01)
        expect(fits(world, p.pos.x, p.pos.y + 0.002, p.pos.z, p.crouched ? CROUCH_HEIGHT - 0.01 : STAND_HEIGHT - 0.01), `inside something at ${at}`).toBe(true)
      }
    })
  }, 20_000)
}

test('the mall stairs and escalators can be walked up', () => {
  const { map } = MAPS.find((m) => m.map.id === 'mall')!
  const walk = (x: number, z: number, legs: [yaw: number, ticks: number][]) => {
    const p = { ...createPlayer(1), alive: true, health: 100, pos: vec(x, 0.01, z) }
    equipTier(p, 0, rules)
    for (const [yaw, ticks] of legs) for (let i = 0; i < ticks; i++) {
      stepPlayer(p, { seq: 0, buttons: Button.Forward, yaw, pitch: 0, viewTick: 0 }, { collision: map.collision, rules, frozen: false })
    }
    return p.pos.y
  }
  expect(walk(-7.9, -3.5, [[Math.PI, 68], [Math.PI / 2, 80]])).toBeCloseTo(4.2, 1)
  expect(walk(-3, -9.75, [[-Math.PI / 2, 130]])).toBeCloseTo(4.2, 1)
})

test('angled walls stop players flush and let them slide', () => {
  // A wall at 45 degrees across the path
  const world = new SolidWorld([box(-20, -1, -20, 20, 0, 20), {
    points: [{ x: -5, z: -7 }, { x: 5, z: 3 }, { x: 5.2, z: 2.8 }, { x: -4.8, z: -7.2 }], minY: 0, maxY: 4,
  }])
  const p = { ...createPlayer(1), alive: true, health: 100, pos: vec(0, 0.01, 2) }
  equipTier(p, 0, rules)
  for (let i = 0; i < 70; i++) {
    stepPlayer(p, { seq: 0, buttons: Button.Forward, yaw: 0, pitch: 0, viewTick: 0 }, { collision: world, rules, frozen: false })
  }
  // Pushed sideways along the wall x - z = 2, keeping the player's width away from it
  expect(p.pos.x).toBeLessThan(-0.5)
  expect(p.pos.x - p.pos.z).toBeCloseTo(2 - RADIUS * 2, 1)
})
