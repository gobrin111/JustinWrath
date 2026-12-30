import type { PeerOptions } from 'peerjs'
import { ClientSession } from './net/client.ts'
import { startTicker } from './net/clock.ts'
import { createLoopback } from './net/connection.ts'
import { HostSession } from './net/host.ts'
import { connectToRoom, normalizeCode, openRoom } from './net/webrtc.ts'
import type { GameMap } from './sim/map.ts'
import { DEFAULT_RULES, type Rules } from './sim/rules.ts'

export interface Match {
  code: string
  /** Send friends here to join. */
  link: string
  client: ClientSession
  leave(): void
}

interface NetOptions {
  /** PeerJS settings, such as a private broker or extra TURN servers. */
  peer?: PeerOptions
}

/** Host a match in this browser and play in it. */
export async function createMatch(
  options: { name: string; map: GameMap; rules?: Rules } & NetOptions,
): Promise<Match> {
  const host = new HostSession(options.map, options.rules ?? DEFAULT_RULES)
  const room = await openRoom((conn) => host.accept(conn), options.peer)
  const [mine, theirs] = createLoopback()
  host.accept(theirs)
  const client = new ClientSession(mine, options.name, () => options.map)
  return run(room.code, client, (now) => host.update(now), () => { host.close(); room.close() })
}

/** Join someone else's match. Rejects with a RoomError if the room can't be reached. */
export async function joinMatch(
  options: { name: string; code: string; loadMap: (id: string) => GameMap | Promise<GameMap> } & NetOptions,
): Promise<Match> {
  const code = normalizeCode(options.code)
  const client = new ClientSession(await connectToRoom(code, options.peer), options.name, options.loadMap)
  return run(code, client)
}

function run(code: string, client: ClientSession, update?: (now: number) => void, cleanUp?: () => void): Match {
  const stopTicker = startTicker(() => {
    const now = performance.now()
    update?.(now)
    client.update(now)
  })
  const leave = () => client.leave()
  addEventListener('pagehide', leave)
  client.on((event) => {
    if (event.type !== 'end') return
    removeEventListener('pagehide', leave)
    stopTicker()
    cleanUp?.()
  })
  return { code, link: roomLink(code), client, leave }
}

export const roomLink = (code: string): string => `${location.origin}${location.pathname}${location.search}#room=${code}`
export const roomFromUrl = (): string | null => new URLSearchParams(location.hash.slice(1)).get('room')

export { RoomError } from './net/webrtc.ts'
export type { ClientEvent, ClientSession, EndReason, Input, View } from './net/client.ts'
export type { FlightEvent, VisibleProjectile } from './net/flights.ts'
export { type Box, type Prism, SolidWorld, type CollisionWorld, type Hit } from './sim/collision.ts'
export type { Phase, Score } from './sim/game.ts'
export type { GameMap, SpawnPoint } from './sim/map.ts'
export { Button, type PlayerState, eyeOf, heightOf, weaponOf } from './sim/player.ts'
export { DEFAULT_RULES, type Rules, type WeaponDef, ticks } from './sim/rules.ts'
export type { HeliState } from './sim/heli.ts'
export { type Vec3, lookDir, vec } from './sim/vec.ts'
