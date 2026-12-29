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

/** Simple collision made of axis-aligned boxes. */
export class BoxWorld implements CollisionWorld {
  readonly boxes: readonly Box[]
  constructor(boxes: readonly Box[]) { this.boxes = boxes }

  sweep(center: Vec3, half: Vec3, delta: Vec3): Hit | null {
    let best: Hit | null = null
    for (const box of this.boxes) {
      const hit = segmentVsBox(center, delta, box, half)
      if (hit && (!best || hit.t < best.t)) best = hit
    }
    return best
  }

  raycast(origin: Vec3, delta: Vec3): Hit | null {
    return this.sweep(origin, ZERO, delta)
  }
}
