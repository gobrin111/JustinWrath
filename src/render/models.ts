import * as THREE from 'three'
import { Builder } from './build.ts'

const NORI = 0x1c2f22
const RICE = 0xfbf8ee
const SALMON = 0xf0895f
const BAMBOO = 0xd2b06a
const BAMBOO_DARK = 0xa9853f
const LACQUER = 0x9e2323
const INK = 0x221d1c
const BRASS = 0xc99a3b
const WASABI = 0x8fc25a
const SKIN = 0xd9b48c

export const material = new THREE.MeshLambertMaterial({ vertexColors: true })
const mesh = (g: THREE.BufferGeometry): THREE.Mesh => new THREE.Mesh(g, material)

// ---------------------------------------------------------------- projectiles

/** One piece of maki, its round faces along Z. */
function makiGeometry(radius: number, length: number): THREE.BufferGeometry {
  const b = new Builder()
    .rod(radius, radius, length, NORI, {}, 18)
    .rod(radius * 0.88, radius * 0.88, length * 1.06, RICE, {}, 18)
    .rod(radius * 0.42, radius * 0.42, length * 1.12, SALMON, { x: -radius * 0.12 }, 10)
    .rod(radius * 0.2, radius * 0.2, length * 1.13, WASABI, { x: radius * 0.42, y: radius * 0.1 }, 8)
  return b.build()
}

/** A tempura prawn flying head first, its tail fanned out as fins. */
function ebiGeometry(scale: number): THREE.BufferGeometry {
  const b = new Builder()
  const batter = [0xe0a23c, 0xd8942f, 0xe8b04c]
  for (let i = 0; i < 6; i++) {
    const r = 0.095 - i * 0.009
    b.ball(r, r * 0.95, 0.075, batter[i % 3]!, { z: -0.24 + i * 0.075 })
  }
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4
    const z = -0.27 + (i / 26) * 0.4
    const r = 0.088 - (z + 0.27) * 0.1
    b.box(0.03, 0.022, 0.04, batter[(i + 1) % 3]!, { x: Math.cos(a) * r, y: Math.sin(a) * r, z, rx: a, rz: a * 1.7 })
  }
  b.rod(0.045, 0.03, 0.1, 0xe8623a, { z: 0.21 })
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2 + Math.PI / 4
    b.ball(0.07, 0.014, 0.1, i % 2 ? 0xe04a2b : 0xf07a4a, {
      x: Math.cos(a) * 0.065, y: Math.sin(a) * 0.065, z: 0.31, rz: a,
    })
  }
  return b.build().scale(scale, scale, scale)
}

export const projectileGeometry: Record<string, THREE.BufferGeometry> = {
  'maki-pistol': makiGeometry(0.075, 0.07),
  'ebi-launcher': ebiGeometry(1.25),
}

// ---------------------------------------------------------------- weapons

/** Weapons point down -Z with the grip at the origin. */
export interface WeaponModel {
  root: THREE.Group
  /** Where projectiles leave from. */
  muzzle: THREE.Vector3
  setAmmo(ammo: number): void
}

const pistolGeometry = new Builder()
  // Grip: bamboo wrapped in nori
  .rounded(0.05, 0.15, 0.068, 0.014, BAMBOO, { y: -0.055, z: 0.015, rx: 0.22 })
  .box(0.054, 0.05, 0.073, NORI, { y: -0.062, z: 0.017, rx: 0.22 })
  .box(0.053, 0.014, 0.075, BRASS, { y: -0.13, z: 0.034, rx: 0.22 })
  // Lacquered frame: the tray that holds the roll
  .rounded(0.066, 0.04, 0.33, 0.01, LACQUER, { y: 0.03, z: -0.115 })
  .box(0.012, 0.034, 0.3, INK, { x: 0.036, y: 0.05, z: -0.115 })
  .box(0.012, 0.034, 0.3, INK, { x: -0.036, y: 0.05, z: -0.115 })
  .box(0.068, 0.006, 0.31, BRASS, { y: 0.018, z: -0.115 })
  // Back plate and hammer
  .rounded(0.084, 0.095, 0.03, 0.01, INK, { y: 0.085, z: 0.04 })
  .box(0.016, 0.04, 0.03, BRASS, { y: 0.14, z: 0.05, rx: -0.5 })
  // Muzzle ring
  .rod(0.052, 0.052, 0.035, BRASS, { y: 0.092, z: -0.285 }, 20)
  .rod(0.045, 0.045, 0.04, INK, { y: 0.092, z: -0.286 }, 20)
  .ball(0.011, 0.013, 0.011, WASABI, { y: 0.152, z: -0.285 })
  // Trigger and guard
  .box(0.012, 0.035, 0.01, BRASS, { y: -0.005, z: -0.045, rx: -0.3 })
  .box(0.014, 0.008, 0.08, INK, { y: -0.032, z: -0.06 })
  .box(0.014, 0.04, 0.008, INK, { y: -0.012, z: -0.1 })
  // Chopstick rails
  .rod(0.004, 0.007, 0.4, 0xb5482f, { x: 0.044, y: 0.118, z: -0.12 }, 8)
  .rod(0.004, 0.007, 0.4, 0xb5482f, { x: -0.044, y: 0.118, z: -0.12 }, 8)
  .build()
const sliceGeometry = makiGeometry(0.041, 0.0285)

/** The magazine is a roll cut into eight, and it gets shorter with every shot. */
function makiPistol(): WeaponModel {
  const root = new THREE.Group()
  root.add(mesh(pistolGeometry))
  const slices = Array.from({ length: 8 }, (_, i) => {
    const s = mesh(sliceGeometry)
    s.position.set(0, 0.092, 0.006 - i * 0.0355)
    root.add(s)
    return s
  })
  return {
    root, muzzle: new THREE.Vector3(0, 0.092, -0.32),
    setAmmo: (ammo) => slices.forEach((s, i) => { s.visible = i < ammo }),
  }
}

function launcherGeometry(): THREE.BufferGeometry {
  const b = new Builder()
  const y = 0.13
  // Tube: a rolling mat of bamboo slats
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2
    b.rod(0.0205, 0.0205, 0.86, i % 2 ? BAMBOO : 0xc6a25a, { x: Math.cos(a) * 0.115, y: y + Math.sin(a) * 0.115, z: -0.1 }, 7)
  }
  const inner = new THREE.CylinderGeometry(0.108, 0.108, 0.87, 18, 1, true).rotateX(Math.PI / 2)
  const flipped = inner.toNonIndexed()
  const p = flipped.getAttribute('position')
  // Reverse the winding so the inside of the tube is what gets drawn.
  for (let i = 0; i < p.count; i += 3) {
    const [x1, y1, z1, x2, y2, z2] = [p.getX(i), p.getY(i), p.getZ(i), p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)]
    p.setXYZ(i, x2, y2, z2)
    p.setXYZ(i + 1, x1, y1, z1)
  }
  flipped.computeVertexNormals()
  b.add(flipped, 0x3a2f22, { y, z: -0.1 })
  // String bindings and a nori band
  for (const z of [-0.42, -0.28, 0.1, 0.24]) b.rod(0.139, 0.139, 0.014, LACQUER, { y, z }, 24)
  b.rod(0.142, 0.142, 0.17, NORI, { y, z: -0.09 }, 24)
  // Soup bowls at both ends
  const bowl = (z: number, flip: boolean) => {
    const g = new THREE.LatheGeometry(
      [[0.118, 0], [0.15, 0.025], [0.178, 0.085], [0.186, 0.085], [0.16, 0.012], [0.128, -0.02]].map(([r, h]) => new THREE.Vector2(r, h)), 24,
    )
    g.rotateX(flip ? Math.PI / 2 : -Math.PI / 2)
    g.computeVertexNormals()
    b.add(g, LACQUER, { y, z })
    b.add(new THREE.TorusGeometry(0.182, 0.007, 6, 28), BRASS, { y, z: z + (flip ? 0.085 : -0.085) })
  }
  bowl(-0.53, false)
  bowl(0.33, true)
  // Grips, trigger, chopstick sight
  b.rounded(0.045, 0.15, 0.06, 0.012, INK, { y: -0.07, rx: 0.2 })
  b.box(0.012, 0.035, 0.01, BRASS, { y: -0.02, z: -0.05, rx: -0.3 })
  b.rounded(0.045, 0.13, 0.05, 0.012, BAMBOO_DARK, { y: -0.06, z: -0.32 })
  b.rod(0.004, 0.007, 0.26, 0xb5482f, { x: -0.1, y: y + 0.17, z: -0.18 }, 8)
  b.rod(0.004, 0.007, 0.26, 0xb5482f, { x: -0.12, y: y + 0.17, z: -0.18 }, 8)
  b.box(0.05, 0.05, 0.02, INK, { x: -0.11, y: y + 0.15, z: -0.12 })
  return b.build()
}
const launcherBody = launcherGeometry()
const loadedEbi = ebiGeometry(1.05)

function ebiLauncher(): WeaponModel {
  const root = new THREE.Group()
  root.add(mesh(launcherBody))
  const ebi = mesh(loadedEbi)
  ebi.position.set(0, 0.13, -0.42)
  root.add(ebi)
  return { root, muzzle: new THREE.Vector3(0, 0.13, -0.65), setAmmo: (ammo) => { ebi.visible = ammo > 0 } }
}

export function createWeapon(id: string): WeaponModel {
  if (id === 'maki-pistol') return makiPistol()
  if (id === 'ebi-launcher') return ebiLauncher()
  throw new Error(`No model for weapon "${id}"`)
}

// ---------------------------------------------------------------- chef

const headGeometry = new Builder()
  .rounded(0.5, 0.42, 0.48, 0.07, SKIN, { y: 0.25 })
  .rounded(0.54, 0.17, 0.52, 0.05, INK, { y: 0.52 })
  .rounded(0.54, 0.34, 0.24, 0.05, INK, { y: 0.4, z: 0.15 })
  .box(0.03, 0.14, 0.1, INK, { x: -0.255, y: 0.37, z: -0.03 })
  .box(0.03, 0.14, 0.1, INK, { x: 0.255, y: 0.37, z: -0.03 })
  .ball(0.03, 0.036, 0.012, 0x111111, { x: -0.12, y: 0.29, z: -0.24 })
  .ball(0.03, 0.036, 0.012, 0x111111, { x: 0.12, y: 0.29, z: -0.24 })
  .box(0.1, 0.02, 0.02, INK, { x: -0.12, y: 0.355, z: -0.24, rz: -0.22 })
  .box(0.1, 0.02, 0.02, INK, { x: 0.12, y: 0.355, z: -0.24, rz: 0.22 })
  .box(0.26, 0.024, 0.02, 0x111111, { y: 0.15, z: -0.236 })
  // Headband
  .box(0.555, 0.07, 0.535, 0xf7f3ea, { y: 0.44 })
  .rod(0.03, 0.03, 0.01, 0xc33737, { y: 0.44, z: -0.27 })
  .box(0.05, 0.13, 0.02, 0xf7f3ea, { x: 0.05, y: 0.37, z: 0.28, rz: 0.4 })
  .box(0.05, 0.13, 0.02, 0xf7f3ea, { x: -0.05, y: 0.37, z: 0.28, rz: -0.4 })
  .build()

/** White parts take the player's colour; the rest is in trimGeometry. */
const jacketGeometry = new Builder().rounded(0.56, 0.62, 0.42, 0.06, 0xffffff, { y: 0.31 }).build()
const trimGeometry = new Builder()
  .box(0.44, 0.46, 0.03, 0xe9eef0, { y: 0.27, z: -0.21 })
  .box(0.575, 0.05, 0.435, 0xe9eef0, { y: 0.2 })
  .box(0.07, 0.2, 0.02, INK, { x: 0.1, y: 0.53, z: -0.215, rz: 0.5 })
  .box(0.07, 0.2, 0.02, INK, { x: -0.1, y: 0.53, z: -0.215, rz: -0.5 })
  .ball(0.018, 0.018, 0.01, INK, { x: -0.13, y: 0.38, z: -0.228 })
  .ball(0.018, 0.018, 0.01, INK, { x: 0.13, y: 0.38, z: -0.228 })
  .ball(0.018, 0.018, 0.01, INK, { x: -0.13, y: 0.1, z: -0.228 })
  .ball(0.018, 0.018, 0.01, INK, { x: 0.13, y: 0.1, z: -0.228 })
  .build()
const legGeometry = new Builder()
  .rounded(0.2, 0.46, 0.24, 0.04, 0x2c3140, { y: -0.23 })
  .rounded(0.22, 0.1, 0.32, 0.03, 0xf2eee4, { y: -0.45, z: -0.04 })
  .build()
const sleeveGeometry = new Builder().rounded(0.15, 0.15, 0.32, 0.05, 0xffffff, { z: -0.12 }).build()
const handGeometry = new Builder().rounded(0.11, 0.11, 0.16, 0.04, SKIN, { z: -0.32 }).build()

export const PLAYER_COLORS = [0xe35252, 0x3f8fd9, 0x4fae5b, 0xe6a532, 0x9a62cf, 0x2fb3a8, 0xe573a8, 0x8a6b52]
export const playerColor = (id: number): number => PLAYER_COLORS[(id - 1) % PLAYER_COLORS.length]!

/** A chef in the player's colour. Faces -Z, with its feet at the origin. */
export class Chef {
  readonly root = new THREE.Group()
  #upper = new THREE.Group()
  #head = mesh(headGeometry)
  #arms = new THREE.Group()
  #legs = [mesh(legGeometry), mesh(legGeometry)] as const
  #torso = new THREE.Group()
  #tint: THREE.MeshLambertMaterial
  #weapon: WeaponModel | null = null
  #weaponId = ''
  #stride = 0

  constructor(color: number) {
    this.#tint = new THREE.MeshLambertMaterial({ color })
    this.#legs[0].position.set(-0.13, 0.5, 0)
    this.#legs[1].position.set(0.13, 0.5, 0)
    this.#torso.add(new THREE.Mesh(jacketGeometry, this.#tint), mesh(trimGeometry))
    for (const side of [-1, 1]) {
      const arm = new THREE.Group()
      arm.position.set(side * 0.33, 0, 0)
      arm.rotation.y = side * 0.35
      arm.add(new THREE.Mesh(sleeveGeometry, this.#tint), mesh(handGeometry))
      this.#arms.add(arm)
    }
    this.#upper.add(this.#torso, this.#head, this.#arms)
    this.root.add(this.#upper, ...this.#legs)
    this.pose({ pitch: 0, crouched: false, speed: 0, onGround: true }, 0)
  }

  hold(weaponId: string, ammo: number): void {
    if (weaponId !== this.#weaponId) {
      if (this.#weapon) this.#arms.remove(this.#weapon.root)
      this.#weaponId = weaponId
      this.#weapon = createWeapon(weaponId)
      if (weaponId === 'ebi-launcher') this.#weapon.root.position.set(0.24, 0.02, -0.3)
      else this.#weapon.root.position.set(0.12, 0.04, -0.46)
      this.#arms.add(this.#weapon.root)
    }
    this.#weapon!.setAmmo(ammo)
  }

  pose(p: { pitch: number; crouched: boolean; speed: number; onGround: boolean }, dt: number): void {
    const legs = p.crouched ? 0.45 : 1
    const torso = p.crouched ? 0.62 : 1
    this.#stride += p.speed * dt * 2.6
    const swing = p.onGround ? Math.sin(this.#stride) * Math.min(1, p.speed / 5) * 0.7 : 0.5
    this.#legs.forEach((leg, i) => {
      leg.position.y = 0.5 * legs
      leg.scale.y = legs
      leg.rotation.x = i ? -swing : swing
    })
    this.#upper.position.y = 0.5 * legs + (p.onGround ? Math.abs(Math.cos(this.#stride)) * Math.min(1, p.speed / 5) * 0.03 : 0)
    this.#torso.scale.y = torso
    this.#head.position.y = 0.62 * torso
    this.#head.rotation.x = p.pitch * 0.7
    this.#arms.position.y = 0.46 * torso
    this.#arms.rotation.x = p.pitch
  }

  dispose(): void { this.#tint.dispose() }
}
