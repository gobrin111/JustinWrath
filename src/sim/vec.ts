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
