import { expect, test } from 'vitest'
import { Game, type GameEvent } from '../src/sim/game.ts'
import { Button, equipTier } from '../src/sim/player.ts'
import { DEFAULT_RULES, type Rules, ticks } from '../src/sim/rules.ts'
import { launch } from '../src/sim/projectiles.ts'
import { spawnDanger } from '../src/sim/spawning.ts'
import { vec } from '../src/sim/vec.ts'
import { RESTAURANT } from '../src/map/restaurant.ts'
import { SolidWorld } from '../src/sim/collision.ts'
import { box, seeded, testMap } from './fixtures.ts'

const LAST = DEFAULT_RULES.ladder.length - 1

/** Two players facing each other, 5 m apart, with protection and equip delays off. */
function duel(rules: Partial<Rules> = {}, gap = 5) {
  const game = new Game(testMap(), { ...DEFAULT_RULES, killsPerTier: 1, spawnProtection: 0, equipDelay: 0, ...rules }, seeded())
  game.addPlayer(1, 'A')
  game.addPlayer(2, 'B')
  const a = game.player(1)!
  const b = game.player(2)!
  const events: GameEvent[] = []
  let seq = 0
  const place = () => { a.pos = vec(0, 0.001, 0); b.pos = vec(0, 0.001, -gap) }
  const run = (n: number, buttons = 0, viewTick?: number, pitch = 0) => {
    for (let i = 0; i < n; i++) {
      game.queueCommand(1, { seq: ++seq, buttons, yaw: 0, pitch, viewTick: viewTick ?? game.tick })
      game.queueCommand(2, { seq, buttons: 0, yaw: 0, pitch: 0, viewTick: game.tick })
      game.step()
      events.push(...game.takeEvents())
    }
  }
  place()
  run(20)
  return { game, a, b, events, run, place }
}

test('waits for two players, then starts; stops when one leaves', () => {
  const game = new Game(testMap(), DEFAULT_RULES, seeded())
  game.addPlayer(1, 'A')
  expect(game.phase).toBe('waiting')
  game.addPlayer(2, 'B')
  expect(game.phase).toBe('playing')
  game.removePlayer(1)
  expect(game.phase).toBe('waiting')
})

test('a kill promotes the killer one weapon and the victim respawns', () => {
  const { a, b, run, events } = duel()
  b.health = 10
  run(1, Button.Fire)
  run(10)
  expect(b.alive).toBe(false)
  expect(a.tier).toBe(1)
  expect(a.ammo).toBe(1)
  expect(events).toContainEqual(expect.objectContaining({ type: 'kill', killer: 1, victim: 2, weapon: 'maki-pistol' }))
  run(DEFAULT_RULES.respawnDelay + 1)
  expect(b.alive).toBe(true)
  expect(b.health).toBe(100)
})

test('it takes several kills to move up when the rules say so', () => {
  const { game, a, b, run } = duel({ killsPerTier: 3 })
  for (let kill = 1; kill <= 3; kill++) {
    expect(a.tier).toBe(0)
    b.pos = vec(0, 0.001, -5)
    b.protection = 0
    b.health = 10
    run(1, Button.Fire)
    run(20)
    expect(game.scores[0]!.kills).toBe(kill)
    run(DEFAULT_RULES.respawnDelay)
  }
  expect(a.tier).toBe(1)
})

test('headshots do more damage', () => {
  const { b, run } = duel()
  run(1, Button.Fire)
  run(10)
  expect(b.health).toBe(100 - 40)
  const body = duel()
  body.run(1, Button.Fire, undefined, -0.17)
  body.run(10)
  expect(body.b.health).toBe(100 - 25)
})

test('shots take time to arrive, so a far target can step aside', () => {
  const still = duel({}, 25)
  still.run(1, Button.Fire)
  still.run(10)
  expect(still.b.health).toBe(100)
  still.run(30)
  expect(still.b.health).toBeLessThan(100)

  const dodge = duel({}, 25)
  dodge.run(1, Button.Fire)
  dodge.run(10)
  dodge.b.pos = vec(1, 0.001, -25)
  dodge.run(30)
  expect(dodge.b.health).toBe(100)
})

test('walls stop shots and shield from blasts', () => {
  const rules = { ...DEFAULT_RULES, spawnProtection: 0, equipDelay: 0 }
  const game = new Game(testMap([box(-3, 0, -3, 3, 4, -2.8)]), rules, seeded())
  game.addPlayer(1, 'A')
  game.addPlayer(2, 'B')
  game.player(1)!.pos = vec(0, 0.001, 5)
  game.player(2)!.pos = vec(0, 0.001, -4)
  equipTier(game.player(1)!, 1, rules)
  for (let i = 1; i < 60; i++) {
    game.queueCommand(1, { seq: i, buttons: i === 5 ? Button.Fire : 0, yaw: 0, pitch: 0, viewTick: game.tick })
    game.step()
  }
  expect(game.player(1)!.ammo).toBe(0)
  expect(game.flights).toHaveLength(0)
  expect(game.player(2)!.health).toBe(100)
})

test('a kill with the last weapon wins, then a fresh match starts', () => {
  const { game, a, b, run } = duel({}, 1.8)
  equipTier(a, LAST, { ...DEFAULT_RULES, equipDelay: 0 })
  b.health = 10
  run(1, Button.Fire)
  run(20)
  expect(game.phase).toBe('ended')
  expect(game.winner).toBe(1)
  run(DEFAULT_RULES.intermission + 1)
  expect(game.phase).toBe('playing')
  expect([a.tier, b.tier]).toEqual([0, 0])
})

test('the leader wins when time runs out', () => {
  const { game, b, run } = duel({ timeLimit: ticks(1) })
  b.tier = 2
  run(60)
  expect(game.phase).toBe('ended')
  expect(game.winner).toBe(2)
})

test('blowing yourself up costs a weapon', () => {
  const { a, run } = duel({}, 10)
  equipTier(a, 1, { ...DEFAULT_RULES, equipDelay: 0 })
  a.health = 15
  run(1, Button.Fire, undefined, -1.5)
  run(10)
  expect(a.alive).toBe(false)
  expect(a.tier).toBe(0)
})

/** Highest point reached, and health lost, by firing straight down. */
function rocketJump({ jump = true, crouch = false, pitch = -1.55 } = {}) {
  const { a, run } = duel({}, 25)
  equipTier(a, 1, { ...DEFAULT_RULES, equipDelay: 0 })
  const start = { ...a.pos }
  let peak = 0
  const held = crouch ? Button.Crouch : 0
  run(1, Button.Fire | held | (jump ? Button.Jump : 0), undefined, pitch)
  for (let i = 0; i < 100; i++) {
    run(1, held, undefined, pitch)
    peak = Math.max(peak, a.pos.y)
  }
  return { peak, lost: 100 - a.health, travelled: start.z - a.pos.z }
}

test('rocket jumps go far higher than a normal jump, for a small cost', () => {
  const normal = DEFAULT_RULES.move.jump ** 2 / (2 * DEFAULT_RULES.move.gravity)
  const jumped = rocketJump()
  const standing = rocketJump({ jump: false })
  const crouched = rocketJump({ crouch: true })
  console.log({ normal, jumped, standing, crouched, slanted: rocketJump({ pitch: -2 }) })
  expect(jumped.peak).toBeGreaterThan(normal * 4)
  expect(crouched.peak).toBeGreaterThan(jumped.peak)
  expect(standing.peak).toBeLessThan(jumped.peak / 2)
  expect(jumped.lost).toBeGreaterThan(5)
  expect(jumped.lost).toBeLessThan(25)
})

test('firing at the floor behind you throws you forward', () => {
  // Beyond straight down is behind
  expect(rocketJump({ pitch: -2 }).travelled).toBeGreaterThan(4)
})

test('a near miss with the launcher still hurts', () => {
  const { a, b, run } = duel({}, 8)
  equipTier(a, 1, { ...DEFAULT_RULES, equipDelay: 0 })
  run(1, Button.Fire, undefined, -0.23)
  run(40)
  expect(b.health).toBeLessThan(100)
  expect(b.health).toBeGreaterThan(0)
  expect(a.health).toBe(100)
})

test('spawn protection blocks damage', () => {
  const { b, run } = duel()
  b.protection = 100
  run(1, Button.Fire)
  run(10)
  expect(b.health).toBe(100)
})

test('a delayed shot hits whoever was in its way on the shooter\'s screen, within a limit', () => {
  for (const [delay, hits] of [[4, true], [40, false]] as const) {
    const { game, b, run } = duel()
    const seen = game.tick
    // Still there when the shot arrives on the shooter's screen, but gone by the time the host hears of it.
    run(7)
    b.pos = vec(6, 0.001, -5)
    run(delay)
    run(1, Button.Fire, seen)
    run(10)
    expect(b.health < 100).toBe(hits)
  }
})

test('sending commands faster than real time gives no lasting speed advantage', () => {
  const { game, a } = duel()
  const start = a.pos.z
  let seq = 1000
  for (let i = 0; i < 120; i++) {
    for (let k = 0; k < 5; k++) game.queueCommand(1, { seq: ++seq, buttons: Button.Forward, yaw: 0, pitch: 0, viewTick: 0 })
    game.step()
  }
  const honest = DEFAULT_RULES.move.walk * 2
  expect(start - a.pos.z).toBeLessThan(honest * 1.2)
})

test('health regenerates after a pause', () => {
  const { b, run } = duel()
  run(1, Button.Fire)
  run(DEFAULT_RULES.regenDelay - 5)
  expect(b.health).toBeLessThan(100)
  run(200)
  expect(b.health).toBe(100)
})

test('respawns away from the crowd', () => {
  const game = new Game(testMap(), DEFAULT_RULES, seeded(5))
  for (let i = 1; i <= 5; i++) game.addPlayer(i, `P${i}`)
  for (let i = 2; i <= 5; i++) game.player(i)!.pos = vec(-20 + i, 0.001, -20)
  for (let trial = 0; trial < 20; trial++) {
    const p = game.player(1)!
    p.pos = vec(0, -50, 0)
    game.queueCommand(1, { seq: trial + 1, buttons: 0, yaw: 0, pitch: 0, viewTick: 0 })
    for (let t = 0; t <= DEFAULT_RULES.respawnDelay + 1; t++) game.step()
    expect(p.alive).toBe(true)
    // Never the crowded corner.
    expect(Math.hypot(p.pos.x + 17, p.pos.z + 20)).toBeGreaterThan(20)
  }
})

test('spots hidden from enemies are safer than exposed ones', () => {
  const wall = testMap([box(-1, 0, -30, 1, 5, 30)])
  expect(spawnDanger(wall, vec(5, 0, 0), [vec(-5, 0, 0)], []))
    .toBeLessThan(spawnDanger(testMap(), vec(5, 0, 0), [vec(-5, 0, 0)], []))
})

test('hundreds of projectiles cost a small part of a tick', () => {
  const rules = { ...DEFAULT_RULES, ladder: [{ ...DEFAULT_RULES.ladder[0]!, damage: 0, range: 5000, speed: 1 }] }
  const game = new Game({ ...RESTAURANT, collision: new SolidWorld([box(-90, -1, -90, 90, 0, 90)]) }, rules, seeded(3))
  for (let i = 1; i <= 8; i++) game.addPlayer(i, `P${i}`)
  const rand = seeded(8)
  const flights = game.flights as ReturnType<typeof launch>[]
  for (let i = 0; i < 500; i++) {
    const at = vec(rand() * 30 - 15, 3, rand() * 26 - 13)
    flights.push(launch(game.map.collision, rules.ladder[0]!, 1 + (i % 8), i, at, rand() * 6, 0.1, game.tick))
  }
  for (let i = 0; i < 100; i++) game.step()
  const start = performance.now()
  for (let i = 0; i < 300; i++) game.step()
  const perTick = (performance.now() - start) / 300
  console.log(`${flights.length} projectiles, 8 players: ${perTick.toFixed(3)} ms per tick`)
  expect(flights.length).toBeGreaterThan(400)
  expect(perTick).toBeLessThan(4)
})

test('with free weapons, players swap at will, ammo is remembered and kills never change weapons', () => {
  const { game, a, b, run } = duel({ freeWeapons: true })
  run(1, Button.Fire)
  expect(a.ammo).toBe(7)
  run(1, Button.Weapon2)
  expect([a.tier, a.ammo]).toEqual([1, 1])
  // Fire the only rocket at the floor far away, then swap back and forth: it must still need reloading.
  run(1, Button.Fire, undefined, 0.5)
  run(1, Button.Weapon1)
  expect([a.tier, a.ammo]).toEqual([0, 7])
  run(1, Button.Weapon2)
  expect(a.ammo).toBe(0)
  expect(a.reload).toBeGreaterThan(0)
  run(1, Button.Weapon1)
  run(20)
  b.health = 10
  b.pos = vec(0, 0.001, -5)
  a.pos = vec(0, 0.001, 0)
  run(1, Button.Fire)
  run(10)
  expect(b.alive).toBe(false)
  expect([a.tier, game.scores[0]!.kills, game.phase]).toEqual([0, 1, 'playing'])
})

test('with free weapons, a weapon picked while dead is kept on respawn, and most kills wins', () => {
  const { game, a, b, run } = duel({ freeWeapons: true, timeLimit: 400 })
  a.health = 0
  a.alive = false
  run(1, Button.Weapon2)
  run(DEFAULT_RULES.respawnDelay + 1)
  expect([a.alive, a.tier, a.ammo]).toEqual([true, 1, 1])
  b.health = 1
  b.protection = 0
  a.pos = vec(0, 0.001, 0)
  b.pos = vec(0, 0.001, -5)
  run(1, Button.Fire)
  run(400)
  expect([game.phase, game.winner]).toEqual(['ended', 1])
})

test('number keys do nothing in the normal gun game', () => {
  const { a, run } = duel()
  run(1, Button.Weapon2)
  expect(a.tier).toBe(0)
})

test('health packs heal whoever needs one, then take a while to come back', () => {
  const map = { ...testMap(), healthPacks: [vec(10, 0, 10)] }
  const game = new Game(map, { ...DEFAULT_RULES, regenPerTick: 0 }, seeded())
  game.addPlayer(1, 'A')
  game.addPlayer(2, 'B')
  const a = game.player(1)!
  const b = game.player(2)!
  b.pos = vec(-10, 0.001, -10)
  a.pos = vec(10.4, 0.001, 10)
  game.step()
  expect(game.packs, 'not wasted at full health').toEqual([true])
  a.health = 30
  a.pos = vec(12, 0.001, 10)
  game.step()
  expect(a.health, 'out of reach').toBe(30)
  a.pos = vec(10, 4.2, 10)
  game.step()
  expect(a.health, 'on another floor').toBe(30)
  a.pos = vec(10.4, 0.001, 10)
  game.takeEvents()
  game.step()
  expect(a.health).toBe(80)
  expect(game.packs).toEqual([false])
  expect(game.takeEvents()).toContainEqual({ type: 'heal', id: 1, pos: vec(10, 0, 10) })
  for (let i = 0; i < DEFAULT_RULES.healthPack.respawn - 1; i++) game.step()
  expect(a.health).toBe(80)
  game.step()
  expect(a.health, 'back again, and never above the maximum').toBe(100)
})

const KNIFE = DEFAULT_RULES.ladder.findIndex((w) => w.melee)

test('a knife kills in two cuts, up close only, and never runs out', () => {
  const { a, b, run, events, place } = duel({ regenPerTick: 0 }, 3)
  equipTier(a, KNIFE, { ...DEFAULT_RULES, equipDelay: 0 })
  run(5, Button.Fire)
  run(30)
  expect(b.health, 'three metres is too far').toBe(100)
  place()
  b.pos = vec(0, 0.001, -1.8)
  run(5, Button.Fire)
  expect([b.health, a.ammo, a.reload]).toEqual([45, 1, 0])
  run(30, Button.Fire)
  expect(b.alive).toBe(false)
  expect(events).toContainEqual(expect.objectContaining({ type: 'kill', killer: 1, weapon: 'sashimi-knife' }))
})

test('knives do not cut through walls', () => {
  const game = new Game(testMap([box(-3, 0, -1.1, 3, 3, -0.9)]), { ...DEFAULT_RULES, spawnProtection: 0 }, seeded())
  game.addPlayer(1, 'A')
  game.addPlayer(2, 'B')
  const [a, b] = [game.player(1)!, game.player(2)!]
  equipTier(a, KNIFE, { ...DEFAULT_RULES, equipDelay: 0 })
  a.pos = vec(0, 0.001, 0)
  b.pos = vec(0, 0.001, -1.6)
  for (let seq = 1; seq < 60; seq++) {
    game.queueCommand(1, { seq, buttons: Button.Fire, yaw: 0, pitch: 0, viewTick: game.tick })
    game.step()
  }
  expect(b.health).toBe(100)
})

test('picking the knife is not mistaken for getting into a helicopter', () => {
  const { a, run } = duel({ freeWeapons: true })
  run(1, Button.Use)
  expect(a.tier).toBe(0)
  run(1, Button.Weapon3)
  expect(a.tier).toBe(KNIFE)
})

/** Player 1 attacks; player 2, 5 m away, stands with a knife and may guard. */
function defence(tier: number, { gap = 5, facing = Math.PI, guard = true, pitch = 0, aside = 0, walls = [] as ReturnType<typeof box>[] } = {}) {
  const rules = { ...DEFAULT_RULES, spawnProtection: 0, equipDelay: 0, regenPerTick: 0, freeWeapons: true }
  const game = new Game(testMap(walls), rules, seeded())
  game.addPlayer(1, 'A')
  game.addPlayer(2, 'B')
  const [a, b] = [game.player(1)!, game.player(2)!]
  equipTier(a, tier, rules)
  equipTier(b, KNIFE, rules)
  a.pos = vec(aside, 0.001, 0)
  b.pos = vec(0, 0.001, -gap)
  const events: GameEvent[] = []
  const impacts = new Set<string>()
  for (let seq = 1; seq < 60; seq++) {
    game.queueCommand(1, { seq, buttons: seq === 5 ? Button.Fire : 0, yaw: 0, pitch, viewTick: game.tick })
    game.queueCommand(2, { seq, buttons: guard ? Button.Guard | Button.Fire : 0, yaw: facing, pitch: 0, viewTick: game.tick })
    game.step()
    events.push(...game.takeEvents())
    for (const i of game.impacts) impacts.add(`${i.shooter}>${i.target}${i.deflected ? ' deflected' : ''}`)
  }
  return { a, b, events, impacts: [...impacts] }
}

test('a guard turns bullets back on whoever fired them', () => {
  const { a, b, impacts, events } = defence(0)
  expect(impacts).toEqual(['1>2 deflected', '2>1'])
  expect([a.health < 100, b.health]).toEqual([true, 100])
  expect(events.filter((e) => e.type === 'hit')).toEqual([expect.objectContaining({ attacker: 2, target: 1 })])
})

test('a deflected rocket belongs to the defender, and does not go off on their blade', () => {
  const { a, b, events } = defence(1, { gap: 8 })
  expect(b.health).toBe(100)
  expect(a.alive).toBe(false)
  expect(events).toContainEqual(expect.objectContaining({ type: 'kill', killer: 2, victim: 1, weapon: 'ebi-launcher' }))
})

test('deflected shots go where the defender aims, not simply back', () => {
  const { a, b, impacts } = defence(0, { facing: Math.PI + 0.6 })
  expect(impacts).toEqual(['1>2 deflected'])
  expect([a.health, b.health]).toEqual([100, 100])
})

test('a guard does nothing from behind, against blasts, or when lowered', () => {
  expect(defence(0, { facing: 0 }).b.health).toBeLessThan(100)
  expect(defence(0, { guard: false }).b.health).toBeLessThan(100)
  // Into the floor in front of them
  const blast = defence(1, { gap: 6, pitch: -0.36 })
  expect(blast.impacts).toEqual([])
  expect(blast.b.health).toBeLessThan(100)
})

test('a guard blocks knives, and nobody can slash while guarding', () => {
  const { a, b, impacts } = defence(KNIFE, { gap: 1.8 })
  expect(impacts).toEqual(['1>2 deflected'])
  expect([a.health, b.health]).toEqual([100, 100])
})

test('a guard does not reach through walls', () => {
  // A shot passing just to one side is caught, unless there is a wall in between.
  expect(defence(0, { aside: 0.7 }).impacts[0]).toBe('1>2 deflected')
  expect(defence(0, { aside: 0.7, walls: [box(0.45, 0, -8, 0.5, 3, -2)] }).impacts).toEqual([])
})
