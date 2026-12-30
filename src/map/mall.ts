import { type Box, type Prism, SolidWorld } from '../sim/collision.ts'
import type { GameMap, SpawnPoint } from '../sim/map.ts'
import { type Vec3, vec } from '../sim/vec.ts'

/**
 * A two-storey mall atrium: a pop-up shop in the middle, stairs to the west, escalators to the
 * north, shops all round on both levels, and dragons under the skylight.
 */
export type MallSolid = (Box | Prism) & {
  color: number
  /** Drawn but not collided with. */
  decor?: boolean
  /** See-through, but still solid. */
  glass?: boolean
}
export interface Sign { text: string; pos: Vec3; yaw: number; width: number; height: number; ink: string; paper: string }

export const HALF_X = 20
export const HALF_Z = 16
/** Height of the upper floor. */
export const UPPER = 4.2
export const ROOF = 8.6
const SLAB = 0.4
/** Shop fronts. */
const FRONT_X = 17
const FRONT_Z = 13
/** Outline of the opening between the floors. */
const HOLE_X = 12
const HOLE_Z = 7.5
const CUT_X = 7.5
const CUT_Z = 4
const RAIL = 1.05
const STEPS = 20
const RISE = UPPER / STEPS
const RUN = 0.3

const WHITE = 0xf1ece4
const CREAM = 0xe6dccd
const GREY = 0xb9b6b1
const DARK = 0x2a2829
const BLUE = 0x6fb7e6
const CYAN = 0x8fe3f2
const PINK = 0xec8fbf
const GLASS = 0xbfe3ea
const WOOD = 0xb98a5a
const LEAF = 0x4f8a4a

const solids: MallSolid[] = []
const signs: Sign[] = []
const handrails: { from: Vec3; to: Vec3 }[] = []

type Extra = { decor?: boolean; glass?: boolean }
/** Box between two corners. */
function span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, extra: Extra = {}): void {
  solids.push({
    min: vec(Math.min(x0, x1), y0, Math.min(z0, z1)), max: vec(Math.max(x0, x1), y1, Math.max(z0, z1)), color, ...extra,
  })
}
function prism(points: [number, number][], y0: number, y1: number, color: number, extra: Extra = {}): void {
  solids.push({ points: points.map(([x, z]) => ({ x, z })), minY: y0, maxY: y1, color, ...extra })
}
/** Regular polygon, close enough to a cylinder. */
function round(x: number, z: number, r: number, y0: number, y1: number, color: number, extra: Extra = {}, sides = 10): void {
  prism(Array.from({ length: sides }, (_, i): [number, number] => {
    const a = (i / sides) * Math.PI * 2
    return [x + Math.cos(a) * r, z + Math.sin(a) * r]
  }), y0, y1, color, extra)
}
/** Places boxes in a frame that is moved and turned. */
function turned(cx: number, cz: number, yaw: number) {
  const at = (u: number, v: number): [number, number] =>
    [cx + u * Math.cos(yaw) + v * Math.sin(yaw), cz - u * Math.sin(yaw) + v * Math.cos(yaw)]
  return {
    at,
    box: (u0: number, u1: number, y0: number, y1: number, v0: number, v1: number, color: number, extra: Extra = {}) =>
      prism([at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)], y0, y1, color, extra),
  }
}
/** Glass panel between two points, with a handrail unless it is part of a slope. */
function railing(x0: number, z0: number, x1: number, z1: number, floor: number, level = true): void {
  const height = RAIL
  const l = Math.hypot(x1 - x0, z1 - z0)
  const f = turned((x0 + x1) / 2, (z0 + z1) / 2, -Math.atan2(z1 - z0, x1 - x0))
  f.box(-l / 2, l / 2, floor, floor + height - 0.06, -0.04, 0.04, GLASS, { glass: true })
  if (level) f.box(-l / 2, l / 2, floor + height - 0.06, floor + height, -0.05, 0.05, 0xd8d8d8)
}

// Openings in the balcony rail and floor
const STAIR = { x0: -9, x1: -6.8, z0: 0.9, z1: 3.3 }
const WELL = { x0: -1, x1: 5, z0: -11.7, z1: -9.1 }

function shell(): void {
  span(-HALF_X - 0.5, HALF_X + 0.5, -1, 0, -HALF_Z - 0.5, HALF_Z + 0.5, 0xd9d5ce)
  span(-HALF_X - 0.5, HALF_X + 0.5, ROOF, ROOF + 0.5, -HALF_Z - 0.5, HALF_Z + 0.5, WHITE)
  for (const s of [-1, 1]) {
    span(s * HALF_X, s * (HALF_X + 0.5), 0, ROOF, -HALF_Z, HALF_Z, CREAM)
    span(-HALF_X, HALF_X, 0, ROOF, s * HALF_Z, s * (HALF_Z + 0.5), CREAM)
    for (const t of [-1, 1]) span(s * FRONT_X, s * HALF_X, 0, ROOF, t * FRONT_Z, t * HALF_Z, WHITE)
  }
}

/** Four sides and four cut corners around the opening. Also used for the ceiling. */
function ring(y0: number, y1: number, color: number, grow: number, extra: Extra = {}): void {
  const [hx, hz, cx, cz] = [HOLE_X + grow, HOLE_Z + grow, CUT_X + grow * 0.5, CUT_Z + grow * 0.5]
  for (const s of [-1, 1]) {
    span(s * hx, s * HALF_X, y0, y1, -HALF_Z, HALF_Z, color, extra)
    for (const t of [-1, 1]) prism([[s * hx, t * cz], [s * hx, t * hz], [s * cx, t * hz]], y0, y1, color, extra)
  }
  span(-hx, hx, y0, y1, hz, HALF_Z, color, extra)
  if (extra.decor) { span(-hx, hx, y0, y1, -HALF_Z, -hz, color, extra); return }
  // The north side has a hole for the escalators.
  span(-hx, hx, y0, y1, WELL.z1, -hz, color)
  span(-hx, WELL.x0, y0, y1, WELL.z0, WELL.z1, color)
  span(WELL.x1, hx, y0, y1, WELL.z0, WELL.z1, color)
  span(-hx, hx, y0, y1, -HALF_Z, WELL.z0, color)
}

function balcony(): void {
  ring(UPPER - SLAB, UPPER, WHITE, 0)
  ring(ROOF - 0.35, ROOF - 0.02, WHITE, 1, { decor: true })
  const i = 0.08
  for (const s of [-1, 1]) {
    railing(-CUT_X, s * (HOLE_Z + i), CUT_X, s * (HOLE_Z + i), UPPER)
    for (const t of [-1, 1]) railing(s * CUT_X, t * (HOLE_Z + i), s * (HOLE_X + i), t * CUT_Z, UPPER)
  }
  railing(HOLE_X + i, -CUT_Z, HOLE_X + i, CUT_Z, UPPER)
  railing(-HOLE_X - i, -CUT_Z, -HOLE_X - i, STAIR.z0, UPPER)
  railing(-HOLE_X - i, STAIR.z1, -HOLE_X - i, CUT_Z, UPPER)
  railing(WELL.x0, WELL.z0 - i, WELL.x1, WELL.z0 - i, UPPER)
  railing(WELL.x0, WELL.z1 + i, WELL.x1, WELL.z1 + i, UPPER)
  railing(WELL.x0 - i, WELL.z0, WELL.x0 - i, WELL.z1, UPPER)
  // Fat white columns, flaring where they meet each floor
  for (const s of [-1, 1]) for (const t of [-1, 1]) for (const [x, z] of [[12.9, 4.6], [8, 8.4]] as const) {
    round(s * x, t * z, 0.5, 0, ROOF, WHITE)
    for (const top of [UPPER - SLAB, ROOF - 0.35]) {
      round(s * x, t * z, 0.62, top - 0.7, top, WHITE, { decor: true })
      round(s * x, t * z, 0.8, top - 0.3, top, WHITE, { decor: true })
    }
  }
}

/** Up along +Z, a landing, then west on to the balcony. */
function stairs(): void {
  const half = STEPS / 2
  const start = STAIR.z0 - half * RUN
  for (let i = 0; i < half; i++) {
    span(STAIR.x0, STAIR.x1, 0, (i + 1) * RISE, start + i * RUN, start + (i + 1) * RUN, i % 2 ? WHITE : GREY)
    span(STAIR.x0 - i * RUN, STAIR.x0 - (i + 1) * RUN, 0, (half + i + 1) * RISE, STAIR.z0, STAIR.z1, i % 2 ? WHITE : GREY)
  }
  const landing = half * RISE
  span(STAIR.x0, STAIR.x1, 0, landing, STAIR.z0, STAIR.z1, WHITE)
  railing(STAIR.x1 - 0.06, STAIR.z0, STAIR.x1 - 0.06, STAIR.z1, landing)
  railing(STAIR.x0, STAIR.z1 - 0.06, STAIR.x1, STAIR.z1 - 0.06, landing)
  for (let i = 0; i < half; i += 2) {
    const z = start + i * RUN
    const x = STAIR.x0 - i * RUN
    for (const side of [STAIR.x0 + 0.06, STAIR.x1 - 0.06]) railing(side, z, side, z + RUN * 2, (i + 1) * RISE, false)
    for (const side of [STAIR.z0 + 0.06, STAIR.z1 - 0.06]) railing(x, side, x - RUN * 2, side, (half + i + 1) * RISE, false)
  }
  for (const x of [STAIR.x0 + 0.06, STAIR.x1 - 0.06]) {
    handrails.push({ from: vec(x, RAIL, start), to: vec(x, landing + RAIL, STAIR.z0) })
  }
  for (const z of [STAIR.z0 + 0.06, STAIR.z1 - 0.06]) {
    handrails.push({ from: vec(STAIR.x0, landing + RAIL, z), to: vec(STAIR.x0 - half * RUN, UPPER + RAIL, z) })
  }
}

function escalators(): void {
  const middle = (WELL.z0 + WELL.z1) / 2
  for (let i = 0; i < STEPS; i++) {
    const x = WELL.x0 + i * RUN
    span(x, x + RUN, 0, (i + 1) * RISE, WELL.z0, WELL.z1, i % 2 ? 0x4a4b4f : 0x5b5c61)
    span(x + RUN - 0.03, x + RUN, (i + 1) * RISE - 0.03, (i + 1) * RISE + 0.004, WELL.z0, WELL.z1, 0xe9c43c, { decor: true })
  }
  for (let i = 0; i < STEPS; i += 2) {
    const x = WELL.x0 + i * RUN
    for (const z of [WELL.z0 + 0.06, middle, WELL.z1 - 0.06]) {
      span(x, x + RUN * 2, i * RISE, (i + 1) * RISE + 0.95, z - 0.05, z + 0.05, GLASS, { glass: true })
    }
  }
  for (const z of [WELL.z0 + 0.06, middle, WELL.z1 - 0.06]) {
    handrails.push({ from: vec(WELL.x0, 0.95, z), to: vec(WELL.x1, UPPER + 0.95, z) })
  }
}

interface Shop { name: string; main: number; dark: number; ink: string }
const SHOPS: Shop[] = [
  { name: 'MOCHI MART', main: 0xf4b8d0, dark: 0xd8486f, ink: '#ffffff' },
  { name: 'BOBA LAB', main: 0xd9b48c, dark: 0x3c2a22, ink: '#ffd9a0' },
  { name: 'TOY CAPSULE', main: 0x8fd0f0, dark: 0xd23b3b, ink: '#ffffff' },
  { name: 'LUCKY GOLD', main: 0xe9c26a, dark: 0x6d1a1f, ink: '#ffd97a' },
  { name: 'NEON KARAOKE', main: 0x7a4fd0, dark: 0x17121f, ink: '#6ff2ff' },
  { name: 'NOODLE KING', main: 0xe8743b, dark: 0x1e1b1b, ink: '#ffffff' },
  { name: 'STAR CINEMA', main: 0xb4232f, dark: 0x111016, ink: '#ffe066' },
  { name: 'PAPER CRANE', main: 0x9fd3b0, dark: 0x2f5a48, ink: '#ffffff' },
  { name: 'HOT POT HALL', main: 0xd83a2e, dark: 0x2a1212, ink: '#ffb38a' },
]
let nextShop = 0

/** A row of open-fronted shops. They join up at the back, so none of them is a dead end. */
function shopRow(side: 'n' | 's' | 'e' | 'w', count: number, floor: number): void {
  const alongX = side === 'n' || side === 's'
  const s = side === 's' || side === 'e' ? 1 : -1
  const [half, front, back] = alongX ? [FRONT_X, FRONT_Z, HALF_Z] : [FRONT_Z, FRONT_X, HALF_X]
  const top = floor === 0 ? UPPER - SLAB : ROOF
  const put = (u0: number, u1: number, y0: number, y1: number, d0: number, d1: number, color: number, extra: Extra = {}) => {
    const [a, b] = [s * (front + d0), s * (front + d1)]
    if (alongX) span(u0, u1, floor + y0, y1 + floor, a, b, color, extra)
    else span(a, b, floor + y0, y1 + floor, u0, u1, color, extra)
  }
  const width = (half * 2) / count
  const depth = back - front
  for (let i = 0; i < count; i++) {
    const shop = SHOPS[nextShop++ % SHOPS.length]!
    const u0 = -half + i * width
    const u1 = u0 + width
    const mid = (u0 + u1) / 2
    put(u0, u1, 2.7, top - floor, 0, 0.3, shop.dark)
    for (const [a, b] of [[u0 + 0.2, mid - 1.3], [mid + 1.3, u1 - 0.2]] as const) {
      put(a, b, 0, 0.35, 0, 0.2, shop.dark)
      put(a, b, 0.35, 2.7, 0.05, 0.13, GLASS, { glass: true })
      // Something in the window
      put((a + b) / 2 - 0.4, (a + b) / 2 + 0.4, 0, 1, 0.35, 0.85, shop.main)
    }
    put(u0 - (i ? 0.2 : 0), u0 + 0.2, 0, top - floor, 0, i ? 1.6 : depth, CREAM)
    if (i === count - 1) put(u1 - 0.2, u1, 0, top - floor, 0, depth, CREAM)
    put(u0, u1, 0, top - floor, depth - 0.06, depth, shop.main, { decor: true })
    put(u0 + 0.2, u1 - 0.2, 0, 0.012, 0.2, depth, shop.main, { decor: true })
    // Shelves in the middle of the back wall, stacked with stock
    put(mid - 1.5, mid + 1.5, 0, 1.9, depth - 0.6, depth, shop.dark)
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
      const at = mid - 1.3 + c * 0.4
      const color = [PINK, CYAN, 0xf6d860, WHITE, shop.main][(r * 3 + c * 2 + i) % 5]!
      put(at, at + 0.24, 0.3 + r * 0.55, 0.6 + r * 0.55, depth - 0.72, depth - 0.58, color, { decor: true })
    }
    const face = s * (front - 0.02)
    signs.push({
      text: shop.name, ink: shop.ink, paper: `#${shop.dark.toString(16).padStart(6, '0')}`,
      pos: alongX ? vec(mid, floor + 3.2, face) : vec(face, floor + 3.2, mid),
      yaw: { n: 0, s: Math.PI, w: Math.PI / 2, e: -Math.PI / 2 }[side], width: 4.4, height: 0.75,
    })
  }
}

/** The pop-up shop: open-topped, with a door on the east side and another at the back. */
function popUp(): void {
  const f = turned(1, 0.4, 0.3)
  const [w, d, h] = [4, 2.8, 2.1]
  const wall = (u0: number, u1: number, v0: number, v1: number, color: number) => {
    f.box(u0, u1, 0, h - 0.45, v0, v1, color)
    f.box(u0, u1, h - 0.45, h - 0.12, v0, v1, PINK)
    f.box(u0 - 0.06, u1 + 0.06, h - 0.12, h, v0 - 0.06, v1 + 0.06, CYAN)
  }
  wall(-w, w, d - 0.25, d, BLUE)
  wall(-w, -w + 0.25, -d, d - 0.25, BLUE)
  wall(-w, -1.1, -d, -d + 0.25, BLUE)
  wall(1.1, w, -d, -d + 0.25, BLUE)
  wall(w - 0.25, w, -d, -1, PINK)
  wall(w - 0.25, w, 1, d, PINK)
  f.box(w - 0.35, w + 0.1, 2.35, 2.8, -1.35, 1.35, CYAN)
  for (const v of [-1.35, 1]) f.box(w - 0.35, w + 0.1, 0, 2.35, v, v + 0.35, PINK)
  // A cake of gifts in the middle, and low shelves
  const [x, z] = f.at(-0.3, 0)
  round(x, z, 0.75, 0, 0.8, PINK)
  round(x, z, 0.5, 0.8, 1.2, WHITE)
  round(x, z, 0.28, 1.2, 1.55, CYAN)
  f.box(-w + 0.25, -w + 0.75, 0, 1, -1.8, 1.8, WHITE)
  f.box(-2.6, 2.4, 0, 1, d - 0.7, d - 0.25, WHITE)
  for (let i = 0; i < 11; i++) {
    f.box(-2.5 + i * 0.45, -2.25 + i * 0.45, 1, 1.28, d - 0.6, d - 0.35, [PINK, 0xf6d860, CYAN][i % 3]!, { decor: true })
  }
  // Rainbows and stars on the outside
  for (let i = 0; i < 4; i++) {
    const c = [0xf26d6d, 0xf6d860, 0x86d98a, WHITE][i]!
    f.box(-2.6 - i * 0.12, 2.6 + i * 0.12, 0.5 + i * 0.14, 0.64 + i * 0.14, d, d + 0.02, c, { decor: true })
  }
  const [px, pz] = f.at(w + 1.1, 0)
  round(px, pz, 2.2, 0, 0.02, CYAN, { decor: true }, 28)
  round(px, pz, 1.7, 0.02, 0.03, WHITE, { decor: true }, 28)
  round(px, pz, 1.4, 0.03, 0.04, CYAN, { decor: true }, 28)
  const [sx, sz] = f.at(0, d + 0.04)
  signs.push({ text: 'NIGIRI & FRIENDS', pos: vec(sx, 1.28, sz), yaw: 0.3, width: 3.4, height: 0.5, ink: '#ffffff', paper: '#ec8fbf' })
  const [dx, dz] = f.at(w + 0.13, 0)
  signs.push({ text: 'POP-UP', pos: vec(dx, 2.57, dz), yaw: 0.3 + Math.PI / 2, width: 1.9, height: 0.36, ink: '#d8486f', paper: '#8fe3f2' })
}

/** Dark chocolate stand with an arched roof, on the east side. */
function chocolateStand(): void {
  const f = turned(9.2, 1.4, -0.35)
  f.box(-1.8, 1.8, 0, 1, 0.8, 1.3, DARK)
  f.box(-1.8, 1.8, 1, 1.06, 0.7, 1.35, WOOD)
  f.box(-1.8, -1.3, 0, 1, -1.3, 0.8, DARK)
  f.box(0.2, 1.8, 0, 1.3, -1.3, -0.8, DARK)
  for (const u of [-1.75, 1.6]) for (const v of [-1.25, 1.1]) f.box(u, u + 0.15, 0, 2.5, v, v + 0.15, DARK)
  f.box(-1.95, 1.95, 2.5, 2.62, -1.4, 1.4, DARK)
  f.box(-1.4, 1.4, 2.62, 2.74, -1.4, 1.4, DARK)
  const [x, z] = f.at(0, 1.42)
  signs.push({ text: 'KOKO CHOCOLATE', pos: vec(x, 2.36, z), yaw: -0.35, width: 2.6, height: 0.34, ink: '#ffffff', paper: '#1b1919' })
}

/** Small stage with a black backdrop on a truss, in the south-west. */
function stage(): void {
  const f = turned(-3.6, 6.7, 0.25)
  f.box(-2.6, 2.6, 0, 0.35, -2, -0.2, 0x3a383a)
  f.box(-2.5, 2.5, 0.35, 3.1, -0.2, 0, 0x141314)
  for (const u of [-2.75, 2.5]) f.box(u, u + 0.25, 0, 3.3, -0.25, 0.05, 0x55565a)
  f.box(-2.75, 2.75, 3.1, 3.35, -0.25, 0.05, 0x55565a)
  for (const u of [-2.4, 2]) f.box(u, u + 0.45, 0.35, 1.45, -1, -0.5, 0x1d1c1d)
}

function planter(x: number, z: number, floor: number): void {
  span(x - 0.9, x + 0.9, floor, floor + 0.6, z - 0.45, z + 0.45, WHITE)
  for (const dx of [-0.5, 0, 0.5]) round(x + dx, z, 0.32, floor + 0.6, floor + 1.25 + (dx === 0 ? 0.25 : 0), LEAF, {}, 7)
}
function bench(x: number, z: number, floor: number, alongX: boolean): void {
  const [a, b] = alongX ? [1, 0.3] : [0.3, 1]
  span(x - a, x + a, floor, floor + 0.42, z - b, z + b, WOOD)
}
function table(x: number, z: number): void {
  round(x, z, 0.12, UPPER, UPPER + 0.75, DARK)
  round(x, z, 0.6, UPPER + 0.75, UPPER + 0.83, WOOD)
  for (const a of [0.6, 2.7, 4.8]) round(x + Math.cos(a), z + Math.sin(a), 0.22, UPPER, UPPER + 0.44, 0xd8486f, {}, 8)
}

function furniture(): void {
  // Plinth under the big pink cat, and the blossom tree's pot
  span(-10.7, -8.1, 0, 0.3, -6.1, -4, DARK)
  round(-4.2, -7.6, 0.8, 0, 0.6, DARK)
  round(-4.2, -7.6, 0.16, 0.6, 2.4, 0x5a4236)
  planter(4, 10.4, 0)
  planter(-13.8, 9, 0)
  planter(14.4, -8.6, 0)
  bench(10.5, 10.3, 0, true)
  bench(-14.6, -1.5, 0, false)
  bench(14.8, 5.6, 0, false)
  bench(-8, 11, 0, true)
  // Capsule-toy machines
  for (let i = 0; i < 3; i++) {
    span(-15.2 + i * 0.75, -14.55 + i * 0.75, 0, 1.4, -9.6, -9, [0xd23b3b, 0xf6d860, 0x3f8fd9][i]!)
    span(-15.12 + i * 0.75, -14.63 + i * 0.75, 0.8, 1.3, -8.99, -8.97, WHITE, { decor: true })
  }
  // Upstairs: food court to the east, seating and arcade machines elsewhere
  table(14.6, -2.6)
  table(15, 1)
  table(14.4, 6.6)
  planter(0, 10.6, UPPER)
  planter(-14.8, -6.6, UPPER)
  bench(-6.4, 9.6, UPPER, true)
  bench(6.6, 9.6, UPPER, true)
  bench(-15, 0.4, UPPER, false)
  for (let i = 0; i < 4; i++) {
    span(-13.6 + i * 1.05, -12.75 + i * 1.05, UPPER, UPPER + 1.9, 10.3, 11, [0x7a4fd0, 0xd8486f, 0x2fb3a8, 0xe8743b][i]!)
    span(-13.5 + i * 1.05, -12.85 + i * 1.05, UPPER + 0.95, UPPER + 1.6, 10.28, 10.3, 0xc9f6ff, { decor: true })
  }
  span(9.4, 11.6, UPPER, UPPER + 1.05, -10.8, -10, DARK)
}

shell()
balcony()
stairs()
escalators()
shopRow('n', 5, 0)
shopRow('w', 4, 0)
shopRow('e', 4, 0)
shopRow('s', 5, 0)
shopRow('s', 5, UPPER)
shopRow('n', 5, UPPER)
shopRow('e', 4, UPPER)
shopRow('w', 4, UPPER)
popUp()
chocolateStand()
stage()
furniture()
// The cat itself: simple collision, drawn as a proper model
export const CAT: Vec3 = vec(-9.4, 0.3, -5)
const catBody: Box = { min: vec(CAT.x - 0.8, 0.3, CAT.z - 0.6), max: vec(CAT.x + 0.8, 2.6, CAT.z + 0.6) }
export const BLOSSOM: Vec3 = vec(-4.2, 2.6, -7.6)

export const MALL_SOLIDS: readonly MallSolid[] = solids
/** Sloping rails beside the stairs and escalators. The glass below them does the colliding. */
export const HANDRAILS: readonly { from: Vec3; to: Vec3 }[] = handrails
export const MALL_SIGNS: readonly Sign[] = signs

const spawn = (x: number, z: number, upper = false): SpawnPoint => ({
  pos: vec(x, (upper ? UPPER : 0) + 0.02, z), yaw: Math.atan2(x, z),
})

export const MALL: GameMap = {
  id: 'mall',
  collision: new SolidWorld([...solids.filter((s) => !s.decor), catBody]),
  spawns: [
    spawn(-15.5, -11.5), spawn(15.5, -11.2), spawn(-15.8, 11.5), spawn(15.5, 11.5), spawn(0, 11.8),
    spawn(-5.5, -4.5), spawn(8, -4.5), spawn(8.5, 6), spawn(-15.4, 4.6), spawn(15.5, 0.5), spawn(-8, -11.5),
    spawn(-15.5, -11.5, true), spawn(15.5, -11.5, true), spawn(-15.8, 11.8, true), spawn(15.5, 11.5, true),
    spawn(0, 12, true), spawn(-15.5, 4.8, true), spawn(15.8, -5.4, true), spawn(7.5, -12.2, true), spawn(-6, -9.6, true),
  ],
  killY: -10,
  // Two on each floor, at opposite corners.
  healthPacks: [vec(11, 0, -7.6), vec(-11.5, 0, 7), vec(10.5, UPPER, 9.6), vec(-10.5, UPPER, -9.8)],
}
