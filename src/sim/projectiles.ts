import { type Pose, sweepBody } from './body.ts'
import type { CollisionWorld } from './collision.ts'
import { type Craft, HELI_REACH, sweepHeli } from './heli.ts'
import { heightOf } from './player.ts'
import { DT, type WeaponDef } from './rules.ts'
import { type Vec3, add, addScaled, dot, length, lookDir, scale, sub, vec } from './vec.ts'

/**
 * A projectile in flight. Projectiles fly straight at constant speed, so everything about one
 * is known at launch: where it is at any moment, and when it will reach a wall. The world is
 * therefore checked once, peers never exchange positions, and only players are tested per tick.
 */
export interface Flight {
  shooter: number
  /** The command that fired it. With `shooter`, this identifies the projectile on every peer. */
  seq: number
  weapon: WeaponDef
  origin: Vec3
  dir: Vec3
  /** Tick at which it left the muzzle. May be fractional. */
  launch: number
  /** Ticks of flight already checked for hits. */
  age: number
  /** Ticks of flight until it reaches a wall or its maximum range. */
  endAge: number
}

export interface PlayerTarget extends Pose { id: number; guarding?: boolean }
export interface HeliTarget extends Craft { id: number; crew: readonly number[] }
export type Target = PlayerTarget | HeliTarget
export interface TargetHit { id: number; age: number; headshot: boolean; /** Met a raised blade instead of a body. */ guarded: boolean }

/** Deflected shots are numbered from here, so they never share a number with a command. */
export const DEFLECTED = 2 ** 31
/** A guard covers a ball around its owner, a little bigger than they are, but only in front. */
const GUARD_REACH = 1.15
/** How far round it covers: the cosine of about 75 degrees either side of where they look. */
const GUARD_FRONT = 0.25

const middleOf = (t: PlayerTarget): Vec3 => add(t.pos, vec(0, heightOf(t) / 2, 0))

/** How far along `path`, 0-1, it meets the front of the guard. */
function sweepGuard(from: Vec3, path: Vec3, radius: number, t: PlayerTarget): number | null {
  const reach = GUARD_REACH + radius
  const rel = sub(from, middleOf(t))
  const a = dot(path, path)
  const b = dot(rel, path)
  const c = dot(rel, rel) - reach * reach
  let at = 0
  if (c > 0) {
    const root = b * b - a * c
    if (b >= 0 || root < 0) return null
    at = (-b - Math.sqrt(root)) / a
    if (at > 1) return null
  }
  const touch = addScaled(rel, path, at)
  return dot(touch, lookDir(t.yaw, t.pitch)) > GUARD_FRONT * length(touch) ? at : null
}

export function launch(
  world: CollisionWorld, weapon: WeaponDef, shooter: number, seq: number,
  origin: Vec3, yaw: number, pitch: number, at: number,
): Flight {
  const dir = lookDir(yaw, pitch)
  const wall = world.raycast(origin, scale(dir, weapon.range))
  const endAge = ((wall ? wall.t : 1) * weapon.range) / (weapon.speed * DT)
  return { shooter, seq, weapon, origin, dir, launch: at, age: 0, endAge }
}

export const positionAt = (f: Flight, age: number): Vec3 => addScaled(f.origin, f.dir, age * f.weapon.speed * DT)

/**
 * The first target, other than the shooter, touched while flying from f.age to toAge.
 * Give it the world to keep guards from reaching through walls.
 */
export function sweepTargets(f: Flight, toAge: number, targets: readonly Target[], world?: CollisionWorld): TargetHit | null {
  if (toAge <= f.age) return null
  const perTick = f.weapon.speed * DT
  const near = f.age * perTick
  const far = toAge * perTick
  let best: TargetHit | null = null
  for (const t of targets) {
    if (t.id === f.shooter) continue
    const craft = 'rot' in t ? t : null
    if (craft?.crew.includes(f.shooter)) continue
    const height = craft ? 0 : heightOf(t as PlayerTarget)
    // Cheap rejection without allocating: most projectiles are nowhere near most players.
    const mx = t.pos.x - f.origin.x
    const my = t.pos.y + height / 2 - f.origin.y
    const mz = t.pos.z - f.origin.z
    const along = Math.min(far, Math.max(near, mx * f.dir.x + my * f.dir.y + mz * f.dir.z))
    const dx = mx - f.dir.x * along
    const dy = my - f.dir.y * along
    const dz = mz - f.dir.z * along
    // Generous: tall enough for a tilted head, wide enough for outstretched arms.
    const reach = (craft ? HELI_REACH : Math.max(height / 2 + 0.5, GUARD_REACH)) + f.weapon.radius
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue

    const from = addScaled(f.origin, f.dir, near)
    const path = scale(f.dir, far - near)
    const guard = !craft && (t as PlayerTarget).guarding ? sweepGuard(from, path, f.weapon.radius, t as PlayerTarget) : null
    if (guard !== null) {
      const age = f.age + (toAge - f.age) * guard
      const middle = middleOf(t as PlayerTarget)
      if (!world?.raycast(middle, sub(addScaled(from, path, guard), middle))) {
        if (!best || best.age > age) best = { id: t.id, age, headshot: false, guarded: true }
        continue
      }
    }
    const body = craft ? null : sweepBody(from, path, f.weapon.radius, t as PlayerTarget)
    const at = craft ? sweepHeli(from, path, f.weapon.radius, craft) : body?.t ?? null
    if (at === null) continue
    const age = f.age + (toAge - f.age) * at
    if (best && best.age <= age) continue
    best = { id: t.id, age, headshot: body?.head ?? false, guarded: false }
  }
  return best
}
