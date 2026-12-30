import type { CollisionWorld } from '../sim/collision.ts'
import { DEFLECTED, type Flight, launch, positionAt } from '../sim/projectiles.ts'
import { DT, type Rules, type WeaponDef, arsenal } from '../sim/rules.ts'
import type { Vec3 } from '../sim/vec.ts'
import type { Snapshot } from './protocol.ts'

/** Ticks over which someone else's shot catches up from their muzzle to its true position. */
const CATCH_UP = 8

export interface VisibleProjectile {
  weapon: WeaponDef
  shooter: number
  seq: number
  pos: Vec3
  dir: Vec3
  /** Metres from where it was fired. */
  travelled: number
}

export type FlightEvent =
  /** A weapon fired. Your own shots are reported at once, without waiting for the host. */
  | { type: 'shot'; shooter: number; weapon: WeaponDef; local: boolean; origin: Vec3 }
  /** A projectile finished: `target` is the player it hit, or null for a wall or maximum range. */
  | { type: 'impact'; shooter: number; weapon: WeaponDef; pos: Vec3; dir: Vec3; target: number | null }
  /** A blade turned a projectile away. The shot going back is a new one. */
  | { type: 'deflect'; by: number; weapon: WeaponDef; pos: Vec3 }

interface Tracked extends Flight {
  /** Our own shots follow our own clock; others follow the delayed clock that other players are drawn on. */
  local: boolean
  /** When it appears, on its clock. */
  reveal: number
  announced: boolean
  target: number | null
  deflected: boolean
}

/** Draws every projectile from its launch alone. The host only adds which ones hit a player. */
export class FlightTracker {
  #flights: Tracked[] = []
  #emit: (event: FlightEvent) => void
  constructor(emit: (event: FlightEvent) => void) { this.#emit = emit }

  fireLocal(
    world: CollisionWorld, weapon: WeaponDef, shooter: number, seq: number,
    origin: Vec3, yaw: number, pitch: number, at: number,
  ): Flight {
    const f = launch(world, weapon, shooter, seq, origin, yaw, pitch, at)
    this.#flights.push({ ...f, local: true, reveal: at, announced: true, target: null, deflected: false })
    this.#emit({ type: 'shot', shooter, weapon, local: true, origin })
    return f
  }

  receive(world: CollisionWorld, rules: Rules, snap: Snapshot, handled: number, self: number): void {
    for (const s of snap.shots) {
      const weapon = arsenal(rules).find((w) => w.id === s.weapon)
      if (s.tick <= handled || (s.shooter === self && s.seq < DEFLECTED) || !weapon) continue
      const f = launch(world, weapon, s.shooter, s.seq, s.origin, s.yaw, s.pitch, s.tick - s.lag)
      this.#flights.push({ ...f, local: false, reveal: s.tick, announced: s.seq >= DEFLECTED, target: null, deflected: false })
    }
    for (const i of snap.impacts) {
      if (i.tick <= handled) continue
      const f = this.#flights.find((x) => x.shooter === i.shooter && x.seq === i.seq)
      if (!f) continue
      f.endAge = i.age
      f.target = i.target
      f.deflected = i.deflected
    }
  }

  update(viewTick: number, localTick: number): void {
    this.#flights = this.#flights.filter((f) => {
      const now = f.local ? localTick : viewTick
      if (now < f.reveal) return true
      if (!f.announced) {
        f.announced = true
        this.#emit({ type: 'shot', shooter: f.shooter, weapon: f.weapon, local: false, origin: f.origin })
      }
      if (shownAge(f, now) < f.endAge) return true
      const { shooter, weapon, dir, target } = f
      if (f.deflected) {
        this.#emit({ type: 'deflect', by: target!, weapon, pos: positionAt(f, f.endAge) })
        return false
      }
      // A swing that met nothing but air
      if (weapon.melee && target === null && f.endAge * weapon.speed * DT > weapon.range - 0.001) return false
      this.#emit({ type: 'impact', shooter, weapon, dir, target, pos: positionAt(f, f.endAge) })
      return false
    })
  }

  visible(viewTick: number, localTick: number): VisibleProjectile[] {
    const shown: VisibleProjectile[] = []
    for (const f of this.#flights) {
      const now = f.local ? localTick : viewTick
      if (now < f.reveal) continue
      const age = Math.min(f.endAge, shownAge(f, now))
      const pos = positionAt(f, age)
      shown.push({
        weapon: f.weapon, shooter: f.shooter, seq: f.seq, pos, dir: f.dir, travelled: age * f.weapon.speed * DT,
      })
    }
    return shown
  }

  clear(): void { this.#flights = [] }
}

function shownAge(f: Tracked, now: number): number {
  const lag = f.reveal - f.launch
  return Math.max(0, now - f.launch - lag * Math.max(0, 1 - (now - f.reveal) / CATCH_UP))
}
