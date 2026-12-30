import type { CollisionWorld } from './collision.ts'
import type { Vec3 } from './vec.ts'

export interface SpawnPoint { pos: Vec3; yaw: number }

/** Helicopters are blown back beyond these distances from the middle, and cannot climb past the ceiling. */
export interface FlightLimits { x: number; z: number; ceiling: number }

/** What a level must provide. `pos` values are at the player's feet; units are metres. */
export interface GameMap {
  /** Sent to joining players so that they load the same map. */
  id: string
  collision: CollisionWorld
  spawns: readonly SpawnPoint[]
  /** Falling below this height kills the player. */
  killY: number
  /** Where helicopters wait, if the map has any. */
  helis?: readonly SpawnPoint[]
  flight?: FlightLimits
  /** Where health packs float, if the map has any. */
  healthPacks?: readonly Vec3[]
}

export function validateMap(map: GameMap): void {
  if (!map.id) throw new Error('Map needs an id')
  if (map.spawns.length === 0) throw new Error(`Map "${map.id}" has no spawn points`)
  for (const s of map.spawns) {
    if (s.pos.y <= map.killY) throw new Error(`Map "${map.id}" has a spawn point below killY`)
  }
}
