import * as THREE from 'three'

/** Seconds that a slash is drawn for: just under the time between two of them. */
export const SLASH_TIME = 0.42

/** Share of the slash done, then position, then rotation. */
type Frame = readonly [t: number, x: number, y: number, z: number, rx: number, ry: number, rz: number]

/** At rest: low on the right, tip up and leaning in, with the flat of the blade in view. */
const REST = [0.27, -0.25, -0.54, 0.95, 0.4, -0.95] as const

/** Forehand, right to left. It leaves at the lower left and the hand comes back up from below. */
const FOREHAND: readonly Frame[] = [
  [0, ...REST],
  [0.09, 0.34, -0.1, -0.52, 0.6, -0.45, -1.35],
  [0.2, 0.1, -0.1, -0.64, 0.3, 0.4, -1.5],
  [0.32, -0.18, -0.17, -0.6, 0.05, 1.2, -1.55],
  [0.46, -0.6, -0.5, -0.4, -0.3, 1.7, -1.6],
  // Out of sight, so nobody sees it cross over
  [0.47, 0.42, -0.62, -0.46, 0.4, 0.1, -1.1],
  [1, ...REST],
]
/** Backhand, left to right, rolling the edge over to lead the other way. */
const BACKHAND: readonly Frame[] = [
  [0, ...REST],
  [0.1, -0.2, -0.1, -0.52, 0.45, 1.25, 1.2],
  [0.22, 0.02, -0.1, -0.64, 0.25, 0.55, 1.5],
  [0.34, 0.3, -0.16, -0.6, 0.05, -0.35, 1.55],
  [0.5, 0.52, -0.3, -0.48, 0.1, -0.8, 1.1],
  [1, ...REST],
]

/** Poses the knife in your hand. `t` runs 0-1 through a slash, and `drawn` 0-1 as it is taken out. */
export function poseKnife(root: THREE.Object3D, t: number, backhand: boolean, drawn: number): void {
  const frames = backhand ? BACKHAND : FOREHAND
  const next = Math.max(1, frames.findIndex((f) => f[0] >= t))
  const [a, b] = [frames[next - 1]!, frames[next]!]
  let k = Math.min(1, (t - a[0]) / (b[0] - a[0]))
  // The cut itself is a steady whip; only the recovery eases to a stop.
  if (next === frames.length - 1) k = 1 - (1 - k) ** 3
  const at = (i: number) => a[i]! + (b[i]! - a[i]!) * k
  root.position.set(at(1), at(2), at(3))
  // Flipped once round as it comes up into the hand.
  root.rotation.set(at(4) - (1 - drawn) * Math.PI * 2, at(5), at(6))
}

/** Turns a second while deflecting. */
const SPIN = 5.5
const FLAT = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, Math.PI / 2))
const LEAN = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.35, 0.25, 0))
const TURN = new THREE.Quaternion()
const FORWARD = new THREE.Vector3(0, 0, 1)

/** Points the knife for a deflect: whirled in front like a propeller, the flat of the blade towards you. */
export function spinKnife(out: THREE.Quaternion, seconds: number): THREE.Quaternion {
  return out.copy(LEAN).multiply(TURN.setFromAxisAngle(FORWARD, seconds * SPIN * Math.PI * 2)).multiply(FLAT)
}

/** The blur left by the whirling blade. */
export function createWhirl(opacity: number): THREE.Mesh {
  const whirl = new THREE.Mesh(
    new THREE.RingGeometry(0.1, 0.58, 40),
    new THREE.MeshBasicMaterial({ color: 0xd9f2a8, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }),
  )
  whirl.quaternion.copy(LEAN)
  whirl.visible = false
  return whirl
}
