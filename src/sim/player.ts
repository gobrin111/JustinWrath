import type { CollisionWorld, Hit } from './collision.ts'
import { DT, type Rules, type WeaponDef } from './rules.ts'
import { type Vec3, add, addScaled, dot, fround, scale, vec } from './vec.ts'

export const Button = {
  Forward: 1, Back: 2, Left: 4, Right: 8, Jump: 16,
  Crouch: 32, Sprint: 64, Fire: 128, Reload: 256,
  /** With free weapon choice. See PICKS. */
  Weapon1: 512, Weapon2: 1024, Weapon3: 8192,
  /** Get in or out of a vehicle. */
  Use: 2048,
  /** This command's yaw and pitch are a pilot's stick (-1 to 1: roll right, nose up), not a view direction. */
  Stick: 4096,
  /** Hold up a blade to send projectiles back. */
  Guard: 16384,
} as const
/** The button for each weapon, in ladder order. */
const PICKS = [Button.Weapon1, Button.Weapon2, Button.Weapon3]

/** One tick of player input. */
export interface Command {
  seq: number
  buttons: number
  yaw: number
  pitch: number
  /** The host tick the player was looking at, for lag compensation. */
  viewTick: number
}

/** State shared by the host and client prediction. Every field is sent in snapshots. */
export interface PlayerState {
  id: number
  pos: Vec3
  vel: Vec3
  yaw: number
  pitch: number
  alive: boolean
  onGround: boolean
  crouched: boolean
  jumpHeld: boolean
  triggerHeld: boolean
  /** Deflecting with a blade: see sweepGuard in projectiles.ts. */
  guarding: boolean
  health: number
  tier: number
  ammo: number
  /** Ammo left in each weapon that was put away, by ladder position. Missing means full. */
  stowed: number[]
  cooldown: number
  reload: number
  protection: number
  /** Id of the helicopter they are in, or 0. Then `seat` says where, and ammo belongs to that seat's weapon. */
  vehicle: number
  seat: number
  /** Changes on each spawn (mod 256), so teleports are never interpolated. */
  life: number
}

export interface StepContext {
  collision: CollisionWorld
  rules: Rules
  frozen: boolean
}

export const RADIUS = 0.35
export const STAND_HEIGHT = 1.8
export const CROUCH_HEIGHT = 1.2
const EYE_BELOW_TOP = 0.15
const SKIN = 0.001
const WALKABLE = 0.7

export const heightOf = (p: { crouched: boolean }): number => (p.crouched ? CROUCH_HEIGHT : STAND_HEIGHT)
export const eyeOf = (p: { pos: Vec3; crouched: boolean }): Vec3 =>
  add(p.pos, vec(0, heightOf(p) - EYE_BELOW_TOP, 0))
export const weaponOf = (p: { tier: number; vehicle: number; seat: number }, rules: Rules): WeaponDef =>
  p.vehicle ? rules.heli.weapons[p.seat]! : rules.ladder[Math.min(p.tier, rules.ladder.length - 1)]!

export function createPlayer(id: number): PlayerState {
  return {
    id, pos: vec(), vel: vec(), yaw: 0, pitch: 0, alive: false, onGround: false, crouched: false,
    jumpHeld: false, triggerHeld: false, guarding: false, health: 0, tier: 0, ammo: 0, stowed: [], cooldown: 0,
    reload: 0, protection: 0, vehicle: 0, seat: 0, life: 0,
  }
}

export function equipTier(p: PlayerState, tier: number, rules: Rules): void {
  p.tier = Math.max(0, Math.min(tier, rules.ladder.length - 1))
  p.ammo = weaponOf(p, rules).magazine
  p.stowed = []
  p.reload = 0
  p.cooldown = rules.equipDelay
}

/** Swap to the weapon being asked for. Ammo is remembered, so swapping never replaces a reload. */
function pickWeapon(p: PlayerState, buttons: number, rules: Rules): void {
  if (!rules.freeWeapons) return
  const wanted = rules.ladder.findIndex((_, i) => (buttons & (PICKS[i] ?? 0)) !== 0)
  if (wanted === -1 || wanted === p.tier) return
  p.stowed[p.tier] = p.ammo
  p.tier = wanted
  p.ammo = p.stowed[wanted] ?? weaponOf(p, rules).magazine
  p.reload = 0
  p.cooldown = rules.equipDelay
}

/**
 * Advance one player on foot by one command (see ride in heli.ts for the rest). Runs identically on the host and on the owning
 * client, and rounds to float32 (the wire precision) so that prediction matches exactly.
 * Returns the weapon if it fired during this tick.
 */
export function stepPlayer(p: PlayerState, cmd: Command, ctx: StepContext): WeaponDef | null {
  if (!(cmd.buttons & Button.Stick)) {
    p.yaw = cmd.yaw
    p.pitch = cmd.pitch
  }
  if (ctx.frozen) return null
  // Also while dead, to choose what to come back with.
  pickWeapon(p, cmd.buttons, ctx.rules)
  if (!p.alive) return null
  move(p, cmd.buttons, ctx)
  const fired = stepWeapons(p, cmd.buttons, ctx.rules)
  if (p.protection > 0) p.protection--
  if (fired || p.guarding) p.protection = 0
  return fired
}

export function stepWeapons(p: PlayerState, buttons: number, rules: Rules): WeaponDef | null {
  const weapon = weaponOf(p, rules)
  if (p.cooldown > 0) p.cooldown--
  if (p.reload > 0 && --p.reload === 0) p.ammo = weapon.magazine

  p.guarding = weapon.melee === true && (buttons & Button.Guard) !== 0
  const trigger = (buttons & Button.Fire) !== 0 && !p.guarding
  const fires = trigger && (weapon.automatic || !p.triggerHeld) && p.cooldown === 0 && p.reload === 0 && p.ammo > 0
  p.triggerHeld = trigger
  if (fires) {
    p.cooldown = weapon.interval
    if (!weapon.melee) p.ammo--
  }
  const wantsReload = p.ammo === 0 || (buttons & Button.Reload) !== 0
  if (p.reload === 0 && p.ammo < weapon.magazine && wantsReload) p.reload = weapon.reload
  return fires ? weapon : null
}

function move(p: PlayerState, buttons: number, { collision, rules }: StepContext): void {
  const m = rules.move
  updateCrouch(p, (buttons & Button.Crouch) !== 0, collision)

  const axis = (pos: number, neg: number) => (buttons & pos ? 1 : 0) - (buttons & neg ? 1 : 0)
  const forward = axis(Button.Forward, Button.Back)
  const right = axis(Button.Right, Button.Left)
  const sin = Math.sin(p.yaw)
  const cos = Math.cos(p.yaw)
  const norm = forward && right ? Math.SQRT1_2 : 1
  const wish = vec((-sin * forward + cos * right) * norm, 0, (-cos * forward - sin * right) * norm)
  const sprinting = (buttons & Button.Sprint) !== 0 && forward > 0
  const speed = p.crouched ? m.crouch : sprinting ? m.sprint : m.walk

  const jump = (buttons & Button.Jump) !== 0
  if (jump && !p.jumpHeld && p.onGround) {
    p.vel.y = m.jump
    p.onGround = false
  }
  p.jumpHeld = jump

  const walking = p.onGround
  if (walking) {
    const keep = Math.max(0, 1 - m.friction * DT)
    p.vel = vec(p.vel.x * keep, 0, p.vel.z * keep)
  } else {
    p.vel.y -= m.gravity * DT
  }
  if (forward || right) {
    const missing = speed - dot(p.vel, wish)
    if (missing > 0) {
      const gain = Math.min(missing, (walking ? m.groundAccel : m.airAccel) * speed * DT)
      p.vel = addScaled(p.vel, wish, gain)
    }
  }

  const half = vec(RADIUS, heightOf(p) / 2, RADIUS)
  const start = add(p.pos, vec(0, half.y, 0))
  let result = slide(collision, start, half, p.vel)
  if (walking && result.blocked) result = tryStep(collision, start, half, p.vel, m.stepHeight, result)

  // While walking, follow the ground down stairs and slopes rather than launching off them.
  const probe = walking ? m.stepHeight : 0.02
  const ground = result.vel.y <= 0.01 || walking ? collision.sweep(result.center, half, vec(0, -probe, 0)) : null
  p.onGround = ground !== null && ground.normal.y >= WALKABLE
  if (p.onGround) {
    result.center = contact(result.center, vec(0, -probe, 0), ground!)
    result.vel.y = 0
  }

  p.pos = fround(vec(result.center.x, result.center.y - half.y, result.center.z))
  p.vel = fround(result.vel)
}

function updateCrouch(p: PlayerState, want: boolean, world: CollisionWorld): void {
  if (want) { p.crouched = true; return }
  if (!p.crouched) return
  const half = vec(RADIUS, CROUCH_HEIGHT / 2, RADIUS)
  const center = add(p.pos, vec(0, half.y, 0))
  if (!world.sweep(center, half, vec(0, STAND_HEIGHT - CROUCH_HEIGHT + SKIN, 0))) p.crouched = false
}

/** Contact point, backed off along the normal so rounding never puts the player inside geometry. */
const contact = (from: Vec3, delta: Vec3, hit: Hit): Vec3 =>
  addScaled(addScaled(from, delta, hit.t), hit.normal, SKIN)

interface SlideResult { center: Vec3; vel: Vec3; blocked: boolean }

function slide(world: CollisionWorld, center: Vec3, half: Vec3, velocity: Vec3): SlideResult {
  let vel = { ...velocity }
  let time = DT
  let blocked = false
  const planes: Vec3[] = []
  for (let i = 0; i < 4 && time > 0; i++) {
    const delta = scale(vel, time)
    const hit = world.sweep(center, half, delta)
    if (!hit) return { center: add(center, delta), vel, blocked }
    center = contact(center, delta, hit)
    time *= 1 - hit.t
    if (hit.normal.y < WALKABLE) blocked = true
    planes.push(hit.normal)
    for (const n of planes) {
      const into = dot(vel, n)
      if (into < 0) vel = addScaled(vel, n, -into)
    }
    // Wedged between surfaces: stop rather than jitter.
    if (planes.some((n) => dot(vel, n) < -1e-6)) return { center, vel: vec(), blocked }
  }
  return { center, vel, blocked }
}

function tryStep(
  world: CollisionWorld, start: Vec3, half: Vec3, vel: Vec3, stepHeight: number, flat: SlideResult,
): SlideResult {
  const up = vec(0, stepHeight, 0)
  const ceiling = world.sweep(start, half, up)
  const raised = ceiling ? contact(start, up, ceiling) : add(start, up)
  const moved = slide(world, raised, half, vel)
  const down = vec(0, start.y - raised.y - SKIN, 0)
  const floor = world.sweep(moved.center, half, down)
  if (!floor || floor.normal.y < WALKABLE) return flat
  const gained = (c: Vec3) => Math.hypot(c.x - start.x, c.z - start.z)
  if (gained(moved.center) <= gained(flat.center) + 1e-4) return flat
  return { ...moved, center: contact(moved.center, down, floor) }
}
