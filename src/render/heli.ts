import * as THREE from 'three'
import { GUN, type HeliState, POD } from '../sim/heli.ts'
import type { PlayerState } from '../sim/player.ts'
import type { Rules } from '../sim/rules.ts'
import { Builder } from './build.ts'
import { AXIS, MOUTH_Z } from './launcher.ts'
import { createWeapon, material } from './models.ts'

const RICE = 0xfbf8ee
const RICE_SHADE = 0xe9e3d2
const NORI = 0x1c2f22
const SALMON = 0xf0895f
const FAT = 0xfbc9a6
const EGG = 0xf3c94b
const EGG_DARK = 0xdba93a
const BAMBOO = 0xd2b06a
const CHOPSTICK = 0xb5482f
const INK = 0x221d1c
const SOY = 0x4a2314
const GINGER = 0xf4b3b0

/** Feet of whoever sits in each seat, pilot behind and gunner in front. */
export const SEATS = [new THREE.Vector3(0, -0.3, 0.35), new THREE.Vector3(0, -0.3, -1.0)] as const
const POD_SCALE = 1.75

/** A giant nigiri: rice hull, open cockpit, egg engine block and a salmon roof, tied up with nori. */
function hullGeometry(): THREE.BufferGeometry {
  const b = new Builder()
    .rounded(1.7, 1.05, 4.2, 0.42, RICE, { y: -0.37 })
    .rounded(1.5, 1.2, 1.15, 0.12, EGG, { y: 0.75, z: 1.4 })
  for (let i = 0; i < 4; i++) b.box(1.52, 0.03, 1.17, EGG_DARK, { y: 0.38 + i * 0.27, z: 1.4 })
  // Grains, so that the hull reads as rice and not as a bar of soap
  for (let i = 0; i < 150; i++) {
    const side = i % 3
    const z = -1.75 + ((i * 0.7549) % 1) * 3.5
    const v = (i * 0.5698) % 1
    const color = i % 2 ? RICE_SHADE : 0xffffff
    if (side < 2) b.ball(0.035, 0.05, 0.1, color, { x: (side ? 1 : -1) * 0.845, y: -0.62 + v * 0.5, z, rx: i }, 6)
    else b.ball(0.06, 0.03, 0.1, color, { x: -0.55 + v * 1.1, y: 0.15, z, ry: i }, 6)
  }
  // Salmon slab, curving down at both ends, striped with fat
  const lengths = 9
  for (let i = 0; i < lengths; i++) {
    const t = (i / (lengths - 1)) * 2 - 1
    const y = 1.72 - t * t * 0.2
    b.rounded(1.86, 0.36, 0.56, 0.13, SALMON, { y, z: 0.2 + t * 2.05, rx: t * 0.2 })
    b.box(1.6, 0.03, 0.07, FAT, { y: y + 0.17, z: 0.2 + t * 2.05 + 0.05, rx: t * 0.2, ry: 0.3 })
  }
  // Nori belt round the back, and posts holding up the roof in front
  b.box(1.78, 0.1, 0.5, NORI, { y: -0.9, z: 1.4 })
  for (const s of [-1, 1]) {
    b.box(0.07, 2.75, 0.5, NORI, { x: s * 0.88, y: 0.45, z: 1.4 })
    b.box(0.09, 1.5, 0.1, NORI, { x: s * 0.74, y: 0.85, z: -1.62, rx: -0.12 })
    b.box(0.07, 0.34, 2.5, NORI, { x: s * 0.8, y: 0.22, z: -0.45 })
    // Pickled-ginger wings carrying the pods
    b.rounded(0.95, 0.09, 0.8, 0.04, GINGER, { x: s * 1.2, y: 0.24, z: -0.15, rz: s * -0.06 })
    b.rounded(0.75, 0.07, 0.6, 0.03, 0xf9cfcb, { x: s * 1.2, y: 0.31, z: -0.1, rz: s * -0.06 })
    // Chopstick skids
    b.rod(0.03, 0.05, 3.7, CHOPSTICK, { x: s * 0.8, y: -1.3, z: -0.1 }, 8)
    for (const z of [-1.1, 1]) b.cylinder(0.035, 0.035, 0.5, INK, { x: s * 0.72, y: -1.08, z, rz: s * 0.3 }, 8)
  }
  b.box(1.6, 0.2, 0.06, NORI, { y: 0.24, z: -1.72 })
    // Seats and the pilot's stick
    .rounded(0.62, 0.7, 0.12, 0.04, INK, { y: 0.55, z: 0.68 })
    .rounded(0.62, 0.5, 0.12, 0.04, INK, { y: 0.4, z: -0.68 })
    .cylinder(0.02, 0.02, 0.4, INK, { y: 0.35, z: -0.2 }, 6)
    .ball(0.05, 0.05, 0.05, 0xc33737, { y: 0.56, z: -0.2 })
    .cylinder(0.09, 0.13, 0.5, INK, { y: 2.05, z: 0.1 }, 10)
    // Wasabi beacon
    .ball(0.13, 0.12, 0.13, 0x8fc25a, { y: 1.98, z: 1.5 })
  tail(b)
  return b.build()
}

/** A bamboo boom ending in a soy sauce fish, the little plastic kind, with its cap for a nose. */
function tail(b: Builder): void {
  const y = 0.72
  b.rod(0.13, 0.17, 2, BAMBOO, { y, z: 2.9 }, 10)
  for (const z of [2.3, 2.9, 3.5]) b.rod(0.175, 0.175, 0.05, 0xa98545, { y, z }, 10)
  b.rod(0.17, 0.17, 0.2, 0xc33737, { y, z: 3.9 }, 12)
    .ball(0.24, 0.4, 0.8, SOY, { y, z: 4.65 }, 14)
    .ball(0.245, 0.2, 0.5, 0x7a3d22, { y: y + 0.14, z: 4.5 }, 12)
  for (const s of [-1, 1]) {
    b.ball(0.03, 0.075, 0.075, 0xffffff, { x: s * 0.185, y: y + 0.1, z: 4.2 })
      .ball(0.03, 0.04, 0.04, 0x111111, { x: s * 0.21, y: y + 0.1, z: 4.19 })
      .box(0.5, 0.03, 0.26, 0x9a5230, { x: s * 0.4, y: y - 0.02, z: 4.75, ry: s * -0.4 })
    // Tail fin, tall enough to steer by
    b.box(0.05, 0.75, 0.3, 0x9a5230, { y: y + s * 0.3, z: 5.55, rx: s * 0.6 })
  }
}

const hull = hullGeometry()

/** Two pairs of chopsticks. */
const rotorGeometry = (() => {
  const b = new Builder().cylinder(0.16, 0.16, 0.14, 0xc99a3b, {}, 12)
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2
    for (const s of [-0.07, 0.07]) {
      const stick = new THREE.CylinderGeometry(0.03, 0.06, 4.1, 8).rotateZ(Math.PI / 2).translate(-2.15, 0.06, s)
      b.add(stick, CHOPSTICK, { ry: a })
      b.add(new THREE.CylinderGeometry(0.061, 0.061, 0.5, 8).rotateZ(Math.PI / 2).translate(-0.6, 0.06, s), 0xe9c26a, { ry: a })
    }
  }
  return b.build()
})()
const tailRotorGeometry = new Builder()
  .box(0.03, 1.1, 0.07, BAMBOO).box(0.03, 0.07, 1.1, BAMBOO).ball(0.06, 0.07, 0.07, 0xc33737).build()

const blur = (opacity: number): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({ color: 0x5a3020, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide })

export class HeliModel {
  readonly root = new THREE.Group()
  /** A dark patch on the ground below: the easiest way to judge height. */
  readonly shadow = new THREE.Mesh(
    new THREE.CircleGeometry(1, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false }),
  )
  #rotor = new THREE.Mesh(rotorGeometry, material)
  #tailRotor = new THREE.Mesh(tailRotorGeometry, material)
  #disc = new THREE.Mesh(new THREE.CircleGeometry(4.2, 40).rotateX(-Math.PI / 2), blur(0.16))
  #gun = createWeapon('wasabi-gun')
  #pods = [-1, 1].map((side) => {
    const pod = createWeapon('ebi-launcher')
    pod.root.scale.setScalar(POD_SCALE)
    // His mouth goes exactly where the rockets come from.
    pod.root.position.set(side * POD.x, POD.y - AXIS * POD_SCALE, POD.z - MOUTH_Z * POD_SCALE)
    this.root.add(pod.root)
    return pod
  })
  #speed = 0
  #turn = new THREE.Quaternion()

  constructor() {
    this.#rotor.position.set(0, 2.3, 0.1)
    this.#disc.position.set(0, 2.38, 0.1)
    this.#tailRotor.position.set(0.3, 0.75, 4.85)
    this.#gun.root.position.set(GUN.x, GUN.y, GUN.z)
    this.root.add(new THREE.Mesh(hull, material), this.#rotor, this.#disc, this.#tailRotor, this.#gun.root)
  }

  /** `selfId` hides the gun from its own gunner, whose eyes are where it is. */
  update(h: HeliState, crew: readonly PlayerState[], rules: Rules, selfId: number | null, dt: number): void {
    this.root.visible = h.alive
    this.root.position.copy(h.pos as THREE.Vector3)
    this.root.quaternion.copy(h.rot as THREE.Quaternion)

    this.#speed += (Math.min(1, h.lift * 1.4) - this.#speed) * Math.min(1, dt * 2)
    this.#rotor.rotation.y += this.#speed * 27 * dt
    this.#tailRotor.rotation.x += this.#speed * 35 * dt
    this.#disc.visible = this.#speed > 0.4

    const pilot = crew.find((p) => p.vehicle === h.id && p.seat === 0)
    const pods = rules.heli.weapons[0]
    const reload = pilot && pilot.reload > 0 ? 1 - pilot.reload / pods.reload : null
    const ammo = pilot?.ammo ?? h.ammo[0]
    // Rockets are fired left and right in turn, so the last one is in the left mouth.
    this.#pods.forEach((pod, side) => pod.update(side === 0 ? ammo : ammo > 1 ? 1 : 0, reload))

    const gunner = crew.find((p) => p.vehicle === h.id && p.seat === 1)
    this.#gun.root.visible = !gunner || gunner.id !== selfId
    this.#gun.root.rotation.set(gunner?.pitch ?? -0.2, gunner?.yaw ?? 0, 0, 'YXZ')
    if (gunner) this.#gun.root.quaternion.premultiply(this.#turn.copy(this.root.quaternion).invert())

    this.shadow.visible = h.alive
    const height = Math.max(0, h.pos.y - 1.35)
    this.shadow.position.set(h.pos.x, 0.05, h.pos.z)
    this.shadow.scale.setScalar(2.6 + height * 0.03)
    this.shadow.material.opacity = 0.4 / (1 + height / 40)
  }
}
