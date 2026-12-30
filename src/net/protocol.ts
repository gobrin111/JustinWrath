import type { GameEvent, Impact, Phase, Score, Shot } from '../sim/game.ts'
import type { Command, PlayerState } from '../sim/player.ts'
import type { HeliState } from '../sim/heli.ts'
import { type Rules, arsenal } from '../sim/rules.ts'
import type { Quat, Vec3 } from '../sim/vec.ts'

/** Bump on any incompatible change: mismatched builds are refused on join. */
export const PROTOCOL_VERSION = 7

export type ClientMessage = { type: 'hello'; version: number; name: string } | { type: 'ready' }
export type RejectReason = 'full' | 'version' | 'timeout'
export type HostMessage =
  | { type: 'welcome'; id: number; mapId: string; rules: Rules }
  | { type: 'reject'; reason: RejectReason }
  | { type: 'state'; phase: Phase; winner: number | null; scores: Score[] }
  | GameEvent

export interface Snapshot {
  tick: number
  /** Last command the host ran for the receiving player. */
  ack: number
  phase: Phase
  timer: number
  players: PlayerState[]
  helis: HeliState[]
  /** Which health packs are there to be taken, in the map's order. */
  packs: boolean[]
  shots: readonly Shot[]
  impacts: readonly Impact[]
}

const PHASES: readonly Phase[] = ['waiting', 'playing', 'ended']
const ACK_OFFSET = 4
const COMMAND_BYTES = 22
const MAX_COMMANDS = 16

class Writer {
  #view = new DataView(new ArrayBuffer(1024))
  #at = 0
  #need(n: number): number {
    if (this.#at + n > this.#view.byteLength) {
      const bigger = new Uint8Array(this.#view.byteLength * 2)
      bigger.set(new Uint8Array(this.#view.buffer))
      this.#view = new DataView(bigger.buffer)
    }
    const at = this.#at
    this.#at += n
    return at
  }
  u8(v: number): void { const at = this.#need(1); this.#view.setUint8(at, v) }
  u16(v: number): void { const at = this.#need(2); this.#view.setUint16(at, v) }
  u32(v: number): void { const at = this.#need(4); this.#view.setUint32(at, v) }
  f32(v: number): void { const at = this.#need(4); this.#view.setFloat32(at, v) }
  f64(v: number): void { const at = this.#need(8); this.#view.setFloat64(at, v) }
  vec(v: Vec3): void { this.f32(v.x); this.f32(v.y); this.f32(v.z) }
  quat(q: Quat): void { this.f32(q.x); this.f32(q.y); this.f32(q.z); this.f32(q.w) }
  finish(): ArrayBuffer { return this.#view.buffer.slice(0, this.#at) as ArrayBuffer }
}

/** Reads throw a RangeError past the end, so truncated packets are rejected by the caller. */
class Reader {
  #view: DataView
  #at = 0
  constructor(data: ArrayBuffer) { this.#view = new DataView(data) }
  u8(): number { return this.#view.getUint8(this.#at++) }
  u16(): number { const v = this.#view.getUint16(this.#at); this.#at += 2; return v }
  u32(): number { const v = this.#view.getUint32(this.#at); this.#at += 4; return v }
  f32(): number { const v = this.#view.getFloat32(this.#at); this.#at += 4; return v }
  f64(): number { const v = this.#view.getFloat64(this.#at); this.#at += 8; return v }
  quat(): Quat { return { x: this.f32(), y: this.f32(), z: this.f32(), w: this.f32() } }
  vec(): Vec3 { return { x: this.f32(), y: this.f32(), z: this.f32() } }
}

export function encodeCommands(commands: readonly Command[]): ArrayBuffer {
  const w = new Writer()
  w.u8(commands.length)
  for (const c of commands) {
    w.u32(c.seq); w.u16(c.buttons); w.f32(c.yaw); w.f32(c.pitch); w.f64(c.viewTick)
  }
  return w.finish()
}

/** Returns null for anything malformed: this data comes from other people's machines. */
export function decodeCommands(data: ArrayBuffer): Command[] | null {
  if (data.byteLength < 1) return null
  const r = new Reader(data)
  const count = r.u8()
  if (count > MAX_COMMANDS || data.byteLength !== 1 + count * COMMAND_BYTES) return null
  const commands: Command[] = []
  for (let i = 0; i < count; i++) {
    const c = { seq: r.u32(), buttons: r.u16(), yaw: r.f32(), pitch: r.f32(), viewTick: r.f64() }
    if (!Number.isFinite(c.yaw) || !Number.isFinite(c.viewTick) || !(Math.abs(c.pitch) <= 1.58)) return null
    commands.push(c)
  }
  return commands
}

const weaponIds = (rules: Rules): string[] => arsenal(rules).map((w) => w.id)

export function encodeSnapshot(s: Snapshot, rules: Rules): ArrayBuffer {
  const ids = weaponIds(rules)
  const w = new Writer()
  w.u32(s.tick); w.u32(s.ack); w.u8(PHASES.indexOf(s.phase)); w.u32(s.timer)
  w.u8(s.players.length)
  for (const p of s.players) {
    w.u8(p.id)
    w.u8(+p.alive | (+p.onGround << 1) | (+p.crouched << 2) | (+p.jumpHeld << 3) | (+p.triggerHeld << 4) | (p.seat << 5) | (+p.guarding << 6))
    w.u8(p.life); w.vec(p.pos); w.vec(p.vel); w.f32(p.yaw); w.f32(p.pitch)
    w.u16(p.health); w.u8(p.tier); w.u8(p.ammo)
    rules.ladder.forEach((weapon, i) => w.u8(p.stowed[i] ?? weapon.magazine))
    w.u16(p.cooldown); w.u16(p.reload); w.u16(p.protection); w.u8(p.vehicle)
  }
  w.u8(s.helis.length)
  for (const h of s.helis) {
    w.u8(h.id); w.u8(+h.alive | (+h.onGround << 1)); w.u8(h.life)
    w.vec(h.pos); w.vec(h.vel); w.quat(h.rot); w.vec(h.spin); w.f32(h.lift); w.u16(h.health)
    for (const v of [...h.crew, ...h.ammo]) w.u8(v)
  }
  w.u8(s.packs.length)
  for (const ready of s.packs) w.u8(+ready)
  w.u8(Math.min(255, s.shots.length))
  for (const x of s.shots.slice(0, 255)) {
    w.u32(x.tick); w.u8(x.shooter); w.u32(x.seq); w.u8(ids.indexOf(x.weapon)); w.f32(x.lag)
    w.vec(x.origin); w.f32(x.yaw); w.f32(x.pitch)
  }
  w.u8(Math.min(255, s.impacts.length))
  for (const x of s.impacts.slice(0, 255)) {
    w.u32(x.tick); w.u8(x.shooter); w.u32(x.seq); w.f32(x.age); w.u8(x.target); w.u8(+x.deflected)
  }
  return w.finish()
}

/** Snapshots differ between players only in their ack, so encode once and stamp a copy for each. */
export function withAck(snapshot: ArrayBuffer, ack: number): ArrayBuffer {
  const copy = snapshot.slice(0)
  new DataView(copy).setUint32(ACK_OFFSET, ack)
  return copy
}

export function decodeSnapshot(data: ArrayBuffer, rules: Rules): Snapshot | null {
  const ids = weaponIds(rules)
  const list = <T>(r: Reader, read: () => T): T[] => Array.from({ length: r.u8() }, read)
  try {
    const r = new Reader(data)
    return {
      tick: r.u32(), ack: r.u32(), phase: PHASES[r.u8()] ?? 'waiting', timer: r.u32(),
      players: list(r, () => {
        const id = r.u8()
        const flags = r.u8()
        return {
          id, life: r.u8(), pos: r.vec(), vel: r.vec(), yaw: r.f32(), pitch: r.f32(),
          health: r.u16(), tier: r.u8(), ammo: r.u8(), stowed: rules.ladder.map(() => r.u8()),
          cooldown: r.u16(), reload: r.u16(), protection: r.u16(), vehicle: r.u8(),
          alive: !!(flags & 1), onGround: !!(flags & 2), crouched: !!(flags & 4),
          jumpHeld: !!(flags & 8), triggerHeld: !!(flags & 16), seat: (flags >> 5) & 1, guarding: !!(flags & 64),
        }
      }),
      helis: list(r, () => {
        const id = r.u8()
        const flags = r.u8()
        return {
          id, alive: !!(flags & 1), onGround: !!(flags & 2), life: r.u8(), pos: r.vec(), vel: r.vec(), rot: r.quat(), spin: r.vec(),
          lift: r.f32(), health: r.u16(), crew: [r.u8(), r.u8()], ammo: [r.u8(), r.u8()],
        }
      }),
      packs: list(r, () => r.u8() === 1),
      shots: list(r, () => ({
        tick: r.u32(), shooter: r.u8(), seq: r.u32(), weapon: ids[r.u8()] ?? '', lag: r.f32(),
        origin: r.vec(), yaw: r.f32(), pitch: r.f32(),
      })),
      impacts: list(r, () => ({ tick: r.u32(), shooter: r.u8(), seq: r.u32(), age: r.f32(), target: r.u8(), deflected: r.u8() === 1 })),
    }
  } catch (e) {
    if (e instanceof RangeError) return null
    throw e
  }
}
