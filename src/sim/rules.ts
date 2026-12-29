export const TICK_RATE = 60
export const DT = 1 / TICK_RATE
/** Seconds to ticks. */
export const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE)

/** Every weapon fires projectiles that fly straight at a constant speed. */
export interface WeaponDef {
  id: string
  name: string
  /** Damage of a direct hit. */
  damage: number
  headshotMultiplier: number
  /** Ticks between shots. */
  interval: number
  automatic: boolean
  /** Shots per magazine, 1-255. */
  magazine: number
  /** Ticks. */
  reload: number
  /** Metres per second. */
  speed: number
  /** Projectile size in metres when hitting players. */
  radius: number
  /** Metres before it disappears. */
  range: number
  splash: { radius: number; damage: number } | null
}

/** Everything that both the host and predicting clients must agree on. The host sends it on join. */
export interface Rules {
  maxPlayers: number
  /** The gun game progression. A kill with the last weapon wins. */
  ladder: WeaponDef[]
  killsPerTier: number
  suicideDemotes: boolean
  maxHealth: number
  /** Ticks without damage before health regenerates, and health gained per tick after that. */
  regenDelay: number
  regenPerTick: number
  /** All of these are ticks. */
  respawnDelay: number
  spawnProtection: number
  equipDelay: number
  timeLimit: number
  intermission: number
  move: {
    walk: number; sprint: number; crouch: number
    groundAccel: number; airAccel: number; friction: number
    gravity: number; jump: number; stepHeight: number
  }
}

export const DEFAULT_RULES: Rules = {
  maxPlayers: 8,
  ladder: [
    {
      id: 'maki-pistol', name: 'Maki Pistol', damage: 25, headshotMultiplier: 1.6, interval: ticks(0.17), automatic: false,
      magazine: 8, reload: ticks(1.3), speed: 55, radius: 0.08, range: 80, splash: null,
    },
    {
      id: 'ebi-launcher', name: 'Ebi Launcher', damage: 100, headshotMultiplier: 1, interval: ticks(0.4), automatic: false,
      magazine: 1, reload: ticks(1.4), speed: 24, radius: 0.15, range: 80, splash: { radius: 3.5, damage: 85 },
    },
  ],
  killsPerTier: 5,
  suicideDemotes: true,
  maxHealth: 100,
  regenDelay: ticks(5),
  regenPerTick: 0.5,
  respawnDelay: ticks(2),
  spawnProtection: ticks(1.5),
  equipDelay: ticks(0.3),
  timeLimit: ticks(600),
  intermission: ticks(10),
  move: {
    walk: 5, sprint: 7.5, crouch: 2.5,
    groundAccel: 12, airAccel: 2, friction: 9,
    gravity: 20, jump: 7, stepHeight: 0.45,
  },
}
