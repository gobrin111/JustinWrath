import { type Pose, sweepBody } from './body.ts'
import type { CollisionWorld } from './collision.ts'
import { type Craft, HELI_REACH, sweepHeli } from './heli.ts'
import { heightOf } from './player.ts'
import { DT, type WeaponDef } from './rules.ts'
import { type Vec3, addScaled, lookDir, scale } from './vec.ts'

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

export interface PlayerTarget extends Pose { id: number }
export interface HeliTarget extends Craft { id: number; crew: readonly number[] }
export type Target = PlayerTarget | HeliTarget
export interface TargetHit { id: number; age: number; headshot: boolean }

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

/** The first target, other than the shooter, touched while flying from f.age to toAge. */
export function sweepTargets(f: Flight, toAge: number, targets: readonly Target[]): TargetHit | null {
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
    const reach = (craft ? HELI_REACH : height / 2 + 0.5) + f.weapon.radius
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue

    const from = addScaled(f.origin, f.dir, near)
    const path = scale(f.dir, far - near)
    const body = craft ? null : sweepBody(from, path, f.weapon.radius, t as PlayerTarget)
    const at = craft ? sweepHeli(from, path, f.weapon.radius, craft) : body?.t ?? null
    if (at === null) continue
    const age = f.age + (toAge - f.age) * at
    if (best && best.age <= age) continue
    best = { id: t.id, age, headshot: body?.head ?? false }
  }
  return best
}
