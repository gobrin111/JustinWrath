import * as THREE from 'three'
import { Builder } from './build.ts'

/**
 * The Ebi Launcher: a cartoon sushi chef lying flat, fired from the shoulder. His torso is the
 * tube, his arms are the grips, and his open mouth is the barrel, which is on the Y = AXIS line.
 */
export const AXIS = 0.17
/** The front of his face. */
export const MOUTH_Z = -0.6
/** Where a loaded prawn rests, nose just out of the mouth. */
const LOADED_Z = -0.4
const HELD_OUT_Z = -1.02

const SKIN = 0xe2b08a
const SKIN_SHADE = 0xcf9873
const LIPS = 0xb8635a
const HAIR = 0x17151a
const HAIR_SHINE = 0x2b2833
const NAVY = 0x2b3157
const NAVY_DARK = 0x222746
const COLLAR = 0x121216
const TROUSERS = 0x1d1d24

/** An open tube seen from the inside. */
function bore(rx: number, ry: number, length: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(1, 1, length, 24, 1, true).rotateX(Math.PI / 2).scale(rx, ry, 1).toNonIndexed()
  const p = g.getAttribute('position')
  // Swap two corners of each triangle, which turns the tube inside out.
  for (let i = 0; i < p.count; i += 3) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)]
    p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1))
    p.setXYZ(i + 1, x, y, z)
  }
  g.computeVertexNormals()
  return g
}

/** Face block with a real hole through it. The origin is the middle of the mouth. */
function headGeometry(): THREE.BufferGeometry {
  const [w, bottom, top, r] = [0.2, -0.165, 0.27, 0.07]
  const face = new THREE.Shape()
    .moveTo(-w + r, bottom).lineTo(w - r, bottom).quadraticCurveTo(w, bottom, w, bottom + r)
    .lineTo(w, top - r).quadraticCurveTo(w, top, w - r, top)
    .lineTo(-w + r, top).quadraticCurveTo(-w, top, -w, top - r)
    .lineTo(-w, bottom + r).quadraticCurveTo(-w, bottom, -w + r, bottom)
  face.holes.push(new THREE.Path().absellipse(0, 0, 0.135, 0.125, 0, Math.PI * 2, true))
  const block = new THREE.ExtrudeGeometry(face, {
    depth: 0.25, bevelEnabled: true, bevelSize: 0.015, bevelThickness: 0.02, bevelSegments: 2, curveSegments: 14,
  })
  const front = -0.02
  const b = new Builder()
    .add(block, SKIN)
    .add(new THREE.TorusGeometry(0.126, 0.018, 8, 28).scale(1.06, 0.98, 1), LIPS, { z: front - 0.004 })
    .add(bore(0.118, 0.108, 0.19), 0x6d2529, { z: 0.09 })
    .rod(0.125, 0.125, 0.01, 0x2a0d10, { z: 0.185 }, 24)
    .box(0.13, 0.03, 0.012, 0xfaf6ec, { y: 0.098, z: 0.012 })
    // Nose, ears, cheeks
    .rounded(0.06, 0.05, 0.05, 0.018, SKIN_SHADE, { y: 0.142, z: front - 0.014 })
    .rounded(0.035, 0.09, 0.06, 0.015, SKIN_SHADE, { x: -0.22, y: 0.1, z: 0.12 })
    .rounded(0.035, 0.09, 0.06, 0.015, SKIN_SHADE, { x: 0.22, y: 0.1, z: 0.12 })
  for (const side of [-1, 1]) {
    // Narrow, smiling eyes under strong brows
    b.ball(0.036, 0.013, 0.01, 0x111114, { x: side * 0.092, y: 0.186, z: front - 0.004, rz: side * -0.12 })
    b.ball(0.007, 0.005, 0.005, 0xffffff, { x: side * 0.092 + 0.012, y: 0.19, z: front - 0.013 })
    b.box(0.09, 0.016, 0.014, HAIR, { x: side * 0.095, y: 0.222, z: front - 0.006, rz: side * -0.1 })
  }
  // Hair: full on top, longer at the sides and back, with a fringe swept across the forehead
  b.rounded(0.46, 0.12, 0.36, 0.05, HAIR, { y: 0.29, z: 0.13 })
    .rounded(0.45, 0.36, 0.12, 0.045, HAIR, { y: 0.14, z: 0.27 })
    .rounded(0.05, 0.2, 0.2, 0.02, HAIR, { x: -0.222, y: 0.22, z: 0.17 })
    .rounded(0.05, 0.2, 0.2, 0.02, HAIR, { x: 0.222, y: 0.22, z: 0.17 })
  for (let i = 0; i < 7; i++) {
    const t = i / 6
    b.rounded(0.085, 0.13 - t * 0.055, 0.035, 0.014, i % 3 === 1 ? HAIR_SHINE : HAIR, {
      x: -0.185 + t * 0.37, y: 0.262 + t * 0.022, z: -0.038 - (i % 2) * 0.006, rz: 0.55 - t * 0.15,
    })
  }
  for (let i = 0; i < 6; i++) {
    b.rounded(0.05, 0.03, 0.3, 0.014, i % 2 ? HAIR_SHINE : HAIR, { x: -0.17 + i * 0.068, y: 0.348, z: 0.13, ry: 0.18 })
  }
  return b.build()
}

/** Everything behind the head. He lies face forward, so his back is what the shooter sees. */
function bodyGeometry(): THREE.BufferGeometry {
  const y = AXIS
  const b = new Builder()
    .rod(0.095, 0.105, 0.1, SKIN_SHADE, { y, z: -0.27 }, 14)
    // Wrap jacket: black collar, back seam, tie and hem
    .rounded(0.4, 0.27, 0.44, 0.075, NAVY, { y, z: -0.02 })
    .rounded(0.27, 0.23, 0.06, 0.025, COLLAR, { y: y + 0.02, z: -0.235 })
    .box(0.006, 0.004, 0.36, NAVY_DARK, { y: y + 0.136, z: 0 })
    .box(0.05, 0.012, 0.36, COLLAR, { x: 0.04, y: y - 0.134, z: -0.04, ry: 0.5 })
    .box(0.05, 0.012, 0.2, COLLAR, { x: -0.06, y: y - 0.134, z: -0.13, ry: -0.6 })
    .box(0.405, 0.03, 0.022, NAVY_DARK, { y, z: 0.12 })
    .box(0.012, 0.09, 0.02, COLLAR, { x: -0.206, y: y - 0.04, z: 0.1, rx: 0.3 })
    .box(0.012, 0.08, 0.02, COLLAR, { x: -0.206, y: y - 0.04, z: 0.14, rx: -0.4 })
    .rounded(0.42, 0.28, 0.07, 0.03, NAVY_DARK, { y, z: 0.2 })
  for (const side of [-1, 1]) {
    // Shoulders; then the arms hang down as the front and rear grips
    b.rounded(0.12, 0.2, 0.17, 0.045, NAVY, { x: side * 0.2, y: y - 0.02, z: -0.13 })
    const z = side < 0 ? -0.17 : 0.03
    const x = side * 0.1
    b.rounded(0.12, 0.13, 0.13, 0.03, NAVY, { x, y: y - 0.17, z })
    b.rounded(0.128, 0.03, 0.138, 0.012, NAVY_DARK, { x, y: y - 0.235, z })
    b.rounded(0.07, 0.13, 0.07, 0.025, SKIN, { x, y: y - 0.29, z })
    b.rounded(0.085, 0.07, 0.09, 0.025, SKIN, { x, y: y - 0.37, z: z - 0.01 })
    b.rounded(0.15, 0.16, 0.24, 0.045, TROUSERS, { x: side * 0.09, y, z: 0.32 })
    b.rounded(0.13, 0.2, 0.08, 0.03, 0xf0ece2, { x: side * 0.09, y: y - 0.02, z: 0.45 })
  }
  return b.build()
}

/** The hand that feeds him. It holds the prawn by the nose, which is the origin. */
const feederGeometry = new Builder()
  .rounded(0.13, 0.1, 0.1, 0.03, 0xd9b48c, { z: -0.03 })
  .rounded(0.035, 0.035, 0.12, 0.014, 0xd9b48c, { x: -0.05, y: 0.045, z: 0.05 })
  .rounded(0.035, 0.035, 0.12, 0.014, 0xd9b48c, { x: 0.05, y: 0.045, z: 0.05 })
  .rounded(0.035, 0.035, 0.12, 0.014, 0xd9b48c, { y: -0.06, z: 0.05 })
  .rounded(0.16, 0.15, 0.3, 0.05, 0xf2eee4, { x: 0.06, y: -0.05, z: -0.21, rx: -0.2, ry: -0.3 })
  .build()

const head = headGeometry()
const body = bodyGeometry()

const smooth = (from: number, to: number, t: number): number => {
  const x = Math.min(1, Math.max(0, (t - from) / (to - from)))
  return x * x * (3 - 2 * x)
}

/** How far the launcher is turned to face its owner, 0-1, over the course of a reload. */
export const reloadTurn = (t: number): number => smooth(0.04, 0.24, t) * (1 - smooth(0.8, 0.98, t))

export function buildLauncher(material: THREE.Material, prawn: THREE.BufferGeometry) {
  const root = new THREE.Group()
  const face = new THREE.Mesh(head, material)
  face.position.set(0, AXIS, -0.58)
  const rocket = new THREE.Mesh(prawn, material)
  const feeder = new THREE.Mesh(feederGeometry, material)
  root.add(new THREE.Mesh(body, material), face, rocket, feeder)

  /** `reload` runs 0-1 while reloading and is null otherwise. */
  const update = (ammo: number, reload: number | null): void => {
    const t = reload ?? 1
    // In tail first: up to the lips, a first push, then all the way down.
    const pushed = smooth(0.26, 0.42, t) * 0.5 + smooth(0.44, 0.52, t) * 0.2 + smooth(0.55, 0.66, t) * 0.3
    const z = HELD_OUT_Z + (LOADED_Z - HELD_OUT_Z) * pushed
    rocket.visible = reload === null ? ammo > 0 : t > 0.12
    rocket.position.set(0, AXIS, z)
    rocket.rotation.z = (1 - pushed) * 1.2
    // Once it is in, the hand lets go and drops away.
    const away = smooth(0.68, 0.8, t)
    feeder.visible = reload !== null && t > 0.12 && away < 1
    feeder.position.set(away * 0.25, AXIS - away * 0.5, z - 0.33 - away * 0.2)
    // Cheeks bulge as it goes down.
    const gulp = reload === null ? 0 : smooth(0.5, 0.64, t) * (1 - smooth(0.7, 0.8, t))
    face.scale.set(1 + gulp * 0.16, 1 - gulp * 0.05, 1)
  }
  update(1, null)
  return { root, update }
}
