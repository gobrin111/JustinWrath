import { type Box, type CollisionWorld, segmentVsBox } from './collision.ts'
import type { FlightLimits, SpawnPoint } from './map.ts'
import { Button, type Command, type PlayerState, STAND_HEIGHT, RADIUS, eyeOf, stepWeapons } from './player.ts'
import { DT, type HeliRules, type Rules, type WeaponDef } from './rules.ts'
import {
  type Quat, type Vec3, add, addScaled, distance, dot, fround, froundQuat, length, normalize, normalizeQuat, rotate, sub,
  unrotate, vec, yawQuat,
} from './vec.ts'

/** Helicopters share one id space with players, above every id a player can have. */
export const FIRST_HELI_ID = 240
export const isHeliId = (id: number): boolean => id >= FIRST_HELI_ID
export const PILOT = 0
export const GUNNER = 1

/** Body frame: -Z is the nose, +X the right side, +Y the rotor. */
export interface HeliState {
  id: number
  pos: Vec3
  vel: Vec3
  rot: Quat
  /** Turning speed in the body frame, radians per second. */
  spin: Vec3
  /** Rotor thrust, where 1 holds a level helicopter in the air. */
  lift: number
  alive: boolean
  onGround: boolean
  health: number
  /** Player ids by seat, 0 when empty. */
  crew: [pilot: number, gunner: number]
  /** Ammo left behind in the pods and the gun while nobody is using them. */
  ammo: [pods: number, gun: number]
  life: number
}
export interface Craft { pos: Vec3; rot: Quat }

/** Half size of the box that touches the world. The skids are at the bottom of it. */
export const HULL = vec(1.1, 1.35, 1.1)
/** Where rockets leave the right-hand pod: the friend's mouth. The left one mirrors it. */
export const POD = vec(1.7, -0.25, -1.3)
export const GUN = vec(0, -1.05, -1.75)
const BOARDING = 4.5
/** Metres ahead at which the paths of both pods' rockets meet. */
export const POD_FOCUS = 50
const SAFE_IMPACT = 5
const PARTS: readonly Box[] = [
  { min: vec(-0.9, -0.95, -2.15), max: vec(0.9, 1.95, 2.2) },
  { min: vec(-0.25, 0.25, 2.2), max: vec(0.25, 1.15, 5.9) },
  { min: vec(1.3, -0.75, -1.35), max: vec(2.1, 0.4, 0.65) },
  { min: vec(-2.1, -0.75, -1.35), max: vec(-1.3, 0.4, 0.65) },
]
/** No part is further than this from the middle. */
export const HELI_REACH = 6.1

export function createHeli(id: number, home: SpawnPoint, rules: HeliRules, life = 0): HeliState {
  return {
    id, pos: fround(add(home.pos, vec(0, HULL.y + 0.01, 0))), vel: vec(), rot: froundQuat(yawQuat(home.yaw)), spin: vec(),
    lift: 0, alive: true, onGround: true, health: rules.health, crew: [0, 0],
    ammo: [rules.weapons[PILOT].magazine, rules.weapons[GUNNER].magazine], life,
  }
}

export const headingOf = (rot: Quat): number => {
  const nose = rotate(rot, vec(0, 0, -1))
  return Math.atan2(-nose.x, -nose.z)
}

/** The seat someone standing here would get, or null if they can't board. */
export function openSeat(h: HeliState, p: PlayerState): number | null {
  if (!h.alive || !p.alive || p.vehicle || distance(add(p.pos, vec(0, 1, 0)), h.pos) > BOARDING) return null
  const seat = h.crew.indexOf(0)
  return seat === -1 ? null : seat
}

export function takeSeat(h: HeliState, p: PlayerState, seat: number, rules: Rules): void {
  if (!p.vehicle) p.stowed[p.tier] = p.ammo
  h.crew[seat] = p.id
  p.vehicle = h.id
  p.seat = seat
  p.ammo = h.ammo[seat]!
  p.reload = p.protection = 0
  p.cooldown = rules.equipDelay
  p.crouched = p.onGround = false
}

export function leaveSeat(h: HeliState, p: PlayerState): void {
  h.crew[p.seat] = 0
  h.ammo[p.seat] = p.ammo
}

/** Climb or bail out of the side, keeping the helicopter's speed. */
export function stepOut(h: HeliState, p: PlayerState, rules: Rules, world: CollisionWorld): void {
  leaveSeat(h, p)
  const yaw = headingOf(h.rot)
  const side = p.seat === PILOT ? -1 : 1
  const out = vec(Math.cos(yaw) * 2.8 * side, 0, -Math.sin(yaw) * 2.8 * side)
  const wall = world.sweep(h.pos, vec(RADIUS, STAND_HEIGHT / 2, RADIUS), out)
  const middle = addScaled(h.pos, out, wall ? Math.max(0, wall.t - 0.02) : 1)
  p.pos = fround(vec(middle.x, middle.y - STAND_HEIGHT / 2, middle.z))
  p.vel = { ...h.vel }
  p.yaw = Math.fround(yaw)
  p.pitch = 0
  p.vehicle = p.seat = 0
  p.ammo = p.stowed[p.tier] ?? rules.ladder[p.tier]!.magazine
  p.reload = 0
  p.cooldown = rules.equipDelay
}

export interface HeliContext { collision: CollisionWorld; rules: Rules; frozen: boolean; flight?: FlightLimits | undefined }

/**
 * Advance someone aboard by one command; the pilot's commands are what move the helicopter.
 * Like stepPlayer, this runs identically on the host and on the owning client.
 */
export function ride(p: PlayerState, h: HeliState, cmd: Command, ctx: HeliContext): { fired: WeaponDef | null; crash: number } {
  if (!p.alive || ctx.frozen) return { fired: null, crash: 0 }
  // Commands sent before the client knew it was flying hold a view direction, not a stick.
  const stick = (cmd.buttons & Button.Stick) !== 0
  let crash = 0
  if (p.seat === PILOT) {
    const axis = (up: number, down: number) => (cmd.buttons & up ? 1 : 0) - (cmd.buttons & down ? 1 : 0)
    const limit = (v: number) => Math.max(-1, Math.min(1, v))
    crash = stepHeli(h, {
      manned: true, lift: axis(Button.Forward, Button.Back), turn: axis(Button.Left, Button.Right),
      roll: stick ? limit(cmd.yaw) : 0, pitch: stick ? limit(cmd.pitch) : 0,
    }, ctx)
    p.yaw = Math.fround(headingOf(h.rot))
    p.pitch = 0
  } else if (!stick) {
    p.yaw = cmd.yaw
    p.pitch = cmd.pitch
  }
  p.pos = { ...h.pos }
  p.vel = { ...h.vel }
  return { fired: stepWeapons(p, cmd.buttons, ctx.rules), crash }
}

export interface Stick { manned: boolean; lift: number; turn: number; roll: number; pitch: number }
export const NO_PILOT: Stick = { manned: false, lift: 0, turn: 0, roll: 0, pitch: 0 }

const towards = (from: number, to: number, most: number): number => from + Math.max(-most, Math.min(most, to - from))

/** One tick of flight. Returns the damage done by whatever it flew into. */
export function stepHeli(h: HeliState, stick: Stick, { collision, rules, flight }: HeliContext): number {
  const r = rules.heli
  const wanted = stick.manned ? 1 + stick.lift * (stick.lift > 0 ? r.climb : r.sink) : 0
  h.lift = Math.fround(towards(h.lift, wanted, (stick.manned ? r.throttle : 0.5) * DT))

  if (h.onGround) {
    // Settle level on the skids, but let the tail swing round once the rotor carries some weight.
    h.spin = vec(0, h.lift > 0.8 ? stick.turn * r.yawRate * 0.6 : 0, 0)
    const level = yawQuat(headingOf(h.rot) + h.spin.y * DT)
    const sign = h.rot.x * level.x + h.rot.y * level.y + h.rot.z * level.z + h.rot.w * level.w < 0 ? -1 : 1
    const mix = (a: number, b: number) => a + (b * sign - a) * 0.2
    h.rot = { x: mix(h.rot.x, level.x), y: mix(h.rot.y, level.y), z: mix(h.rot.z, level.z), w: mix(h.rot.w, level.w) }
  } else {
    const target = stick.manned
      ? vec(stick.pitch * r.pitchRate, stick.turn * r.yawRate, -stick.roll * r.rollRate)
      : vec(0.25, 1.6, 0.2)
    h.spin = fround(addScaled(h.spin, sub(target, h.spin), Math.min(1, r.response * DT)))
    const { x, y, z, w } = h.rot
    const { x: a, y: b, z: c } = h.spin
    const k = DT / 2
    h.rot = {
      x: x + k * (w * a + y * c - z * b), y: y + k * (w * b + z * a - x * c),
      z: z + k * (w * c + x * b - y * a), w: w - k * (x * a + y * b + z * c),
    }
  }
  h.rot = froundQuat(normalizeQuat(h.rot))

  const up = rotate(h.rot, vec(0, 1, 0))
  // The air gets too thin to climb near the ceiling.
  const room = flight ? flight.ceiling - h.pos.y : Infinity
  const thrust = r.gravity * Math.min(h.lift, room > 0 ? 1 + r.climb * Math.min(1, room / 10) : Math.max(0, 1 + room / 10))
  let vel = addScaled(h.vel, vec(up.x * thrust, up.y * thrust - r.gravity, up.z * thrust), DT)
  if (flight) {
    // Past the edge, a wind that grows with distance blows you back in.
    for (const a of ['x', 'z'] as const) vel[a] -= Math.sign(h.pos[a]) * Math.max(0, Math.abs(h.pos[a]) - flight[a]) * 2.5 * DT
  }
  vel = vec(vel.x * (1 - r.drag * DT), vel.y * (1 - r.climbDrag * DT), vel.z * (1 - r.drag * DT))

  let crash = 0
  let time = DT
  let pos = h.pos
  for (let i = 0; i < 3 && time > 0; i++) {
    const delta = vec(vel.x * time, vel.y * time, vel.z * time)
    const hit = collision.sweep(pos, HULL, delta)
    if (!hit) { pos = add(pos, delta); break }
    pos = addScaled(addScaled(pos, delta, hit.t), hit.normal, 0.001)
    time *= 1 - hit.t
    const into = -dot(vel, hit.normal)
    if (into > SAFE_IMPACT) crash += (into - SAFE_IMPACT) * r.crashDamage
    // Rotor first is always fatal.
    if (dot(up, hit.normal) < 0.5 && hit.normal.y > 0.5) crash += r.health
    vel = addScaled(vel, hit.normal, into)
  }
  const ground = vel.y <= 0.01 ? collision.sweep(pos, HULL, vec(0, -0.03, 0)) : null
  h.onGround = ground !== null && ground.normal.y > 0.7
  if (h.onGround) vel = vec(vel.x * 0.93, vel.y, vel.z * 0.93)
  h.pos = fround(pos)
  h.vel = fround(vel)
  return crash
}

export interface Aim { origin: Vec3; yaw: number; pitch: number }

/** Where a shot starts and which way it goes, on foot or from either seat. `ammo` is what is left after the shot. */
export function aimOf(p: PlayerState, craft: Craft | null): Aim {
  if (!p.vehicle || !craft) return { origin: eyeOf(p), yaw: p.yaw, pitch: p.pitch }
  if (p.seat === GUNNER) return { origin: fround(add(craft.pos, rotate(craft.rot, GUN))), yaw: p.yaw, pitch: p.pitch }
  // The pods take turns, and both aim at the spot under the pilot's crosshair.
  const origin = add(craft.pos, rotate(craft.rot, vec(p.ammo % 2 ? -POD.x : POD.x, POD.y, POD.z)))
  const dir = normalize(sub(add(craft.pos, rotate(craft.rot, vec(0, 0, -POD_FOCUS))), origin))
  return { origin: fround(origin), yaw: Math.fround(Math.atan2(-dir.x, -dir.z)), pitch: Math.fround(Math.asin(dir.y)) }
}
export const pilotFocus = (craft: Craft): Vec3 => add(craft.pos, rotate(craft.rot, vec(0, 0, -POD_FOCUS)))

/** Where a ball moving along delta first touches the helicopter, as a fraction of delta. */
export function sweepHeli(origin: Vec3, delta: Vec3, radius: number, craft: Craft): number | null {
  const o = unrotate(craft.rot, sub(origin, craft.pos))
  const d = unrotate(craft.rot, delta)
  const grow = vec(radius, radius, radius)
  let best: number | null = null
  for (const part of PARTS) {
    const inside = (['x', 'y', 'z'] as const).every((a) => o[a] > part.min[a] - radius && o[a] < part.max[a] + radius)
    const t = inside ? 0 : segmentVsBox(o, d, part, grow)?.t
    if (t !== undefined && (best === null || t < best)) best = t
  }
  return best
}

/** Distance from a blast to the hull, roughly. */
export const blastGap = (h: Craft, at: Vec3): number => Math.max(0, length(sub(h.pos, at)) - 1.6)
