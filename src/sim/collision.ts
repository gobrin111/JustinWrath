import { type Vec3, vec } from './vec.ts'

export interface Hit {
  /** Fraction of the requested motion travelled before contact, 0..1. */
  t: number
  normal: Vec3
}

/**
 * All the simulation needs to know about level geometry. Any map format works
 * (e.g. a triangle mesh) if it can answer these queries identically on every peer.
 */
export interface CollisionWorld {
  /** Sweep an axis-aligned box (centre + half extents) along delta. */
  sweep(center: Vec3, half: Vec3, delta: Vec3): Hit | null
  /** Cast a ray along delta. */
  raycast(origin: Vec3, delta: Vec3): Hit | null
}

export interface Box { min: Vec3; max: Vec3 }

const AXES = ['x', 'y', 'z'] as const
const ZERO = vec()

/** Segment vs box grown by `half`. Segments that start inside do not hit, so nothing can get stuck. */
export function segmentVsBox(o: Vec3, d: Vec3, box: Box, half: Vec3 = ZERO): Hit | null {
  let enter = -Infinity
  let exit = Infinity
  let axis: 'x' | 'y' | 'z' = 'x'
  for (const a of AXES) {
    const lo = box.min[a] - half[a]
    const hi = box.max[a] + half[a]
    if (Math.abs(d[a]) < 1e-12) {
      if (o[a] <= lo || o[a] >= hi) return null
      continue
    }
    const t1 = (lo - o[a]) / d[a]
    const t2 = (hi - o[a]) / d[a]
    const near = Math.min(t1, t2)
    if (near > enter) { enter = near; axis = a }
    exit = Math.min(exit, Math.max(t1, t2))
  }
  if (enter < 0 || enter > 1 || enter >= exit) return null
  const normal = vec()
  normal[axis] = d[axis] > 0 ? -1 : 1
  return { t: enter, normal }
}

/** An upright solid with a convex outline seen from above, for walls and floors at an angle. */
export interface Prism { points: readonly { x: number; z: number }[]; minY: number; maxY: number }

export type Solid = Box | Prism

/** The half-space n·p <= d. */
interface Plane { n: Vec3; d: number }

/** The outward faces of a prism, plus its bounding box so that growing it by a box stays exact. */
function planesOf({ points, minY, maxY }: Prism): Plane[] {
  const xs = points.map((p) => p.x)
  const zs = points.map((p) => p.z)
  const planes: Plane[] = [
    { n: vec(0, 1, 0), d: maxY }, { n: vec(0, -1, 0), d: -minY },
    { n: vec(1, 0, 0), d: Math.max(...xs) }, { n: vec(-1, 0, 0), d: -Math.min(...xs) },
    { n: vec(0, 0, 1), d: Math.max(...zs) }, { n: vec(0, 0, -1), d: -Math.min(...zs) },
  ]
  const cx = xs.reduce((a, b) => a + b) / xs.length
  const cz = zs.reduce((a, b) => a + b) / zs.length
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length]!
    const l = Math.hypot(q.x - p.x, q.z - p.z)
    let n = vec((q.z - p.z) / l, 0, -(q.x - p.x) / l)
    if (n.x * (cx - p.x) + n.z * (cz - p.z) > 0) n = vec(-n.x, 0, -n.z)
    planes.push({ n, d: n.x * p.x + n.z * p.z })
  })
  return planes
}

const grown = ({ n, d }: Plane, half: Vec3): number =>
  d + Math.abs(n.x) * half.x + Math.abs(n.y) * half.y + Math.abs(n.z) * half.z

function segmentVsPlanes(o: Vec3, d: Vec3, planes: readonly Plane[], half: Vec3): Hit | null {
  let enter = -Infinity
  let exit = Infinity
  let normal = ZERO
  for (const p of planes) {
    const outside = p.n.x * o.x + p.n.y * o.y + p.n.z * o.z - grown(p, half)
    const speed = p.n.x * d.x + p.n.y * d.y + p.n.z * d.z
    if (Math.abs(speed) < 1e-12) {
      if (outside >= 0) return null
      continue
    }
    const t = -outside / speed
    if (speed > 0) exit = Math.min(exit, t)
    else if (t > enter) { enter = t; normal = p.n }
    if (enter >= exit || enter > 1) return null
  }
  return enter < 0 ? null : { t: enter, normal: { ...normal } }
}

/** Collision made of axis-aligned boxes and upright prisms. */
export class SolidWorld implements CollisionWorld {
  readonly #boxes: Box[] = []
  readonly #prisms: Plane[][] = []
  constructor(solids: readonly Solid[]) {
    for (const s of solids) {
      if ('points' in s) this.#prisms.push(planesOf(s))
      else this.#boxes.push(s)
    }
  }

  sweep(center: Vec3, half: Vec3, delta: Vec3): Hit | null {
    let best: Hit | null = null
    for (const box of this.#boxes) {
      const hit = segmentVsBox(center, delta, box, half)
      if (hit && (!best || hit.t < best.t)) best = hit
    }
    for (const planes of this.#prisms) {
      const hit = segmentVsPlanes(center, delta, planes, half)
      if (hit && (!best || hit.t < best.t)) best = hit
    }
    return best
  }

  raycast(origin: Vec3, delta: Vec3): Hit | null {
    return this.sweep(origin, ZERO, delta)
  }

  /** Whether a box placed here would be inside anything. */
  overlaps(center: Vec3, half: Vec3): boolean {
    return this.#boxes.some((b) => AXES.every((a) => center[a] + half[a] > b.min[a] && center[a] - half[a] < b.max[a])) ||
      this.#prisms.some((planes) => planes.every((p) =>
        p.n.x * center.x + p.n.y * center.y + p.n.z * center.z < grown(p, half)))
  }
}
