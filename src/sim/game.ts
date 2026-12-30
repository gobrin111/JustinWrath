import { type SelfBlast, applySelfBlast, blastPosition, scheduleSelfBlast } from './blast.ts'
import {
  type Craft, FIRST_HELI_ID, GUNNER, type HeliState, NO_PILOT, aimOf, blastGap, createHeli, isHeliId, leaveSeat, openSeat,
  ride, stepHeli, stepOut, takeSeat,
} from './heli.ts'
import { type GameMap, type SpawnPoint, validateMap } from './map.ts'
import {
  Button, type Command, type PlayerState, createPlayer, equipTier, eyeOf, heightOf, stepPlayer, weaponOf,
} from './player.ts'
import { type Rules, type WeaponDef, ticks } from './rules.ts'
import { DEFLECTED, type Flight, type Target, launch, sweepTargets } from './projectiles.ts'
import { pickRandomSpawn, pickSafeSpawn } from './spawning.ts'
import { type Vec3, add, angleBetween, distance, fround, lerp, mixQuat, sub, vec } from './vec.ts'

export type Phase = 'waiting' | 'playing' | 'ended'

/** A launch, sent once. Peers work out the whole flight from it. */
export interface Shot {
  tick: number
  shooter: number
  seq: number
  weapon: string
  /** Ticks it had already flown on the host at `tick`, to make up for the shooter's delay. */
  lag: number
  origin: Vec3
  yaw: number
  pitch: number
}
/** A projectile hitting a player, `age` ticks into its flight. Peers work out wall hits themselves. */
export interface Impact { tick: number; shooter: number; seq: number; age: number; target: number; /** Turned away by the target's blade. */ deflected: boolean }
export interface Score { id: number; name: string; kills: number; deaths: number; tier: number; /** Kills with the current weapon. */ progress: number }

/** Best first. */
export const ranking = (scores: readonly Score[], { freeWeapons }: Rules): Score[] => [...scores].sort((a, b) =>
  (freeWeapons ? 0 : b.tier - a.tier || b.progress - a.progress) || b.kills - a.kills || a.deaths - b.deaths)

export type GameEvent =
  | { type: 'spawn'; id: number; pos: Vec3 }
  | { type: 'hit'; attacker: number; target: number; damage: number; headshot: boolean; splash: boolean }
  | { type: 'kill'; killer: number | null; victim: number; weapon: string | null; headshot: boolean }
  | { type: 'tier'; id: number; tier: number; weapon: string }
  | { type: 'heal'; id: number; pos: Vec3 }
  | { type: 'wreck'; heli: number; pos: Vec3 }
  | { type: 'phase'; phase: Phase; winner: number | null }
  | { type: 'scores'; scores: Score[] }

interface HistoryEntry { tick: number; pos: Vec3; yaw: number; pitch: number; crouched: boolean; life: number; alive: boolean }

interface Entry {
  state: PlayerState
  name: string
  kills: number
  deaths: number
  tierKills: number
  queue: Command[]
  lastSeq: number
  /** Commands this player may run now. Refills in real time, so sending faster does not move you faster. */
  budget: number
  idleTicks: number
  respawnIn: number
  sinceDamage: number
  regen: number
  history: HistoryEntry[]
  useHeld: boolean
  /** Their own rockets that are about to go off, in their own command time. */
  blasts: SelfBlast[]
}

interface HeliEntry {
  state: HeliState
  home: SpawnPoint
  respawnIn: number
  emptyFor: number
  sinceDamage: number
  /** Whoever hit it last gets the credit if it then crashes. */
  lastHit: { attacker: number; weapon: WeaponDef; tick: number } | null
  history: { tick: number; life: number; alive: boolean; pos: Vec3; rot: HeliState['rot'] }[]
}

/** How close your feet must be to a health pack, sideways and up or down. */
const PACK_REACH = 0.95
const PACK_HEIGHT = 1.2
const CRASH_CREDIT = ticks(10)
const HELI_REGEN_DELAY = ticks(8)
const MAX_REWIND = ticks(0.3)
const MAX_BUDGET = ticks(0.25)
const IDLE_AFTER = ticks(0.25)
const MAX_QUEUE = 60
/** How long shots and impacts are repeated in snapshots, so that lost packets don't lose them. */
const RESEND = 12
const DEATH_MEMORY = ticks(6)

/** The authoritative match. It knows nothing about networking or rendering. */
export class Game {
  readonly map: GameMap
  readonly rules: Rules
  tick = 0
  phase: Phase = 'waiting'
  winner: number | null = null
  /** Ticks left in the match or intermission. */
  timer = 0

  #players = new Map<number, Entry>()
  #helis: HeliEntry[] = []
  /** Ticks until each health pack is back. */
  #packs: number[] = []
  #flights: Flight[] = []
  #deflections = 0
  #deaths: { tick: number; pos: Vec3 }[] = []
  #events: GameEvent[] = []
  #shots: Shot[] = []
  #impacts: Impact[] = []
  #scoresDirty = false
  #rand: () => number

  constructor(map: GameMap, rules: Rules, rand: () => number = Math.random) {
    validateMap(map)
    if (rules.ladder.length === 0) throw new Error('The weapon ladder is empty')
    this.map = map
    this.rules = rules
    this.#rand = rand
    this.#packs = (map.healthPacks ?? []).map(() => 0)
    this.#helis = (map.helis ?? []).map((home, i) => ({
      state: createHeli(FIRST_HELI_ID + i, home, rules.heli), home, respawnIn: 0, emptyFor: 0, sinceDamage: 0, lastHit: null, history: [],
    }))
  }

  get players(): PlayerState[] { return [...this.#players.values()].map((e) => e.state) }
  get helis(): HeliState[] { return this.#helis.map((h) => h.state) }
  /** Which of the map's health packs can be picked up. */
  get packs(): boolean[] { return this.#packs.map((left) => left === 0) }
  get flights(): readonly Flight[] { return this.#flights }
  /** Launches and player hits from the last few ticks. */
  get shots(): readonly Shot[] { return this.#shots }
  get impacts(): readonly Impact[] { return this.#impacts }
  get scores(): Score[] {
    return [...this.#players.values()].map((e) => ({
      id: e.state.id, name: e.name, kills: e.kills, deaths: e.deaths, tier: e.state.tier, progress: e.tierKills,
    }))
  }
  player(id: number): PlayerState | undefined { return this.#players.get(id)?.state }
  lastSeq(id: number): number { return this.#players.get(id)?.lastSeq ?? 0 }

  takeEvents(): GameEvent[] { return this.#events.splice(0) }

  addPlayer(id: number, name: string): void {
    if (this.#players.has(id)) throw new Error(`Player ${id} already exists`)
    const entry: Entry = {
      state: createPlayer(id), name, kills: 0, deaths: 0, tierKills: 0, queue: [], lastSeq: 0,
      budget: MAX_BUDGET, idleTicks: 0, respawnIn: 0, sinceDamage: 0, regen: 0, history: [], blasts: [], useHeld: false,
    }
    // Late joiners start level with whoever is in last place.
    const others = this.players
    if (this.phase === 'playing' && others.length && !this.rules.freeWeapons) entry.state.tier = Math.min(...others.map((p) => p.tier))
    this.#players.set(id, entry)
    this.#scoresDirty = true
    this.#spawn(entry, true)
    if (this.phase === 'waiting' && this.#players.size >= 2) this.#startMatch()
  }

  removePlayer(id: number): void {
    const leaving = this.#players.get(id)
    if (!leaving) return
    this.#vacate(leaving.state)
    this.#players.delete(id)
    this.#flights = this.#flights.filter((f) => f.shooter !== id)
    this.#scoresDirty = true
    if (this.phase === 'playing' && this.#players.size < 2) this.#setPhase('waiting')
  }

  queueCommand(id: number, cmd: Command): void {
    const e = this.#players.get(id)
    if (!e || cmd.seq <= (e.queue.at(-1)?.seq ?? e.lastSeq)) return
    e.queue.push(cmd)
    if (e.queue.length > MAX_QUEUE) e.queue.shift()
  }

  step(): void {
    this.tick++
    this.#stepPhase()
    for (const e of this.#players.values()) this.#runCommands(e)
    for (const h of this.#helis) this.#stepHeliUpkeep(h)
    this.#stepFlights()
    this.#stepPacks()
    for (const e of this.#players.values()) this.#upkeep(e)
    this.#deaths = this.#deaths.filter((d) => this.tick - d.tick < DEATH_MEMORY)
    this.#shots = this.#shots.filter((x) => this.tick - x.tick < RESEND)
    this.#impacts = this.#impacts.filter((x) => this.tick - x.tick < RESEND)
    if (this.#scoresDirty) {
      this.#scoresDirty = false
      this.#events.push({ type: 'scores', scores: this.scores })
    }
  }

  #stepPhase(): void {
    if (this.phase === 'waiting' || --this.timer > 0) return
    if (this.phase === 'playing') {
      const [leader] = ranking(this.scores, this.rules)
      this.#setPhase('ended', leader?.id ?? null)
    } else if (this.#players.size >= 2) {
      this.#startMatch()
    } else {
      this.#setPhase('waiting')
    }
  }

  #setPhase(phase: Phase, winner: number | null = null): void {
    this.phase = phase
    this.winner = winner
    this.timer = phase === 'playing' ? this.rules.timeLimit : phase === 'ended' ? this.rules.intermission : 0
    this.#events.push({ type: 'phase', phase, winner })
  }

  #startMatch(): void {
    this.#flights = []
    this.#deaths = []
    this.#packs.fill(0)
    this.#setPhase('playing')
    const all = [...this.#players.values()]
    for (const h of this.#helis) this.#resetHeli(h)
    for (const e of all) {
      this.#vacate(e.state)
      e.kills = e.deaths = e.tierKills = 0
      if (!this.rules.freeWeapons) e.state.tier = 0
      e.state.alive = false
    }
    for (const e of all) this.#spawn(e, true)
    this.#scoresDirty = true
  }

  #spawn(e: Entry, random: boolean): void {
    const p = e.state
    const others = this.players.filter((o) => o.id !== p.id && o.alive).map((o) => o.pos)
    const point = random
      ? pickRandomSpawn(this.map, others, this.#rand)
      : pickSafeSpawn(this.map, others, this.#deaths.map((d) => d.pos), this.#rand)
    const { tier, life } = p
    Object.assign(p, createPlayer(p.id), {
      pos: fround(point.pos), yaw: Math.fround(point.yaw), alive: true,
      health: this.rules.maxHealth, protection: this.rules.spawnProtection, life: (life + 1) & 255,
    })
    equipTier(p, tier, this.rules)
    e.regen = 0
    e.sinceDamage = 0
    e.blasts = []
    this.#events.push({ type: 'spawn', id: p.id, pos: p.pos })
  }

  #runCommands(e: Entry): void {
    // Slightly over real time, so a client whose clock runs fast does not build up a backlog.
    e.budget = Math.min(MAX_BUDGET, e.budget + 1.02)
    let ran = false
    while (e.queue.length && e.budget >= 1) {
      const cmd = e.queue.shift()!
      e.budget--
      e.lastSeq = cmd.seq
      this.#runCommand(e, cmd)
      ran = true
    }
    e.idleTicks = ran ? 0 : e.idleTicks + 1
    // A stalled connection must not leave a player hanging in the air or protected forever.
    if (e.idleTicks > IDLE_AFTER) {
      e.budget = Math.max(0, e.budget - 1)
      const { yaw, pitch } = e.state
      this.#runCommand(e, { seq: e.lastSeq, buttons: 0, yaw, pitch, viewTick: this.tick })
    }
  }

  #runCommand(e: Entry, cmd: Command): void {
    const p = e.state
    const frozen = this.phase === 'ended'
    if (!frozen) this.#selfBlasts(e, cmd.seq)
    if (!frozen) this.#board(e, cmd.buttons)
    const { tier } = p
    const context = { collision: this.map.collision, rules: this.rules, frozen, flight: this.map.flight }
    const heli = this.#heli(p.vehicle)
    let fired: WeaponDef | null
    if (heli) {
      const result = ride(p, heli.state, cmd, context)
      fired = result.fired
      if (fired) this.#fire(e, fired, cmd)
      if (result.crash > 0) this.#damageHeli(heli, result.crash, null, null, false)
    } else {
      fired = stepPlayer(p, cmd, context)
      if (fired) this.#fire(e, fired, cmd)
    }
    if (p.tier !== tier) this.#scoresDirty = true
    if (p.alive && p.pos.y < this.map.killY) this.#kill(p.id, null, null, false)
  }

  /**
   * The shooter fired at enemies as they appeared at viewTick, so that is when the shot launches.
   * It then catches up to the present past the enemies' remembered positions. From there on it flies
   * in real time, so what the shooter saw is what happens, and everyone can still see it and dodge.
   */
  #fire(e: Entry, weapon: WeaponDef, cmd: Command): void {
    const p = e.state
    const at = Math.min(this.tick, Math.max(cmd.viewTick, this.tick - MAX_REWIND))
    const heli = this.#heli(p.vehicle)
    // A pilot flies in the present; a gunner sees their own helicopter as late as everything else.
    const craft = heli && p.seat === GUNNER ? this.#craftAt(heli, at) ?? heli.state : heli?.state ?? null
    const aim = aimOf(p, craft)
    const f = launch(this.map.collision, weapon, p.id, cmd.seq, aim.origin, aim.yaw, aim.pitch, at)
    const lag = this.tick - at
    const own = scheduleSelfBlast(f, p)
    if (own) e.blasts.push(own)
    this.#shots.push({
      tick: this.tick, shooter: p.id, seq: cmd.seq, weapon: weapon.id, lag, origin: f.origin, yaw: aim.yaw, pitch: aim.pitch,
    })
    while (f.age < lag) {
      const next = Math.min(f.age + 1, lag)
      if (this.#fly(f, next, this.#rewound(p.id, at + next))) return
    }
    this.#flights.push(f)
  }

  #selfBlasts(e: Entry, seq: number): void {
    const due = e.blasts.filter((b) => b.dueSeq <= seq)
    if (!due.length) return
    e.blasts = e.blasts.filter((b) => b.dueSeq > seq)
    for (const b of due) this.#selfBlast(e, b.pos, b.weapon)
  }

  #selfBlast(e: Entry, pos: Vec3, weapon: WeaponDef): void {
    const damage = applySelfBlast(e.state, pos, weapon, this.map.collision)
    if (damage > 0) this.#damage(e.state.id, damage, e.state.id, weapon, false, true)
  }

  #heli(id: number): HeliEntry | undefined { return this.#helis.find((h) => h.state.id === id) }

  /** Getting in and out, and changing seats. */
  #board(e: Entry, buttons: number): void {
    const p = e.state
    const use = (buttons & Button.Use) !== 0
    const pressed = use && !e.useHeld
    e.useHeld = use
    if (!p.alive) return
    const mine = this.#heli(p.vehicle)
    if (mine) {
      const seat = buttons & Button.Weapon1 ? 0 : buttons & Button.Weapon2 ? 1 : p.seat
      if (pressed) stepOut(mine.state, p, this.rules, this.map.collision)
      else if (seat !== p.seat && mine.state.crew[seat] === 0) {
        leaveSeat(mine.state, p)
        takeSeat(mine.state, p, seat, this.rules)
      }
    } else if (pressed) {
      const near = this.#helis.filter((h) => openSeat(h.state, p) !== null)
        .sort((a, b) => distance(a.state.pos, p.pos) - distance(b.state.pos, p.pos))[0]
      if (near) takeSeat(near.state, p, openSeat(near.state, p)!, this.rules)
    }
  }

  #vacate(p: PlayerState): void {
    const heli = this.#heli(p.vehicle)
    if (heli) leaveSeat(heli.state, p)
    p.vehicle = p.seat = 0
  }

  #resetHeli(h: HeliEntry): void {
    for (const id of h.state.crew) if (id) this.#vacate(this.#players.get(id)!.state)
    h.state = createHeli(h.state.id, h.home, this.rules.heli, (h.state.life + 1) & 255)
    h.emptyFor = h.sinceDamage = 0
    h.lastHit = null
  }

  #stepHeliUpkeep(h: HeliEntry): void {
    const s = h.state
    if (this.phase !== 'ended') {
      if (!s.alive) {
        if (--h.respawnIn <= 0) this.#resetHeli(h)
      } else {
        if (!s.crew[0]) {
          const crash = stepHeli(s, NO_PILOT, {
            collision: this.map.collision, rules: this.rules, frozen: false, flight: this.map.flight,
          })
          if (crash > 0) this.#damageHeli(h, crash, null, null, false)
        }
        const away = distance(s.pos, h.home.pos) > 4 || s.health < this.rules.heli.health
        h.emptyFor = s.crew.some((id) => id) || !away ? 0 : h.emptyFor + 1
        if (h.emptyFor > this.rules.heli.abandoned) this.#resetHeli(h)
        if (++h.sinceDamage > HELI_REGEN_DELAY && this.tick % 4 === 0) {
          h.state.health = Math.min(this.rules.heli.health, h.state.health + 1)
        }
      }
    }
    const { life, alive, pos, rot } = h.state
    h.history.push({ tick: this.tick, life, alive, pos, rot })
    if (h.history.length > MAX_REWIND + 2) h.history.shift()
  }

  #damageHeli(h: HeliEntry, amount: number, attacker: number | null, weapon: WeaponDef | null, splash: boolean): void {
    const s = h.state
    if (!s.alive || this.phase === 'ended') return
    const damage = Math.max(1, Math.round(amount))
    s.health = Math.max(0, s.health - damage)
    h.sinceDamage = 0
    if (attacker !== null && weapon) {
      h.lastHit = { attacker, weapon, tick: this.tick }
      this.#events.push({ type: 'hit', attacker, target: s.id, damage, headshot: false, splash })
    }
    if (s.health > 0) return
    s.alive = false
    h.respawnIn = this.rules.heli.respawn
    this.#events.push({ type: 'wreck', heli: s.id, pos: s.pos })
    const blame = h.lastHit && this.tick - h.lastHit.tick < CRASH_CREDIT ? h.lastHit : null
    for (const id of [...s.crew]) if (id) this.#kill(id, blame?.attacker ?? null, blame?.weapon ?? null, false, true)
  }

  /** Where a helicopter was at an earlier tick, or null if it was a different one or a wreck. */
  #craftAt(h: HeliEntry, at: number): Craft | null {
    const after = h.history.findIndex((x) => x.tick >= at)
    const b = after === -1 ? h.history.at(-1) : h.history[after]
    const a = after > 0 ? h.history[after - 1]! : b
    if (!a || !b || !b.alive || b.life !== h.state.life) return null
    const t = a.life === b.life && b.tick > a.tick ? Math.min(1, (at - a.tick) / (b.tick - a.tick)) : 1
    return { pos: lerp(a.pos, b.pos, t), rot: mixQuat(a.rot, b.rot, t) }
  }

  /** Living enemies where they were at an earlier (possibly fractional) tick. */
  #rewound(shooter: number, at: number): Target[] {
    const targets: Target[] = []
    for (const e of this.#players.values()) {
      const p = e.state
      if (p.id === shooter || !p.alive || p.vehicle) continue
      const after = e.history.findIndex((h) => h.tick >= at)
      const b = after === -1 ? e.history.at(-1) : e.history[after]
      const a = after > 0 ? e.history[after - 1]! : b
      if (!a || !b || !b.alive || b.life !== p.life) continue
      const t = a.life === b.life && b.tick > a.tick ? Math.min(1, (at - a.tick) / (b.tick - a.tick)) : 1
      targets.push({
        id: p.id, pos: lerp(a.pos, b.pos, t), crouched: b.crouched, guarding: p.guarding,
        yaw: a.yaw + angleBetween(a.yaw, b.yaw) * t, pitch: a.pitch + (b.pitch - a.pitch) * t,
      })
    }
    for (const h of this.#helis) {
      const craft = h.state.alive ? this.#craftAt(h, at) : null
      if (craft) targets.push({ id: h.state.id, crew: h.state.crew, ...craft })
    }
    return targets
  }

  #stepPacks(): void {
    if (this.phase === 'ended') return
    this.map.healthPacks?.forEach((pos, i) => {
      if (this.#packs[i]! > 0 && --this.#packs[i]! > 0) return
      // Left alone by anyone who doesn't need it. The closest person gets it.
      const [taker] = this.players
        .filter((p) => p.alive && !p.vehicle && p.health < this.rules.maxHealth && Math.abs(p.pos.y - pos.y) < PACK_HEIGHT &&
          Math.hypot(p.pos.x - pos.x, p.pos.z - pos.z) < PACK_REACH)
        .sort((a, b) => distance(a.pos, pos) - distance(b.pos, pos))
      if (!taker) return
      taker.health = Math.min(this.rules.maxHealth, taker.health + this.rules.healthPack.heals)
      this.#packs[i] = this.rules.healthPack.respawn
      this.#events.push({ type: 'heal', id: taker.id, pos })
    })
  }

  #stepFlights(): void {
    if (this.phase === 'ended') this.#flights.length = 0
    if (this.#flights.length === 0) return
    // People aboard are protected by the hull: shoot the helicopter down to get them.
    const targets: Target[] = [...this.players.filter((p) => p.alive && !p.vehicle), ...this.helis.filter((h) => h.alive)]
    const flying = this.#flights
    let kept = 0
    for (const f of flying) {
      if (!this.#fly(f, this.tick - f.launch, targets)) flying[kept++] = f
    }
    flying.length = kept
  }

  /** Advance to the given age. Returns true once the projectile is finished. */
  #fly(f: Flight, age: number, targets: readonly Target[]): boolean {
    const hit = sweepTargets(f, Math.min(age, f.endAge), targets, this.map.collision)
    if (hit) {
      this.#impacts.push({ tick: this.tick, shooter: f.shooter, seq: f.seq, age: hit.age, target: hit.id, deflected: hit.guarded })
      if (hit.guarded) { this.#deflect(f, this.#players.get(hit.id)!.state); return true }
      const heli = isHeliId(hit.id) ? this.#heli(hit.id) : undefined
      if (heli) this.#damageHeli(heli, f.weapon.damage * f.weapon.vsVehicle, f.shooter, f.weapon, false)
      const damage = f.weapon.damage * (hit.headshot ? f.weapon.headshotMultiplier : 1)
      this.#damage(hit.id, damage, f.shooter, f.weapon, hit.headshot && f.weapon.headshotMultiplier > 1, false)
    } else if (age < f.endAge) {
      f.age = age
      return false
    }
    this.#splash(f, hit?.age ?? f.endAge, hit?.id ?? null)
    return true
  }

  /** It becomes the defender's own shot, going wherever they are aiming. Knives are only blocked. */
  #deflect(f: Flight, by: PlayerState): void {
    const shooter = this.#players.get(f.shooter)
    if (shooter) shooter.blasts = shooter.blasts.filter((b) => b.seq !== f.seq)
    if (f.weapon.melee) return
    const seq = DEFLECTED + (this.#deflections++ % DEFLECTED)
    const back = launch(this.map.collision, f.weapon, by.id, seq, fround(eyeOf(by)), by.yaw, by.pitch, this.tick)
    this.#flights.push(back)
    this.#shots.push({
      tick: this.tick, shooter: by.id, seq, weapon: f.weapon.id, lag: 0, origin: back.origin, yaw: by.yaw, pitch: by.pitch,
    })
  }

  #splash(f: Flight, age: number, direct: number | null): void {
    const { splash } = f.weapon
    if (!splash) return
    const pos = blastPosition(f, age)
    const owner = this.#players.get(f.shooter)
    // Nobody planned for a deflected rocket, so its new owner feels it now.
    if (owner && f.seq >= DEFLECTED) this.#selfBlast(owner, pos, f.weapon)
    if (direct !== null) {
      // It hit someone instead of the wall it was heading for, so the scheduled blast is off.
      const shooter = this.#players.get(f.shooter)
      const planned = shooter?.blasts.length ?? 0
      if (shooter) {
        shooter.blasts = shooter.blasts.filter((b) => b.seq !== f.seq)
        if (shooter.blasts.length < planned) this.#selfBlast(shooter, pos, f.weapon)
      }
    }
    for (const p of this.players) {
      if (!p.alive || p.vehicle || p.id === direct || p.id === f.shooter) continue
      const toMiddle = sub(add(p.pos, vec(0, heightOf(p) / 2, 0)), pos)
      const d = distance(toMiddle, vec())
      if (d >= splash.radius || this.map.collision.raycast(pos, toMiddle)) continue
      this.#damage(p.id, splash.damage * (1 - d / splash.radius), f.shooter, f.weapon, false, true)
    }
    for (const h of this.#helis) {
      const gap = blastGap(h.state, pos)
      if (h.state.id === direct || h.state.crew.includes(f.shooter) || gap >= splash.radius) continue
      this.#damageHeli(h, splash.damage * (1 - gap / splash.radius) * f.weapon.vsVehicle, f.shooter, f.weapon, true)
    }
  }

  #damage(targetId: number, amount: number, attacker: number, weapon: WeaponDef, headshot: boolean, splash: boolean): void {
    const e = this.#players.get(targetId)
    if (!e || !e.state.alive || this.phase === 'ended') return
    const self = attacker === targetId
    if (e.state.protection > 0 && !self) return
    const damage = Math.max(1, Math.round(amount))
    e.state.health = Math.max(0, e.state.health - damage)
    e.sinceDamage = 0
    this.#events.push({ type: 'hit', attacker, target: targetId, damage, headshot, splash })
    if (e.state.health === 0) this.#kill(targetId, attacker, weapon, headshot)
  }

  #kill(victimId: number, killerId: number | null, weapon: WeaponDef | null, headshot: boolean, crashed = false): void {
    const victim = this.#players.get(victimId)!
    const killer = killerId === null || killerId === victimId ? undefined : this.#players.get(killerId)
    this.#vacate(victim.state)
    victim.state.alive = false
    victim.state.health = 0
    victim.deaths++
    victim.respawnIn = this.rules.respawnDelay
    this.#deaths.push({ tick: this.tick, pos: victim.state.pos })
    this.#events.push({ type: 'kill', killer: killer ? killerId : null, victim: victimId, weapon: weapon?.id ?? (crashed ? 'crash' : null), headshot })
    this.#scoresDirty = true
    if (this.phase !== 'playing') return

    if (!killer && this.rules.suicideDemotes && !this.rules.freeWeapons) this.#setTier(victim, victim.state.tier - 1)
    if (!killer) return
    killer.kills++
    if (this.rules.freeWeapons) return
    // Only the current weapon promotes: no skipping tiers with a double kill or a late rocket.
    if (weapon !== this.rules.ladder[killer.state.tier]) return
    if (++killer.tierKills < this.rules.killsPerTier) return
    if (killer.state.tier === this.rules.ladder.length - 1) this.#setPhase('ended', killerId)
    else this.#setTier(killer, killer.state.tier + 1)
  }

  #setTier(e: Entry, tier: number): void {
    const before = e.state.tier
    e.tierKills = 0
    if (tier < 0) return
    equipTier(e.state, tier, this.rules)
    if (e.state.tier !== before) {
      this.#events.push({ type: 'tier', id: e.state.id, tier: e.state.tier, weapon: weaponOf(e.state, this.rules).id })
    }
  }

  #upkeep(e: Entry): void {
    const p = e.state
    if (this.phase !== 'ended') {
      if (!p.alive) {
        if (--e.respawnIn <= 0) this.#spawn(e, false)
      } else if (++e.sinceDamage > this.rules.regenDelay && p.health < this.rules.maxHealth) {
        e.regen += this.rules.regenPerTick
        const whole = Math.floor(e.regen)
        e.regen -= whole
        p.health = Math.min(this.rules.maxHealth, p.health + whole)
      }
    }
    e.history.push({ tick: this.tick, pos: p.pos, yaw: p.yaw, pitch: p.pitch, crouched: p.crouched, life: p.life, alive: p.alive })
    if (e.history.length > MAX_REWIND + 2) e.history.shift()
  }
}
