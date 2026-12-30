import type { CollisionWorld } from './collision.ts'
import { type PlayerState, heightOf } from './player.ts'
import { type Flight, positionAt } from './projectiles.ts'
import type { WeaponDef } from './rules.ts'
import { type Vec3, add, addScaled, fround, length, scale, sub, vec } from './vec.ts'

/** On the ground most of the push is wasted, so a proper rocket jump starts with a jump. */
const GROUNDED = 0.5
const CROUCHED = 1.2
/** Pushes at the edge of the blast are half as strong as at its centre. */
const EDGE = 0.5
const MAX_SPEED = 30

/**
 * Your own rocket going off near you. It is scheduled in your own commands instead of host ticks:
 * the wall it will hit is known at launch, so your browser and the host both apply the push at
 * exactly the same step, and a rocket jump needs no round trip.
 */
export interface SelfBlast {
  /** The command that fired it. */
  seq: number
  /** The command it goes off on. */
  dueSeq: number
  life: number
  pos: Vec3
  weapon: WeaponDef
}

/** Where a blast is centred: slightly back from the surface, so that surface doesn't shield anyone. */
export const blastPosition = (f: Flight, age: number): Vec3 => positionAt(f, Math.max(0, age - 0.2))

export function scheduleSelfBlast(f: Flight, shooter: PlayerState): SelfBlast | null {
  // Only weapons that affect their own shooter need it.
  if (!f.weapon.splash?.selfKnockback) return null
  return {
    seq: f.seq, dueSeq: f.seq + Math.max(1, Math.ceil(f.endAge)), life: shooter.life,
    pos: blastPosition(f, f.endAge), weapon: f.weapon,
  }
}

/** Push the shooter away from their own blast. Returns the damage it does to them. */
export function applySelfBlast(p: PlayerState, pos: Vec3, weapon: WeaponDef, world: CollisionWorld): number {
  const { splash } = weapon
  if (!splash || !p.alive || p.vehicle) return 0
  const away = sub(add(p.pos, vec(0, heightOf(p) / 2, 0)), pos)
  const d = length(away)
  if (d >= splash.radius || world.raycast(pos, away)) return 0
  const near = 1 - d / splash.radius
  const push = splash.selfKnockback * (EDGE + (1 - EDGE) * near) * (p.onGround ? GROUNDED : 1) * (p.crouched ? CROUCHED : 1)
  const dir = d > 0.01 ? scale(away, 1 / d) : vec(0, 1, 0)
  let vel = addScaled(p.vel, dir, push)
  const speed = length(vel)
  if (speed > MAX_SPEED) vel = scale(vel, MAX_SPEED / speed)
  p.vel = fround(vel)
  // Otherwise walking would hold them to the floor.
  if (p.vel.y > 0.5) p.onGround = false
  return splash.damage * near * splash.selfDamage
}
