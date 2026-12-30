export interface Vec3 { x: number; y: number; z: number }

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z })
export const add = (a: Vec3, b: Vec3): Vec3 => vec(a.x + b.x, a.y + b.y, a.z + b.z)
export const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z)
export const scale = (a: Vec3, s: number): Vec3 => vec(a.x * s, a.y * s, a.z * s)
export const addScaled = (a: Vec3, b: Vec3, s: number): Vec3 => vec(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s)
export const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z
export const length = (a: Vec3): number => Math.hypot(a.x, a.y, a.z)
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
export const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => addScaled(a, sub(b, a), t)
export const fround = (a: Vec3): Vec3 => vec(Math.fround(a.x), Math.fround(a.y), Math.fround(a.z))
export const normalize = (a: Vec3): Vec3 => {
  const l = length(a)
  return l > 0 ? scale(a, 1 / l) : vec()
}

/** three.js convention: yaw 0 looks down -Z, positive yaw turns left, positive pitch looks up. */
export const lookDir = (yaw: number, pitch: number): Vec3 =>
  vec(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch))

/** The shortest turn from one angle to another, in radians. */
export const angleBetween = (from: number, to: number): number => {
  const d = (to - from) % (Math.PI * 2)
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d
}

/** A rotation. Applying it to a vector turns from a body's own frame to the world's. */
export interface Quat { x: number; y: number; z: number; w: number }

export const yawQuat = (yaw: number): Quat => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) })
export const froundQuat = (q: Quat): Quat =>
  ({ x: Math.fround(q.x), y: Math.fround(q.y), z: Math.fround(q.z), w: Math.fround(q.w) })
export const normalizeQuat = (q: Quat): Quat => {
  const l = Math.hypot(q.x, q.y, q.z, q.w)
  return { x: q.x / l, y: q.y / l, z: q.z / l, w: q.w / l }
}
export const rotate = (q: Quat, v: Vec3): Vec3 => {
  const tx = 2 * (q.y * v.z - q.z * v.y)
  const ty = 2 * (q.z * v.x - q.x * v.z)
  const tz = 2 * (q.x * v.y - q.y * v.x)
  return vec(
    v.x + q.w * tx + q.y * tz - q.z * ty, v.y + q.w * ty + q.z * tx - q.x * tz, v.z + q.w * tz + q.x * ty - q.y * tx,
  )
}
export const unrotate = (q: Quat, v: Vec3): Vec3 => rotate({ x: -q.x, y: -q.y, z: -q.z, w: q.w }, v)
/** Blend two nearby rotations. */
export const mixQuat = (a: Quat, b: Quat, t: number): Quat => {
  const s = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -t : t
  const k = 1 - t
  return normalizeQuat({ x: a.x * k + b.x * s, y: a.y * k + b.y * s, z: a.z * k + b.z * s, w: a.w * k + b.w * s })
}
