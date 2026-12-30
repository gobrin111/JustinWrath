import * as THREE from 'three'
import type { ClientEvent, View } from '../net/client.ts'
import type { VisibleProjectile } from '../net/flights.ts'
import { GUN, GUNNER, type HeliState, PILOT, pilotFocus } from '../sim/heli.ts'
import { type PlayerState, eyeOf, heightOf, weaponOf } from '../sim/player.ts'
import type { Rules, WeaponDef } from '../sim/rules.ts'
import { Effects } from './effects.ts'
import { Chef, type WeaponModel, createWeapon, material, playerColor, projectileGeometry } from './models.ts'
import { HealthPacks } from './healthpack.ts'
import { HeliModel, SEATS } from './heli.ts'
import { SLASH_TIME, createWhirl, poseKnife, spinKnife } from './knife.ts'
import { reloadTurn } from './launcher.ts'
import { NameTag } from './nametag.ts'
import { createMall } from './mall.ts'
import { createRestaurant } from './restaurant.ts'
import { createSandbox } from './sandbox.ts'

const FOV = 80
/** `bounce` is the light coming back up off the floor, which is what lights ceilings. */
const LEVELS: Record<string, { create: () => THREE.Group; bounce: number; ambient: number; sky?: number; far?: number }> = {
  mall: { create: createMall, bounce: 0xcfc6bb, ambient: 2.5 },
  restaurant: { create: createRestaurant, bounce: 0x9a7a62, ambient: 2.1 },
  sandbox: { create: createSandbox, bounce: 0xa8b88a, ambient: 2.3, sky: 0xa9d8f5, far: 900 },
}
const MAX_PROJECTILES = 128
const CRUMBS: Record<string, readonly number[]> = {
  'maki-pistol': [0xfbf8ee, 0xfbf8ee, 0x1c2f22, 0xf0895f],
  'ebi-launcher': [0xe8b04c, 0xd8942f, 0xfbf8ee, 0xe8623a],
  'ebi-pods': [0xe8b04c, 0xd8942f, 0xfbf8ee, 0xe8623a],
  'sashimi-knife': [0xfbf8ee, 0xf0895f, 0x1c2f22],
  'wasabi-gun': [0x8fc25a, 0xd9f2a8],
}
const HAND: Record<string, THREE.Vector3> = {
  'maki-pistol': new THREE.Vector3(0.29, -0.29, -0.66),
  'ebi-launcher': new THREE.Vector3(0.34, -0.44, -0.62),
  'sashimi-knife': new THREE.Vector3(0.27, -0.23, -0.5),
  'wasabi-gun': new THREE.Vector3(0.12, -0.3, -0.62),
}

/** Where the knife is whirled while deflecting. Low, so the crosshair stays in the clear. */
const GUARD = new THREE.Vector3(0.06, -0.21, -0.72)
const GUARD_SCALE = 0.62
/** Where the launcher is held while its owner feeds it: down in the corner, clear of the crosshair. */
const FEEDING = new THREE.Vector3(1.2, -0.6, -1.95)
/** Three-quarters round, to show his side as well as his face. */
const FEEDING_TURN = Math.PI - 1.15

const reloadProgress = (p: PlayerState, def: WeaponDef): number | null => (p.reload > 0 ? 1 - p.reload / def.reload : null)
const damp = (from: number, to: number, rate: number, dt: number): number => to + (from - to) * Math.exp(-rate * dt)

export class GameRenderer {
  readonly renderer: THREE.WebGLRenderer
  readonly scene = new THREE.Scene()
  #camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 80)
  /** The held weapon is drawn on top in its own scene, so it never pokes through walls. */
  #handScene = new THREE.Scene()
  #handCamera = new THREE.PerspectiveCamera(58, 1, 0.01, 5)
  #effects = new Effects()
  #packs = new HealthPacks()
  #chefs = new Map<number, { chef: Chef; tag: NameTag }>()
  #shots = new Map<string, THREE.InstancedMesh>()
  #weapon: WeaponModel | null = null
  #weaponId = ''
  #kick = 0
  /** Runs 0-1 through a knife slash. Slashes alternate between forehand and backhand. */
  #slash = 1
  #backhand = true
  /** 0-1 as the knife goes from rest to whirling in front. */
  #guard = 0
  #whirl = createWhirl(0.08)
  #spin = new THREE.Quaternion()
  #time = 0
  #raise = 0
  #bob = 0
  #eyeHeight = 1.65
  /** Climbing a step moves the player at once; this eases the camera after them. */
  #stepLag = 0
  #lastY = 0
  #lastLife = -1
  #dummy = new THREE.Object3D()
  #helis = new Map<number, { model: HeliModel; life: number; health: number }>()
  /** The chase camera trails the helicopter's turns a little. */
  #chase = new THREE.Quaternion()
  #riding = 0
  #smoke = 0
  #point = new THREE.Vector3()
  /** Seen from the nose instead of from behind. */
  cockpit = false
  /** Where the crosshair belongs, from -1 to 1 across the screen. */
  readonly aim = { x: 0, y: 0 }
  #muzzle = new THREE.Vector3()
  #trail = 0

  constructor(canvas: HTMLCanvasElement, mapId: string) {
    const level = LEVELS[mapId]
    if (!level) throw new Error(`Nothing to draw for map "${mapId}"`)
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
    this.renderer.autoClear = false
    this.renderer.shadowMap.enabled = true
    this.scene.background = new THREE.Color(level.sky ?? 0x201c1b)
    if (level.far) {
      Object.assign(this.#camera, { near: 0.1, far: level.far })
      this.scene.fog = new THREE.Fog(level.sky ?? 0, 250, level.far)
    }

    const sun = new THREE.DirectionalLight(0xfff0d8, 1.7)
    sun.position.set(6, 20, -9)
    sun.castShadow = true
    sun.shadow.mapSize.set(2048, 2048)
    sun.shadow.normalBias = 0.05
    Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 24, bottom: -24, near: 1, far: 50 })
    // The level never moves, so its shadows are drawn just once.
    this.renderer.shadowMap.autoUpdate = false
    this.renderer.shadowMap.needsUpdate = true
    this.scene.add(new THREE.HemisphereLight(0xfff6e8, level.bounce, level.ambient), sun, level.create(), this.#effects.root, this.#packs.root)

    const key = new THREE.DirectionalLight(0xfff0d8, 2)
    key.position.set(-1, 3, 2)
    this.#whirl.position.copy(GUARD)
    this.#whirl.scale.setScalar(GUARD_SCALE)
    this.#handScene.add(this.#whirl, new THREE.HemisphereLight(0xfff6e8, 0x9a7a62, 2.1), key)

    for (const [id, geometry] of Object.entries(projectileGeometry)) {
      const shots = new THREE.InstancedMesh(geometry, material, MAX_PROJECTILES)
      shots.frustumCulled = false
      shots.count = 0
      shots.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
      this.#shots.set(id, shots)
      this.scene.add(shots)
    }
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false)
    for (const c of [this.#camera, this.#handCamera]) {
      c.aspect = width / height
      c.updateProjectionMatrix()
    }
  }

  onEvent(e: ClientEvent): void {
    if (e.type === 'shot') {
      if (e.weapon.melee) { if (e.local) { this.#slash = 0; this.#backhand = !this.#backhand } else this.#chefs.get(e.shooter)?.chef.swing() }
      else if (e.local) this.#kick = 1
    }
    if (e.type === 'wreck') {
      this.#effects.blast(e.pos, 7)
      this.#effects.emit(e.pos, 220, [0xfbf8ee, 0xfbf8ee, 0xf0895f, 0xf3c94b, 0x1c2f22], { speed: 13, size: 0.2, life: 1.8 })
    }
    if (e.type === 'heal') {
      const at = { x: e.pos.x, y: e.pos.y + 0.8, z: e.pos.z }
      this.#effects.emit(at, 30, [0x4fae5b, 0xb6f0bd, 0xfbf8ee], { speed: 2.2, size: 0.07, life: 0.8, gravity: -2 })
    }
    if (e.type === 'deflect') this.#effects.emit(e.pos, 18, [0xffffff, 0xffe9a0, 0xd9f2a8], { speed: 6, size: 0.04, life: 0.35, gravity: 3 })
    if (e.type !== 'impact') return
    const colors = CRUMBS[e.weapon.id]!
    if (e.weapon.splash) {
      this.#effects.blast(e.pos, e.weapon.splash.radius)
      this.#effects.emit(e.pos, 70, colors, { speed: 9, size: 0.09, life: 0.9 })
    } else {
      const back = { x: -e.dir.x * 1.5, y: 1 - e.dir.y * 1.5, z: -e.dir.z * 1.5 }
      this.#effects.emit(e.pos, 14, colors, { speed: 2, size: 0.045, push: back })
    }
  }

  /** `look` is the live mouse direction, so that turning never waits for a game tick. */
  render(view: View, rules: Rules, look: { yaw: number; pitch: number }, dt: number): void {
    const self = view.self
    const craft = self?.alive && self.vehicle ? view.helis.find((h) => h.id === self.vehicle) : undefined
    this.aim.x = this.aim.y = 0
    if (self && craft) this.#rideCamera(self, craft, look, dt)
    else if (self) this.#placeCamera(self, look, dt)
    this.#riding = craft ? craft.id : 0
    // From behind, you can see yourself flying.
    const visible = self && craft ? [...view.others, self] : view.others
    this.#updateHelis(view.helis, visible, rules, self?.id ?? null, dt)
    this.#updateChefs(visible, view, rules, dt)
    this.#updateProjectiles(view.projectiles, self?.id ?? null, dt)
    this.#packs.update(view.packs, dt)
    this.#effects.update(dt)
    this.renderer.clear()
    this.renderer.render(this.scene, this.#camera)
    if (self?.alive && !(craft && self.seat === PILOT)) {
      this.#updateHand(self, rules, dt)
      this.renderer.clearDepth()
      this.renderer.render(this.#handScene, this.#handCamera)
    }
  }

  #placeCamera(self: PlayerState, look: { yaw: number; pitch: number }, dt: number): void {
    const height = self.alive ? eyeOf(self).y - self.pos.y : 0.35
    this.#eyeHeight = damp(this.#eyeHeight, height, 16, dt)
    const climbed = self.pos.y - this.#lastY
    if (self.life !== this.#lastLife) this.#stepLag = 0
    else if (self.onGround && Math.abs(climbed) < 0.5) this.#stepLag -= climbed
    this.#stepLag = damp(Math.max(-0.5, Math.min(0.5, this.#stepLag)), 0, 14, dt)
    this.#lastY = self.pos.y
    this.#lastLife = self.life
    this.#camera.up.set(0, 1, 0)
    this.#camera.position.set(self.pos.x, self.pos.y + this.#eyeHeight + this.#stepLag, self.pos.z)
    this.#camera.rotation.set(look.pitch, look.yaw, self.alive ? 0 : 0.5, 'YXZ')
  }

  #rideCamera(self: PlayerState, h: HeliState, look: { yaw: number; pitch: number }, dt: number): void {
    const c = this.#camera
    const rot = this.#dummy.quaternion.copy(h.rot as THREE.Quaternion)
    if (self.seat === GUNNER) {
      c.position.copy(GUN as THREE.Vector3).applyQuaternion(rot).add(h.pos as THREE.Vector3)
      c.rotation.set(look.pitch, look.yaw, 0, 'YXZ')
      return
    }
    if (this.#riding !== h.id) this.#chase.copy(rot)
    this.#chase.slerp(rot, 1 - Math.exp(-9 * dt))
    if (this.cockpit) {
      c.position.set(0, 0.75, -2.4).applyQuaternion(rot).add(h.pos as THREE.Vector3)
      c.quaternion.copy(rot)
    } else {
      c.position.set(0, 4, 12.5).applyQuaternion(this.#chase).add(h.pos as THREE.Vector3)
      c.position.y = Math.max(0.6, c.position.y)
      c.quaternion.copy(this.#chase)
      c.rotateX(-0.1)
    }
    c.updateMatrixWorld()
    // Show where the rockets will really go, however the camera is lagging.
    const p = this.#point.copy(pilotFocus(h) as THREE.Vector3).project(c)
    if (p.z < 1) { this.aim.x = p.x; this.aim.y = p.y }
  }

  #updateHelis(helis: HeliState[], people: PlayerState[], rules: Rules, selfId: number | null, dt: number): void {
    this.#smoke += dt
    const puff = this.#smoke > 0.06
    if (puff) this.#smoke = 0
    for (const h of helis) {
      let entry = this.#helis.get(h.id)
      if (!entry) {
        entry = { model: new HeliModel(), life: h.life, health: h.health }
        this.#helis.set(h.id, entry)
        this.scene.add(entry.model.root, entry.model.shadow)
      }
      entry.model.update(h, people, rules, selfId, dt)
      const hurt = 1 - h.health / rules.heli.health
      if (puff && h.alive && hurt > 0.5) {
        const at = this.#point.set(0, 1.6, 1.8).applyQuaternion(entry.model.root.quaternion).add(entry.model.root.position)
        this.#effects.emit(at, hurt > 0.75 ? 4 : 2, [0x3a3533, 0x57504c], { speed: 0.8, size: 0.22, life: 1.2, gravity: -2 })
      }
    }
  }

  #updateHand(self: PlayerState, rules: Rules, dt: number): void {
    const def = weaponOf(self, rules)
    if (def.id !== this.#weaponId) {
      if (this.#weapon) this.#handScene.remove(this.#weapon.root)
      this.#weapon = createWeapon(def.id)
      if (def.id === 'wasabi-gun') this.#weapon.root.scale.setScalar(0.5)
      this.#weaponId = def.id
      this.#raise = 0
      this.#handScene.add(this.#weapon.root)
    }
    const weapon = this.#weapon!
    const reload = reloadProgress(self, def)
    weapon.update(self.ammo, reload)
    this.#kick = damp(this.#kick, 0, 14, dt)
    this.#raise = damp(this.#raise, 1, 9, dt)
    const speed = self.onGround ? Math.hypot(self.vel.x, self.vel.z) : 0
    this.#bob += speed * dt * 1.7
    const sway = Math.min(1, speed / 5) * 0.012
    // The launcher turns to face you and is fed by hand. Anything else dips out of the way and back.
    const turn = def.splash && reload !== null ? reloadTurn(reload) : 0
    const dip = !def.splash && reload !== null ? Math.sin(reload * Math.PI) : 0
    const heavy = def.splash ? 2.2 : 1
    const { position, rotation } = weapon.root
    position.lerpVectors(HAND[def.id]!, FEEDING, turn)
    // Halfway round he is side on and widest, so swing him low and wide of the crosshair.
    const swing = Math.sin(turn * Math.PI)
    position.x += swing * 0.28
    position.y -= swing * 0.22
    position.x += Math.sin(this.#bob) * sway
    position.y += Math.abs(Math.cos(this.#bob)) * sway - (1 - this.#raise) * 0.4 - dip * 0.16
    position.z += this.#kick * 0.045 * heavy
    rotation.set(this.#kick * 0.13 * heavy - dip * 0.9, 0.09 + turn * FEEDING_TURN, dip * 0.5)
    this.#slash = Math.min(1, this.#slash + dt / SLASH_TIME)
    if (def.melee) {
      const sway = position.clone().sub(HAND[def.id]!)
      poseKnife(weapon.root, this.#slash, this.#backhand, this.#raise)
      this.#time += dt
      this.#guard = damp(this.#guard, self.guarding ? 1 : 0, 28, dt)
      // Raising the guard cuts a slash short.
      if (self.guarding) this.#slash = 1
      position.lerp(GUARD, this.#guard)
      weapon.root.quaternion.slerp(spinKnife(this.#spin, this.#time), this.#guard)
      weapon.root.scale.setScalar(1 + (GUARD_SCALE - 1) * this.#guard)
      position.add(sway)
    }
    this.#whirl.visible = def.melee === true && this.#guard > 0.5
  }

  #updateChefs(others: PlayerState[], view: View, rules: Rules, dt: number): void {
    for (const p of others) {
      let entry = this.#chefs.get(p.id)
      if (!entry) {
        entry = { chef: new Chef(playerColor(p.id)), tag: new NameTag() }
        this.#chefs.set(p.id, entry)
        entry.chef.root.add(entry.tag.sprite)
        this.scene.add(entry.chef.root)
      }
      const { chef, tag } = entry
      // Your own is left out: you only see yourself when flying.
      const name = p.id === view.self?.id ? '' : view.scores.find((s) => s.id === p.id)?.name ?? ''
      if (chef.root.visible && !p.alive) {
        const middle = { x: p.pos.x, y: p.pos.y + 0.9, z: p.pos.z }
        this.#effects.emit(middle, 60, [0xfbf8ee, playerColor(p.id), 0xfbf8ee, 0x1c2f22], { speed: 5, size: 0.09, life: 1.1 })
      }
      chef.root.visible = p.alive
      chef.root.position.copy(p.pos as THREE.Vector3)
      const craft = p.vehicle ? view.helis.find((h) => h.id === p.vehicle) : undefined
      if (craft) {
        const rot = this.#dummy.quaternion.copy(craft.rot as THREE.Quaternion)
        chef.root.position.copy(SEATS[p.seat]!).applyQuaternion(rot).add(craft.pos as THREE.Vector3)
        chef.root.quaternion.copy(rot)
        chef.putAway()
        chef.pose({ pitch: 0, crouched: false, speed: 0, onGround: true, seated: true }, dt)
        // Clear of the roof and rotor, the pilot's name on top
        tag.update(name, 4.3, this.#camera, p.seat === PILOT ? 1 : 0)
        continue
      }
      chef.root.rotation.set(0, p.yaw, 0)
      const def = weaponOf(p, rules)
      chef.hold(def.id, p.ammo, reloadProgress(p, def))
      chef.pose({ pitch: p.pitch, crouched: p.crouched, speed: Math.hypot(p.vel.x, p.vel.z), onGround: p.onGround, guarding: p.guarding }, dt)
      tag.update(name, heightOf(p) + 0.38, this.#camera)
    }
    for (const [id, { chef, tag }] of this.#chefs) {
      if (others.some((p) => p.id === id)) continue
      this.scene.remove(chef.root)
      chef.dispose()
      tag.dispose()
      this.#chefs.delete(id)
    }
  }

  #updateProjectiles(projectiles: VisibleProjectile[], selfId: number | null, dt: number): void {
    for (const m of this.#shots.values()) m.count = 0
    this.#trail += dt
    const puff = this.#trail > 0.025
    if (puff) this.#trail = 0
    const d = this.#dummy
    for (const p of projectiles) {
      const batch = this.#shots.get(p.weapon.id)
      if (!batch || batch.count >= MAX_PROJECTILES) continue
      // The real path starts at the eye. Draw it leaving the weapon and joining that path as it flies.
      const own = p.shooter === selfId
      if (p.weapon.id === 'ebi-pods') this.#muzzle.set(0, 0, 0)
      else this.#muzzle.set(own ? 0.17 : 0.2, own ? -0.13 : -0.25, 0)
        .applyAxisAngle(d.up, Math.atan2(-p.dir.x, -p.dir.z))
        .multiplyScalar(Math.max(0, 1 - p.travelled / 3.5))
      d.position.copy(p.pos as THREE.Vector3)
      d.lookAt(p.pos.x - p.dir.x, p.pos.y - p.dir.y, p.pos.z - p.dir.z)
      d.position.add(this.#muzzle)
      d.rotateZ(p.travelled * (p.weapon.splash ? 1.2 : 2.5))
      d.scale.setScalar(Math.min(1, 0.35 + p.travelled / 4))
      d.updateMatrix()
      // Too close to your own eye, it would just fill the screen.
      if (own && p.travelled < 0.7) continue
      batch.setMatrixAt(batch.count++, d.matrix)
      if (puff && p.weapon.splash) {
        this.#effects.emit(d.position, 2, [0xfff3dc, 0xe8b04c], { speed: 0.5, size: 0.07, life: 0.5, gravity: -0.6 })
      }
    }
    for (const m of this.#shots.values()) m.instanceMatrix.needsUpdate = true
  }
}
