import { Game, type GameEvent } from '../sim/game.ts'
import type { GameMap } from '../sim/map.ts'
import { DEFAULT_RULES, type Rules, ticks } from '../sim/rules.ts'
import { FixedStep } from './clock.ts'
import type { Connection } from './connection.ts'
import {
  type HostMessage, type RejectReason, PROTOCOL_VERSION, decodeCommands, encodeSnapshot, withAck,
} from './protocol.ts'

const SNAPSHOT_EVERY = 2
const SILENCE_LIMIT = ticks(10)
/** Ids above this belong to helicopters. */
const MAX_ID = 200
const JOIN_LIMIT = ticks(60)

interface Client {
  id: number
  conn: Connection
  name: string
  stage: 'new' | 'loading' | 'playing'
  heard: number
}

/** Runs the authoritative game and serves it to every connected player, including the host's own. */
export class HostSession {
  readonly game: Game
  #clients = new Map<number, Client>()
  #clock = new FixedStep()
  #nextId = 1

  constructor(map: GameMap, rules: Rules = DEFAULT_RULES) {
    this.game = new Game(map, rules)
  }

  accept(conn: Connection): void {
    const client: Client = { id: this.#allocateId(), conn, name: '', stage: 'new', heard: this.game.tick }
    this.#clients.set(client.id, client)
    conn.onReliable = (message) => this.#onMessage(client, message)
    conn.onUnreliable = (data) => this.#onCommands(client, data)
    conn.onClose = () => this.#remove(client)
  }

  update(now: number): void { this.#clock.advance(now, () => this.#step()) }

  close(): void {
    for (const c of [...this.#clients.values()]) this.#drop(c)
  }

  #step(): void {
    this.game.step()
    this.#flushEvents()
    if (this.game.tick % SNAPSHOT_EVERY === 0) this.#sendSnapshots()
    for (const c of [...this.#clients.values()]) {
      const limit = c.stage === 'playing' ? SILENCE_LIMIT : JOIN_LIMIT
      if (this.game.tick - c.heard > limit) this.#reject(c, 'timeout')
    }
  }

  #onMessage(c: Client, raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return
    const message = raw as Record<string, unknown>
    if (message.type === 'hello' && c.stage === 'new') {
      if (message.version !== PROTOCOL_VERSION) return this.#reject(c, 'version')
      const taken = [...this.#clients.values()].filter((o) => o.stage !== 'new').length
      if (taken >= this.game.rules.maxPlayers) return this.#reject(c, 'full')
      c.name = cleanName(message.name) || `Player ${c.id}`
      c.stage = 'loading'
      this.#send(c, { type: 'welcome', id: c.id, mapId: this.game.map.id, rules: this.game.rules })
    } else if (message.type === 'ready' && c.stage === 'loading') {
      c.stage = 'playing'
      c.heard = this.game.tick
      this.game.addPlayer(c.id, c.name)
      const { phase, winner, scores } = this.game
      this.#send(c, { type: 'state', phase, winner, scores })
    }
  }

  #onCommands(c: Client, data: ArrayBuffer): void {
    if (c.stage !== 'playing') return
    const commands = decodeCommands(data)
    if (!commands) return
    c.heard = this.game.tick
    for (const cmd of commands) this.game.queueCommand(c.id, cmd)
  }

  #flushEvents(): void {
    for (const event of this.game.takeEvents()) {
      for (const c of this.#clients.values()) {
        if (c.stage === 'playing' && concerns(event, c.id)) this.#send(c, event)
      }
    }
  }

  #sendSnapshots(): void {
    const { tick, phase, timer, players, helis, packs, shots, impacts, rules } = this.game
    const data = encodeSnapshot(
      { tick, ack: 0, phase, timer, players, helis, packs, shots, impacts }, rules,
    )
    for (const c of this.#clients.values()) {
      if (c.stage === 'playing') c.conn.sendUnreliable(withAck(data, this.game.lastSeq(c.id)))
    }
  }

  #send(c: Client, message: HostMessage): void { c.conn.sendReliable(message) }

  #reject(c: Client, reason: RejectReason): void {
    this.#send(c, { type: 'reject', reason })
    // Leave time for the message to go out; the client normally closes first.
    this.#remove(c)
    setTimeout(() => c.conn.close(), 1000)
  }

  #drop(c: Client): void {
    this.#remove(c)
    c.conn.close()
  }

  #remove(c: Client): void {
    if (!this.#clients.delete(c.id)) return
    c.conn.onReliable = c.conn.onUnreliable = c.conn.onClose = () => {}
    this.game.removePlayer(c.id)
  }

  #allocateId(): number {
    if (this.#clients.size >= MAX_ID) throw new Error('Too many connections')
    while (this.#clients.has(this.#nextId)) this.#nextId = (this.#nextId % MAX_ID) + 1
    const id = this.#nextId
    this.#nextId = (id % MAX_ID) + 1
    return id
  }
}

const concerns = (e: GameEvent, id: number): boolean => e.type !== 'hit' || e.attacker === id || e.target === id

const cleanName = (name: unknown): string =>
  typeof name === 'string' ? [...name.slice(0, 200).replace(/\p{C}/gu, '').trim()].slice(0, 20).join('') : ''
