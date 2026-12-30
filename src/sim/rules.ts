export const TICK_RATE = 60
export const DT = 1 / TICK_RATE
/** Seconds to ticks. */
export const ticks = (seconds: number): number => Math.round(seconds * TICK_RATE)

/** Every weapon fires projectiles that fly straight at a constant speed. A blade's is unseen and only goes as far as an arm. */
export interface WeaponDef {
  id: string
  name: string
  /** Swung by hand: never runs out or reloads. */
  melee?: boolean
  /** Damage of a direct hit. */
  damage: number
  headshotMultiplier: number
  /** Multiplies damage against helicopters. */
  vsVehicle: number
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
  splash: {
    radius: number
    damage: number
    /** Share of the damage done to the shooter. */
    selfDamage: number
    /** Push on the shooter at the centre of the blast, in metres per second: this is what makes rocket jumps. */
    selfKnockback: number
  } | null
}

export interface HeliRules {
  health: number
  /** Ticks until a wreck is replaced, and until an abandoned helicopter goes home. */
  respawn: number
  abandoned: number
  gravity: number
  /** Extra thrust when climbing and thrust given up when sinking, as a share of what it takes to hover. */
  climb: number
  sink: number
  /** How fast thrust changes, per second. */
  throttle: number
  /** Share of speed lost per second, along the ground and vertically. */
  drag: number
  climbDrag: number
  /** Turning speeds at full stick, in radians per second, and how quickly they are reached. */
  pitchRate: number
  rollRate: number
  yawRate: number
  response: number
  /** Damage per metre per second above a safe landing. */
  crashDamage: number
  /** The pilot's and the gunner's. */
  weapons: [pilot: WeaponDef, gunner: WeaponDef]
}

/** Everything that both the host and predicting clients must agree on. The host sends it on join. */
export interface Rules {
  maxPlayers: number
  /** The gun game progression. A kill with the last weapon wins. */
  ladder: WeaponDef[]
  killsPerTier: number
  /** Players pick any weapon at any time instead of climbing the ladder. Most kills when time runs out wins. */
  freeWeapons: boolean
  suicideDemotes: boolean
  maxHealth: number
  /** Ticks without damage before health regenerates, and health gained per tick after that. */
  regenDelay: number
  regenPerTick: number
  /** Health given by a pack, and ticks until the pack comes back. */
  healthPack: { heals: number; respawn: number }
  /** All of these are ticks. */
  respawnDelay: number
  spawnProtection: number
  equipDelay: number
  timeLimit: number
  intermission: number
  heli: HeliRules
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
      id: 'maki-pistol', name: 'Maki Pistol', damage: 25, headshotMultiplier: 1.6, vsVehicle: 0.35, interval: ticks(0.17), automatic: false,
      magazine: 8, reload: ticks(1.3), speed: 55, radius: 0.03, range: 80, splash: null,
    },
    {
      id: 'ebi-launcher', name: 'Ebi Launcher', damage: 100, headshotMultiplier: 1, vsVehicle: 1.6, interval: ticks(0.4), automatic: false,
      magazine: 1, reload: ticks(1.4), speed: 24, radius: 0.1, range: 80, splash: { radius: 3.5, damage: 85, selfDamage: 0.25, selfKnockback: 11 },
    },
    {
      id: 'sashimi-knife', name: 'Sashimi Knife', melee: true, damage: 55, headshotMultiplier: 1, vsVehicle: 0.2, interval: ticks(0.45), automatic: true,
      magazine: 1, reload: 1, speed: 60, radius: 0.2, range: 2, splash: null,
    },
  ],
  killsPerTier: 5,
  freeWeapons: false,
  suicideDemotes: true,
  maxHealth: 100,
  regenDelay: ticks(5),
  regenPerTick: 0.5,
  healthPack: { heals: 50, respawn: ticks(15) },
  respawnDelay: ticks(2),
  spawnProtection: ticks(1.5),
  equipDelay: ticks(0.3),
  timeLimit: ticks(600),
  intermission: ticks(10),
  heli: {
    health: 400, respawn: ticks(8), abandoned: ticks(30),
    gravity: 12, climb: 0.9, sink: 0.8, throttle: 3, drag: 0.4, climbDrag: 0.9,
    pitchRate: 1.6, rollRate: 2.2, yawRate: 1.3, response: 6, crashDamage: 45,
    weapons: [
      {
        id: 'ebi-pods', name: 'Ebi Pods', damage: 60, headshotMultiplier: 1, vsVehicle: 1, interval: ticks(0.2), automatic: true,
        magazine: 8, reload: ticks(4), speed: 50, radius: 0.15, range: 250, splash: { radius: 4, damage: 55, selfDamage: 0, selfKnockback: 0 },
      },
      {
        id: 'wasabi-gun', name: 'Wasabi Gun', damage: 14, headshotMultiplier: 1.3, vsVehicle: 0.6, interval: ticks(0.09), automatic: true,
        magazine: 60, reload: ticks(2.5), speed: 90, radius: 0.06, range: 200, splash: null,
      },
    ],
  },
  move: {
    walk: 5, sprint: 7.5, crouch: 2.5,
    groundAccel: 12, airAccel: 2, friction: 9,
    gravity: 20, jump: 7, stepHeight: 0.45,
  },
}

/** Every weapon in the game, in the order used on the wire. */
export const arsenal = (rules: Rules): WeaponDef[] => [...rules.ladder, ...rules.heli.weapons]
