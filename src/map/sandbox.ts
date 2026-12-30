import { type Box, SolidWorld } from '../sim/collision.ts'
import type { GameMap, SpawnPoint } from '../sim/map.ts'
import { vec } from '../sim/vec.ts'

/** A huge flat field for trying things out, vehicles above all. */
export const HALF = 200
const EDGE = 1
const TALL = 200

export const PADS: readonly SpawnPoint[] = [
  { pos: vec(-14, 0, 0), yaw: 0 },
  { pos: vec(14, 0, 0), yaw: 0 },
]

const walls: Box[] = [
  { min: vec(-HALF - EDGE, -1, -HALF - EDGE), max: vec(HALF + EDGE, 0, HALF + EDGE) },
  { min: vec(-HALF - EDGE, 0, -HALF - EDGE), max: vec(-HALF, TALL, HALF + EDGE) },
  { min: vec(HALF, 0, -HALF - EDGE), max: vec(HALF + EDGE, TALL, HALF + EDGE) },
  { min: vec(-HALF, 0, -HALF - EDGE), max: vec(HALF, TALL, -HALF) },
  { min: vec(-HALF, 0, HALF), max: vec(HALF, TALL, HALF + EDGE) },
]

/** Two rings around the pads, so that everyone starts within a short run of a helicopter and each other. */
const ring = (count: number, radius: number, turn: number): SpawnPoint[] => Array.from({ length: count }, (_, i) => {
  const a = ((i + turn) / count) * Math.PI * 2
  const [x, z] = [Math.cos(a) * radius, Math.sin(a) * radius]
  return { pos: vec(x, 0.02, z), yaw: Math.atan2(x, z) }
})

export const SANDBOX: GameMap = {
  id: 'sandbox',
  collision: new SolidWorld(walls),
  spawns: [...ring(8, 26, 0), ...ring(12, 55, 0.5)],
  killY: -10,
  helis: PADS,
  flight: { x: HALF - 20, z: HALF - 20, ceiling: 110 },
}
