import type { GameMap } from '../sim/map.ts'
import { MALL } from './mall.ts'
import { RESTAURANT } from './restaurant.ts'
import { SANDBOX } from './sandbox.ts'

/** Every map the host can pick, in menu order. */
export const MAPS: readonly { name: string; map: GameMap }[] = [
  { name: 'Dragon Mall', map: MALL },
  { name: 'Sushi Restaurant', map: RESTAURANT },
  { name: 'Sandbox (helicopters)', map: SANDBOX },
]

export function mapById(id: string): GameMap {
  const found = MAPS.find((m) => m.map.id === id)
  if (!found) throw new Error(`Unknown map "${id}"`)
  return found.map
}
