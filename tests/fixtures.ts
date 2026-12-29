import { type Box, SolidWorld } from '../src/sim/collision.ts'
import type { GameMap } from '../src/sim/map.ts'
import { vec } from '../src/sim/vec.ts'

export const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box =>
  ({ min: vec(x0, y0, z0), max: vec(x1, y1, z1) })

/** A bare floor for tests only: not a level design. */
export function testMap(extra: Box[] = [], spawns = [[-20, -20], [20, -20], [-20, 20], [20, 20], [0, 0]]): GameMap {
  return {
    id: 'test',
    collision: new SolidWorld([box(-30, -1, -30, 30, 0, 30), ...extra]),
    spawns: spawns.map(([x, z]) => ({ pos: vec(x, 0.01, z), yaw: 0 })),
    killY: -10,
  }
}

export function seeded(seed = 1): () => number {
  let s = seed
  return () => (s = (s * 48271) % 2147483647) / 2147483647
}
