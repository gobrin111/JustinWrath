import type { GameEvent, Phase, Score } from '../sim/game.ts'
import { type SelfBlast, applySelfBlast, scheduleSelfBlast } from '../sim/blast.ts'
import type { GameMap } from '../sim/map.ts'
import { type Command, type PlayerState, eyeOf, stepPlayer } from '../sim/player.ts'
import { type Rules, type WeaponDef, TICK_RATE, ticks } from '../sim/rules.ts'
import { type Vec3, add, angleBetween, length, lerp, scale, sub, vec } from '../sim/vec.ts'
import { FixedStep } from './clock.ts'
import type { Connection } from './connection.ts'
import { type FlightEvent, FlightTracker, type VisibleProjectile } from './flights.ts'
import {
  type HostMessage, type RejectReason, type Snapshot, PROTOCOL_VERSION, decodeSnapshot, encodeCommands,
} from './protocol.ts'

const TICKS_PER_MS = TICK_RATE / 1000
/** Other players are drawn this far in the past, so there is always a newer snapshot to blend towards. */
const INTERPOLATION_TICKS = 6
const REDUNDANT_COMMANDS = 4
const MAX_PENDING = ticks(2)
const HOST_SILENCE_MS = 10_000

export type EndReason = RejectReason | 'closed' | 'host-timeout' | 'left' | 'map-error'

export type ClientEvent =
  | GameEvent
  | { type: 'ready'; id: number }
  | FlightEvent
  | { type: 'end'; reason: EndReason }

export interface Input { readonly buttons: number; readonly yaw: number; readonly pitch: number }

/** Everything needed to draw one frame. */
export interface View {
  self: PlayerState | null
  others: PlayerState[]
  projectiles: VisibleProjectile[]
  phase: Phase
  secondsLeft: number
}

/** One player's side of the game: sends input, predicts its own movement and smooths everyone else. */
export class ClientSession {
  id: number | null = null
  rules: Rules | null = null
  map: GameMap | null = null
  phase: Phase = 'waiting'
  winner: number | null = null
  scores: Score[] = []
  /** Smoothed round trip in milliseconds, including host processing. */
  rtt = 0
  /** Read on every tick. Assign new values, or once an object that stays up to date. */
  input: Input = { buttons: 0, yaw: 0, pitch: 0 }

  #conn: Connection
  #loadMap: (id: string) => GameMap | Promise<GameMap>
  #listeners = new Set<(event: ClientEvent) => void>()
  #clock = new FixedStep()
  #now = 0
  #ended = false
  #seq = 0
  #pending: { cmd: Command; sentAt: number }[] = []
  #snapshots: Snapshot[] = []
  #lastSnapshotAt: number | null = null
  #tickOffset: number | null = null
  #self: PlayerState | null = null
  #previousPos: Vec3 = vec()
  #steppedAt = 0
  /** Leftover prediction error, blended away so corrections don't pop. */
  #correction: Vec3 = vec()
  /** Our own rockets that the host has not confirmed going off yet. */
  #blasts: SelfBlast[] = []
  #flights = new FlightTracker((event) => this.#emit(event))

  constructor(conn: Connection, name: string, loadMap: (id: string) => GameMap | Promise<GameMap>) {
    this.#conn = conn
    this.#loadMap = loadMap
    conn.onReliable = (message) => this.#onMessage(message as HostMessage)
    conn.onUnreliable = (data) => this.#onSnapshot(data)
    conn.onClose = () => this.#end('closed')
    conn.sendReliable({ type: 'hello', version: PROTOCOL_VERSION, name })
  }

  /** Subscribe to events. Returns an unsubscribe function. */
  on(listener: (event: ClientEvent) => void): () => void {
    this.#listeners.add(listener)
    return () => this.#listeners.delete(listener)
  }

  leave(): void { this.#end('left') }

  update(now: number): void {
    if (this.#ended) return
    this.#now = now
    if (this.map) this.#clock.advance(now, (due) => this.#step(due))
    this.#flights.update(this.#viewTick(now), now * TICKS_PER_MS)
    if (this.#lastSnapshotAt !== null && now - this.#lastSnapshotAt > HOST_SILENCE_MS) this.#end('host-timeout')
  }

  /** Current state for rendering. Call once per frame. */
  view(now: number): View {
    const latest = this.#snapshots.at(-1)
    const base = { phase: this.phase, secondsLeft: (latest?.timer ?? 0) / TICK_RATE }
    if (!latest) return { self: null, others: [], projectiles: [], ...base }
    let self: PlayerState | null = null
    if (this.#self) {
      const t = Math.min(1, Math.max(0, (now - this.#steppedAt) * TICKS_PER_MS))
      self = { ...this.#self, pos: add(lerp(this.#previousPos, this.#self.pos, t), this.#correction) }
    }
    const at = this.#viewTick(now)
    return { self, others: this.#interpolate(at), projectiles: this.#flights.visible(at, now * TICKS_PER_MS), ...base }
  }

  #step(due: number): void {
    const { buttons, yaw, pitch } = this.input
    const cmd: Command = {
      seq: ++this.#seq, buttons,
      yaw: Math.fround(yaw), pitch: Math.fround(Math.max(-1.57, Math.min(1.57, pitch))),
      viewTick: this.#viewTick(this.#now),
    }
    this.#pending.push({ cmd, sentAt: this.#now })
    if (this.#pending.length > MAX_PENDING) this.#pending.shift()
    // Repeat recent commands, so a lost packet rarely loses input.
    this.#conn.sendUnreliable(encodeCommands(this.#pending.slice(-REDUNDANT_COMMANDS).map((p) => p.cmd)))

    this.#correction = scale(this.#correction, 0.85)
    if (!this.#self) return
    this.#previousPos = this.#self.pos
    this.#steppedAt = due
    const weapon = this.#predict(this.#self, cmd)
    if (weapon) {
      const { id, yaw, pitch } = this.#self
      const flight = this.#flights.fireLocal(this.map!.collision, weapon, id, cmd.seq, eyeOf(this.#self), yaw, pitch, due * TICKS_PER_MS)
      const blast = scheduleSelfBlast(flight, this.#self)
      if (blast) this.#blasts.push(blast)
    }
  }

  #predict(p: PlayerState, cmd: Command): WeaponDef | null {
    const { collision } = this.map!
    const frozen = this.#snapshots.at(-1)?.phase === 'ended'
    for (const b of this.#blasts) {
      if (!frozen && b.dueSeq === cmd.seq && b.life === p.life) applySelfBlast(p, b.pos, b.weapon, collision)
    }
    return stepPlayer(p, cmd, { collision, rules: this.rules!, frozen })
  }

  #onSnapshot(data: ArrayBuffer): void {
    if (this.#ended || !this.rules || !this.map) return
    const snap = decodeSnapshot(data, this.rules)
    const latest = this.#snapshots.at(-1)
    if (!snap || (latest && snap.tick <= latest.tick)) return
    this.#snapshots.push(snap)
    while (this.#snapshots.length > TICK_RATE / 2) this.#snapshots.shift()
    this.#lastSnapshotAt = this.#now

    const offset = snap.tick - this.#now * TICKS_PER_MS
    if (this.#tickOffset === null || Math.abs(offset - this.#tickOffset) > TICK_RATE / 2) this.#tickOffset = offset
    else this.#tickOffset += (offset - this.#tickOffset) * 0.1

    const acked = this.#pending.find((p) => p.cmd.seq === snap.ack)
    if (acked) {
      const sample = this.#now - acked.sentAt
      this.rtt = this.rtt === 0 ? sample : this.rtt + (sample - this.rtt) * 0.1
    }
    this.#pending = this.#pending.filter((p) => p.cmd.seq > snap.ack)
    // Drop blasts the host has already applied, and rockets that hit someone on the way.
    this.#blasts = this.#blasts.filter((b) => b.dueSeq > snap.ack &&
      !snap.impacts.some((i) => i.shooter === this.id && i.seq === b.seq))
    this.#reconcile(snap)
    // Snapshots repeat recent shots; those up to the previous snapshot have been handled already.
    this.#flights.receive(this.map.collision, this.rules, snap, latest?.tick ?? 0, this.id!)
  }

  /** Take the host's word for our state, then replay the input it hasn't seen yet. */
  #reconcile(snap: Snapshot): void {
    const truth = snap.players.find((p) => p.id === this.id)
    if (!truth) { this.#self = null; return }
    const before = this.#self
    const next = structuredClone(truth)
    for (const { cmd } of this.#pending) this.#predict(next, cmd)
    this.#self = next
    const error = before ? sub(before.pos, next.pos) : vec()
    if (before && before.life === next.life && length(error) < 3) {
      this.#correction = add(this.#correction, error)
      this.#previousPos = sub(this.#previousPos, error)
    } else {
      this.#correction = vec()
      this.#previousPos = next.pos
    }
  }

  #viewTick(now: number): number {
    return Math.max(0, now * TICKS_PER_MS + (this.#tickOffset ?? 0) - INTERPOLATION_TICKS)
  }

  #interpolate(at: number): PlayerState[] {
    let i = this.#snapshots.findIndex((s) => s.tick >= at)
    if (i === -1) i = this.#snapshots.length - 1
    const b = this.#snapshots[i]!
    const a = this.#snapshots[Math.max(0, i - 1)]!
    const t = b.tick > a.tick ? Math.min(1, Math.max(0, (at - a.tick) / (b.tick - a.tick))) : 1
    return b.players.filter((p) => p.id !== this.id).map((p) => {
      const from = a.players.find((o) => o.id === p.id)
      if (!from || from.life !== p.life) return p
      return {
        ...p, pos: lerp(from.pos, p.pos, t),
        yaw: from.yaw + angleBetween(from.yaw, p.yaw) * t, pitch: from.pitch + (p.pitch - from.pitch) * t,
      }
    })
  }

  #onMessage(message: HostMessage): void {
    if (this.#ended) return
    switch (message.type) {
      case 'welcome': void this.#join(message.id, message.mapId, message.rules); return
      case 'reject': this.#end(message.reason); return
      case 'state':
        this.phase = message.phase
        this.winner = message.winner
        this.scores = message.scores
        return
      case 'phase': this.phase = message.phase; this.winner = message.winner; this.#flights.clear(); break
      case 'scores': this.scores = message.scores; break
    }
    this.#emit(message)
  }

  async #join(id: number, mapId: string, rules: Rules): Promise<void> {
    let map: GameMap
    try {
      map = await this.#loadMap(mapId)
    } catch (e) {
      console.error(`Could not load map "${mapId}"`, e)
      return this.#end('map-error')
    }
    if (this.#ended) return
    this.id = id
    this.rules = rules
    this.map = map
    this.#lastSnapshotAt = this.#now
    this.#conn.sendReliable({ type: 'ready' })
    this.#emit({ type: 'ready', id })
  }

  #end(reason: EndReason): void {
    if (this.#ended) return
    this.#ended = true
    this.#conn.close()
    this.#emit({ type: 'end', reason })
  }

  #emit(event: ClientEvent): void { for (const l of [...this.#listeners]) l(event) }
}
