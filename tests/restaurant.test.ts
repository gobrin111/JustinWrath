import { expect, test } from 'vitest'
import { HALF_X, HALF_Z, RESTAURANT, RESTAURANT_BOXES } from '../src/map/restaurant.ts'
import { CROUCH_HEIGHT, RADIUS, STAND_HEIGHT } from '../src/sim/player.ts'
import { validateMap } from '../src/sim/map.ts'

const solid = RESTAURANT_BOXES.filter((b) => !b.decor)
const blocked = (x: number, z: number, y: number, height = STAND_HEIGHT): boolean => solid.some((b) =>
  x + RADIUS > b.min.x && x - RADIUS < b.max.x && z + RADIUS > b.min.z && z - RADIUS < b.max.z &&
  y + height > b.min.y && y < b.max.y)

test('the map is valid and has room for everyone to spawn', () => {
  validateMap(RESTAURANT)
  expect(RESTAURANT.spawns.length).toBeGreaterThanOrEqual(16)
  for (const { pos } of RESTAURANT.spawns) {
    expect(blocked(pos.x, pos.z, pos.y), `spawn ${pos.x},${pos.z} is inside something`).toBe(false)
  }
})

test('every spawn point can be reached on foot from every other', () => {
  const step = 0.2
  const key = (i: number, j: number) => i * 1000 + j
  const seen = new Set<number>()
  // Above step height, so low steps don't count as obstacles.
  const open = (i: number, j: number) => {
    const [x, z] = [i * step, j * step]
    return Math.abs(x) < HALF_X && Math.abs(z) < HALF_Z && !blocked(x, z, 0.47, CROUCH_HEIGHT)
  }
  const first = RESTAURANT.spawns[0]!.pos
  const queue = [[Math.round(first.x / step), Math.round(first.z / step)] as const]
  while (queue.length) {
    const [i, j] = queue.pop()!
    if (seen.has(key(i, j)) || !open(i, j)) continue
    seen.add(key(i, j))
    queue.push([i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1])
  }
  for (const { pos } of RESTAURANT.spawns) {
    const [i, j] = [Math.round(pos.x / step), Math.round(pos.z / step)]
    const near = [-1, 0, 1].some((di) => [-1, 0, 1].some((dj) => seen.has(key(i + di, j + dj))))
    expect(near, `spawn ${pos.x},${pos.z} is cut off`).toBe(true)
  }
})
