import { type CollisionWorld, segmentVsBox } from './collision.ts'
import { RADIUS, heightOf } from './player.ts'
import { DT, type WeaponDef } from './rules.ts'
import { type Vec3, addScaled, lookDir, scale, vec } from './vec.ts'

/** The chef's head is large: this much of the top of the body counts as a headshot. */
export const HEAD_HEIGHT = 0.66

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

export interface Target { id: number; pos: Vec3; crouched: boolean }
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
  const r = RADIUS + f.weapon.radius
  let best: TargetHit | null = null
  for (const t of targets) {
    if (t.id === f.shooter) continue
    const height = heightOf(t)
    // Cheap rejection without allocating: most projectiles are nowhere near most players.
    const mx = t.pos.x - f.origin.x
    const my = t.pos.y + height / 2 - f.origin.y
    const mz = t.pos.z - f.origin.z
    const along = Math.min(far, Math.max(near, mx * f.dir.x + my * f.dir.y + mz * f.dir.z))
    const dx = mx - f.dir.x * along
    const dy = my - f.dir.y * along
    const dz = mz - f.dir.z * along
    const reach = height / 2 + r * Math.SQRT2
    if (dx * dx + dy * dy + dz * dz > reach * reach) continue

    const from = addScaled(f.origin, f.dir, near)
    const box = {
      min: vec(t.pos.x - r, t.pos.y - f.weapon.radius, t.pos.z - r),
      max: vec(t.pos.x + r, t.pos.y + height + f.weapon.radius, t.pos.z + r),
    }
    const inside = from.x > box.min.x && from.x < box.max.x && from.y > box.min.y &&
      from.y < box.max.y && from.z > box.min.z && from.z < box.max.z
    const hit = inside ? { t: 0 } : segmentVsBox(from, scale(f.dir, far - near), box)
    if (!hit) continue
    const age = f.age + (toAge - f.age) * hit.t
    if (best && best.age <= age) continue
    best = { id: t.id, age, headshot: positionAt(f, age).y > t.pos.y + height - HEAD_HEIGHT }
  }
  return best
}
