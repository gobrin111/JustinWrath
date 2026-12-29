import { segmentVsBox, type Box } from './collision.ts'
import { type Vec3, vec } from './vec.ts'

/**
 * The shape of a chef, in metres from the feet, facing -Z. The 3D model is posed from the same
 * numbers, so what you can hit is what you can see.
 */
export const HIP = 0.5
export const NECK = 0.62
export const ARMS = 0.46
export const ARM_X = 0.33
export const ARM_TURN = 0.35
/** How much of the player's pitch the head follows; the arms follow all of it. */
export const HEAD_TILT = 0.7

/** Vertical squash of each part when crouching. */
export const squash = (crouched: boolean): { legs: number; torso: number } =>
  crouched ? { legs: 0.45, torso: 0.62 } : { legs: 1, torso: 1 }

const box = (x: number, y0: number, y1: number, z0: number, z1: number): Box =>
  ({ min: vec(-x, y0, z0), max: vec(x, y1, z1) })

const HEAD = box(0.258, 0.04, 0.6, -0.24, 0.25)
const TORSO = box(0.275, 0, 0.61, -0.212, 0.205)
const LEG_X = 0.13
const LEG = box(0.1, 0, 0.5, -0.14, 0.115)
const ARM = box(0.068, -0.068, 0.068, -0.39, 0.03)

export interface Pose { pos: Vec3; yaw: number; pitch: number; crouched: boolean }
export interface BodyHit { t: number; head: boolean }

/** Undo a rotation about Y, then one about X. */
function unturn(v: Vec3, yaw: number, pitch: number): Vec3 {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
  const x = v.x * cy - v.z * sy
  const z = v.x * sy + v.z * cy
  return vec(x, v.y * cp + z * sp, z * cp - v.y * sp)
}

/** Where a ball of the given radius, moving along delta, first touches a chef. */
export function sweepBody(origin: Vec3, delta: Vec3, radius: number, pose: Pose): BodyHit | null {
  const grow = vec(radius, radius, radius)
  let best: BodyHit | null = null
  const test = (part: Box, o: Vec3, d: Vec3, head = false): void => {
    const inside = o.x > part.min.x - radius && o.x < part.max.x + radius && o.y > part.min.y - radius &&
      o.y < part.max.y + radius && o.z > part.min.z - radius && o.z < part.max.z + radius
    const t = inside ? 0 : segmentVsBox(o, d, part, grow)?.t
    if (t !== undefined && (!best || t < best.t)) best = { t, head }
  }
  const { legs, torso } = squash(pose.crouched)
  const hip = HIP * legs
  const o = unturn(vec(origin.x - pose.pos.x, origin.y - pose.pos.y, origin.z - pose.pos.z), pose.yaw, 0)
  const d = unturn(delta, pose.yaw, 0)

  const tilt = pose.pitch * HEAD_TILT
  test(HEAD, unturn(vec(o.x, o.y - hip - NECK * torso, o.z), 0, tilt), unturn(d, 0, tilt), true)
  test({ min: vec(TORSO.min.x, hip, TORSO.min.z), max: vec(TORSO.max.x, hip + TORSO.max.y * torso, TORSO.max.z) }, o, d)
  const armO = unturn(vec(o.x, o.y - hip - ARMS * torso, o.z), 0, pose.pitch)
  const armD = unturn(d, 0, pose.pitch)
  for (const side of [-1, 1]) {
    test({ min: LEG.min, max: vec(LEG.max.x, hip, LEG.max.z) }, vec(o.x - side * LEG_X, o.y, o.z), d)
    test(ARM, unturn(vec(armO.x - side * ARM_X, armO.y, armO.z), side * ARM_TURN, 0), unturn(armD, side * ARM_TURN, 0))
  }
  return best
}
