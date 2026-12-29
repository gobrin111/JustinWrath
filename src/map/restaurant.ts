import { type Box, SolidWorld } from '../sim/collision.ts'
import type { GameMap, SpawnPoint } from '../sim/map.ts'
import { type Vec3, vec } from '../sim/vec.ts'

/** The sushi restaurant. These boxes are used for both collision and drawing, so the two always agree. */
export interface MapBox extends Box { color: number; /** Drawn but not collided with. */ decor?: boolean }

export const HALF_X = 16
export const HALF_Z = 14
export const CEILING = 5

const DARK = 0x33302f
const COUNTER = 0xb9b4ab
const RED = 0xc33737
const CREAM = 0xe4d8cc
const WOOD = 0x9a6a42
const PALE_WOOD = 0xcfa878
const PAPER = 0xf6efdf
const STEEL = 0x8d989e
const TATAMI = 0xb7b36f

const boxes: MapBox[] = []
const lanterns: Vec3[] = []
const plates: Vec3[] = []

/** A box standing at height y, centred on x and z. */
function put(x: number, y: number, z: number, w: number, h: number, d: number, color: number, decor = false): void {
  boxes.push({ min: vec(x - w / 2, y, z - d / 2), max: vec(x + w / 2, y + h, z + d / 2), color, decor })
}

function shell(): void {
  put(0, -1, 0, HALF_X * 2 + 1, 1, HALF_Z * 2 + 1, PALE_WOOD)
  put(0, CEILING, 0, HALF_X * 2 + 1, 0.5, HALF_Z * 2 + 1, 0x2a2727)
  for (const side of [-1, 1]) {
    put(side * (HALF_X + 0.25), 0, 0, 0.5, CEILING, HALF_Z * 2 + 1, CREAM)
    put(side * (HALF_X - 0.02), 0, 0, 0.06, 1.1, HALF_Z * 2, DARK, true)
    for (let z = -12; z <= 12; z += 4) put(side * (HALF_X - 0.03), 1.1, z, 0.1, CEILING - 1.1, 0.16, DARK, true)
    put(0, 0, side * (HALF_Z + 0.25), HALF_X * 2, CEILING, 0.5, side < 0 ? 0xbfe6ea : CREAM)
    put(0, 0, side * (HALF_Z - 0.02), HALF_X * 2, 1.1, 0.06, DARK, true)
    put(0, 3.9, side * (HALF_Z - 0.02), HALF_X * 2, 1.1, 0.06, DARK, true)
    for (let x = -14; x <= 14; x += 4) put(x, 1.1, side * (HALF_Z - 0.03), 0.16, 2.8, 0.1, DARK, true)
  }
}

/** The conveyor-belt bar in the middle, with a chef's lane inside that is open at both ends. */
function bar(): void {
  for (const side of [-1, 1]) {
    put(0, 0, side * 2.3, 10, 1, 0.8, DARK)
    put(0, 1, side * 2.3, 10.2, 0.1, 1, COUNTER)
    put(0, 1.1, side * 2.3, 9.8, 0.02, 0.4, 0x4a4a4a, true)
    for (let x = -4; x <= 4; x += 1) plates.push(vec(x, 1.12, side * 2.3))
    for (let x = -4; x <= 4; x += 2) stool(x, side * 3.5)
  }
  put(0, 0, 0, 3, 1.3, 1.2, STEEL)
  put(0, 1.3, 0, 3.1, 0.08, 1.3, 0xd4dbde)
  put(0, 3.7, 0, 10.6, 0.5, 6, DARK)
  put(0, 3.55, 0, 10.8, 0.25, 6.2, RED)
  for (const x of [-3.5, 0, 3.5]) for (const z of [-2.3, 2.3]) lanterns.push(vec(x, 3.1, z))
}

function stool(x: number, z: number): void {
  put(x, 0, z, 0.16, 0.4, 0.16, DARK)
  put(x, 0.4, z, 0.5, 0.05, 0.5, RED)
}

/** Table with a bench on either side, long side along Z. */
function tableSet(x: number, z: number): void {
  put(x, 0, z, 0.2, 0.8, 1.5, DARK)
  put(x, 0.8, z, 1.3, 0.1, 2.6, COUNTER)
  plates.push(vec(x - 0.3, 0.9, z - 0.7), vec(x + 0.3, 0.9, z + 0.7))
  for (const side of [-1, 1]) {
    put(x + side * 1.35, 0, z, 0.6, 0.36, 2.4, DARK)
    put(x + side * 1.35, 0.36, z, 0.7, 0.06, 2.6, COUNTER)
    for (const dz of [-0.65, 0.65]) put(x + side * 1.35, 0.42, z + dz, 0.45, 0.04, 0.45, RED, true)
  }
  lanterns.push(vec(x, 2.9, z))
}

/** Paper screen: solid cover. `along` is the direction it runs in. */
function shoji(x: number, z: number, length: number, along: 'x' | 'z', base = 0): void {
  const size = (l: number, t: number): [number, number] => (along === 'x' ? [l, t] : [t, l])
  const [w, d] = size(length, 0.12)
  put(x, base, z, w, 2.5, d, PAPER)
  const [bw, bd] = size(length + 0.1, 0.2)
  for (const y of [0, 0.8, 1.6, 2.4]) put(x, base + y, z, bw, 0.1, bd, WOOD, true)
  const count = Math.round(length / 0.8)
  for (let i = 0; i <= count; i++) {
    const at = -length / 2 + (length * i) / count
    const [pw, pd] = size(0.08, 0.2)
    put(x + (along === 'x' ? at : 0), base, z + (along === 'z' ? at : 0), pw, 2.5, pd, WOOD, true)
  }
}

/** Raised tatami room in the south-west, one step up. */
function tatami(): void {
  put(-11, 0, 10.5, 10, 0.4, 7, WOOD)
  for (let x = -15; x <= -7; x += 2) for (const z of [8.75, 12.25]) put(x, 0.4, z, 1.94, 0.02, 3.4, TATAMI, true)
  for (const x of [-13.5, -8.8]) {
    put(x, 0.4, 11, 1.8, 0.5, 1.2, WOOD)
    plates.push(vec(x, 0.9, 11))
    lanterns.push(vec(x, 3.2, 11))
  }
  shoji(-13.4, 7.3, 3.6, 'x', 0.4)
  shoji(-11.1, 11.6, 3, 'z', 0.4)
}

/** Back kitchen in the east: two doors and a serving hatch. */
function kitchen(): void {
  for (const side of [-1, 1]) {
    put(11.2, 0, side * 5, 2.4, CEILING, 0.3, CREAM)
    put(15.2, 0, side * 5, 1.6, CEILING, 0.3, CREAM)
    put(13.4, 2.6, side * 5, 2, CEILING - 2.6, 0.3, CREAM)
    put(13.4, 2.1, side * 5, 2, 0.5, 0.06, RED, true)
    put(10.1, 0, side * 3.6, 0.3, CEILING, 2.5, CREAM)
  }
  put(10.1, 0, 0, 0.3, 1, 4.7, DARK)
  put(10.1, 1, 0, 0.8, 0.1, 4.7, COUNTER)
  put(10.1, 2.6, 0, 0.3, CEILING - 2.6, 4.7, CREAM)
  put(13.2, 0, 0, 1.2, 1, 3, STEEL)
  put(13.2, 1, 0, 1.3, 0.08, 3.1, 0xd4dbde)
  plates.push(vec(13.2, 1.08, -0.9), vec(13.2, 1.08, 0), vec(13.2, 1.08, 0.9))
  put(15.4, 0, 2.6, 1.2, 2.3, 1.6, 0xc9d2d6)
  put(14.78, 0.9, 2.2, 0.06, 0.8, 0.08, DARK, true)
  put(15.4, 0, -1.6, 1.2, 1, 3, STEEL)
  put(15.4, 1, -1.6, 1.2, 0.06, 3, 0x2b2b2b, true)
  lanterns.push(vec(13.2, 3.3, 0))
}

/** Entrance on the west side: fish tank and host stand. */
function entrance(): void {
  put(-11.5, 0, 0, 1.2, 0.9, 4, DARK)
  put(-11.5, 0.9, 0, 1.1, 1.2, 3.9, 0x58b7c9)
  put(-11.5, 2.1, 0, 1.2, 0.12, 4, DARK)
  put(-14.8, 0, -3.4, 1.4, 1.15, 0.7, WOOD)
  put(-14.8, 0, 3.4, 0.9, 0.7, 0.9, DARK)
  put(-14.8, 0.7, 3.4, 0.7, 0.9, 0.7, 0x4f7f43)
}

shell()
bar()
kitchen()
entrance()
tatami()
for (const x of [-7.6, 7.6]) for (const z of [-5.6, 5.6]) {
  put(x, 0, z, 0.9, CEILING, 0.9, DARK)
  put(x, 1.6, z, 0.96, 0.12, 0.96, RED, true)
}
for (const x of [-12.3, -4.2, 4.2, 12.3]) tableSet(x, -10)
for (const x of [1.2, 8, 13.2]) tableSet(x, 10)
shoji(-8.3, -10.6, 3.6, 'z')
shoji(0, -9.4, 3.6, 'z')
shoji(8.3, -10.6, 3.6, 'z')
shoji(4.7, 9.6, 3.6, 'z')
shoji(-2.4, 9, 3, 'z')

const spawn = (x: number, z: number, y = 0): SpawnPoint => ({
  pos: vec(x, y + 0.01, z), yaw: Math.atan2(x, z),
})

export const RESTAURANT_BOXES: readonly MapBox[] = boxes
export const LANTERNS: readonly Vec3[] = lanterns
export const PLATES: readonly Vec3[] = plates

export const RESTAURANT: GameMap = {
  id: 'restaurant',
  collision: new SolidWorld(boxes.filter((b) => !b.decor)),
  spawns: [
    spawn(-15, -13), spawn(-6.4, -13), spawn(1.6, -13), spawn(6.6, -13), spawn(15, -13),
    spawn(-15, -6), spawn(14.2, -6.6), spawn(11.4, -3), spawn(11.4, 3), spawn(-14.6, 0.8),
    spawn(-15, 9, 0.4), spawn(-9.6, 13.2, 0.4), spawn(-4, 13), spawn(3.3, 13), spawn(10.6, 13), spawn(15.3, 7), spawn(-3.6, 5.6), spawn(4, -6),
  ],
  killY: -10,
}
