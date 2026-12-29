import type { GameMap, SpawnPoint } from './map.ts'
import { type Vec3, add, distance, sub, vec } from './vec.ts'

const CHEST = vec(0, 1.3, 0)
const NEARBY = 12
const OCCUPIED = 1.5

/** How dangerous a spot is: crowding, enemies who can see it, and recent deaths near it. */
export function spawnDanger(map: GameMap, pos: Vec3, enemies: readonly Vec3[], recentDeaths: readonly Vec3[]): number {
  const crowd = (p: Vec3) => 1 / (1 + (distance(p, pos) / NEARBY) ** 2)
  let danger = 0
  for (const e of enemies) {
    const d = distance(e, pos)
    danger += crowd(e)
    if (d < OCCUPIED) danger += 100
    const from = add(pos, CHEST)
    if (!map.collision.raycast(from, sub(add(e, CHEST), from))) danger += 0.75 * (d < NEARBY * 3 ? 1 : 0.4)
  }
  for (const p of recentDeaths) danger += 0.4 * crowd(p)
  return danger
}

/** A random unoccupied point: used when a match starts. */
export function pickRandomSpawn(map: GameMap, others: readonly Vec3[], rand: () => number): SpawnPoint {
  const free = map.spawns.filter((s) => others.every((o) => distance(o, s.pos) >= OCCUPIED))
  if (free.length === 0) return pickSafeSpawn(map, others, [], rand)
  return free[Math.floor(rand() * free.length)]!
}

/** Respawn in a quiet part of the map. Picks among near-equal options so it can't be camped. */
export function pickSafeSpawn(
  map: GameMap, enemies: readonly Vec3[], recentDeaths: readonly Vec3[], rand: () => number,
): SpawnPoint {
  const ranked = map.spawns
    .map((spawn) => ({ spawn, danger: spawnDanger(map, spawn.pos, enemies, recentDeaths) }))
    .sort((a, b) => a.danger - b.danger)
  const best = ranked[0]!.danger
  const good = ranked.slice(0, 3).filter((r) => r.danger <= best * 1.25 + 0.05)
  return good[Math.floor(rand() * good.length)]!.spawn
}
