# Project context

Start here if you are new to this project, human or AI. It covers what the code can't tell you.
`README.md` explains the design; this file covers decisions, traps and current state. Update it when those change.

## What this is

JustinWrath is a browser FPS for 2-8 friends: a free-for-all gun game with a sushi kitchen theme. There is no game
server. One player's browser hosts, and the others join by link over WebRTC.

- Live site: https://gobrin111.github.io/JustinWrath/
- Repository: https://github.com/gobrin111/JustinWrath (public)
- Stack: TypeScript, Vite, three.js, PeerJS, Vitest, Playwright. Needs Node 24 (it runs `.ts` files directly).

## Get going

```sh
npm install
npm run dev                                 # open two tabs: host in one, join by link in the other
npm run typecheck && npm test               # fast; run after every change
npx playwright install chromium firefox     # once, for the browser tests
npm run test:e2e                            # real browsers and the public broker; needs internet
npm run build
```

Hosting alone works: you can walk around and shoot while waiting for a second player.

## Rules for working here

- **Pushing to `main` publishes the live site.** Commit or push only when the owner asks.
- **Never commit `reference/` or `old build/`.** They are ignored on purpose: a private photo of a friend, and someone
  else's unlicensed game with its own service configuration. Neither may be on the public repository.
- The friend on the rocket launcher stays a blocky cartoon: no photo pixels, real logos or name tag.
- Maps use invented shop names and characters, not real brands.
- Use the repository's no-reply git identity, not a personal email address.

## Decisions the owner made

- Host-based peer-to-peer, room links, PeerJS's public broker.
- Random spawns, then respawns away from other players and recent deaths.
- Shots are real projectiles, never ray traced, and must stay cheap.
- Three weapons: Maki Pistol (8 shots), Ebi Launcher and Sashimi Knife (55 damage, 2 m reach, maki roll handle; slashes alternate
  forehand and backhand like CS:GO, see `src/render/knife.ts`).
  Holding right click with it deflects like Genji in Overwatch, by request with no time limit or cooldown: anything meeting
  the front of the guard becomes the defender's own shot, aimed where they look. Blasts and shots from behind get through. The knife
  is last on the ladder, so in the real gun game the final kills are made with it. The launcher is modelled on their friend: the barrel is
  his mouth, and reloading feeds a rocket into it.
- All models are built in code with three.js. There are no model or texture files.
- Rocket jumping works like TF2's Soldier: low self-damage, strong push, more in the air and when crouched.
- The helicopter seats a pilot and one gunner, flies Battlefield style (it never levels itself, and mouse forward
  puts the nose down like a real stick), and is a giant nigiri
  with chopstick rotors and a soy sauce fish tail. The rocket pods are the friend from the launcher, one on each side,
  with rockets leaving his mouth and the same hand-feeding reload.
- Dragon Mall has four health packs, two on each floor. Each is a crate with a drawn cartoon of the friend shrugging
  under "SHOW ME PROOF". The owner's reference picture is a real photo of him pasted over the 9/11 attack; it was
  deliberately not used, so don't swap it in.
- The mall is based on one photo of the Tangram mall atrium in Flushing, taken from the second floor. The stairs,
  escalators, pop-up shop, dragons and floor pattern come from it. The upstairs, shops and size are guesses.

## Where things are

| Want to change | Look at |
|---|---|
| Weapon stats, movement, match rules | `src/sim/rules.ts` |
| Match flow, damage, kills, scoring | `src/sim/game.ts` |
| Movement and firing (shared by host and client) | `src/sim/player.ts` |
| Rocket jump push | `src/sim/blast.ts` |
| Health packs: healing, where they float, looks | `healthPack` in `src/sim/rules.ts`, `healthPacks` in each map, `src/render/healthpack.ts` |
| Name tags (walls hide them on purpose) | `src/render/nametag.ts` |
| Hitboxes | `src/sim/body.ts` |
| Helicopter flight, seats, hitbox | `src/sim/heli.ts` (numbers in `heli` in `src/sim/rules.ts`) |
| Helicopter model | `src/render/heli.ts` |
| Client prediction, smoothing | `src/net/client.ts` |
| Wire format | `src/net/protocol.ts` |
| Map layouts, map list | `src/map/`, `src/map/index.ts` |
| Models, launcher and its reload | `src/render/models.ts`, `src/render/launcher.ts` |
| Keys, HUD, menu, sound | `src/app/`, `index.html` |

## How to do common jobs

- **Add a weapon:** add it to `DEFAULT_RULES.ladder`, build its model and projectile in `src/render`, and give it
  a sound. For test mode, add its `Button.WeaponN` bit and `PICKS` entry in `src/sim/player.ts` and its key in `src/app/controls.ts`.
- **Add a map:** add a file in `src/map` with its solids and spawns, list it in `src/map/index.ts`, draw it in
  `src/render`, and register that in `LEVELS` in `src/render/renderer.ts`. `tests/maps.test.ts` then checks it
  automatically: clear spawns, everything reachable on foot, and no way to get stuck or fall out.
- **Add something to the player's state:** add it to `PlayerState`, `createPlayer`, and both the encoder and decoder.

## Traps

- **Prediction must match exactly.** `stepPlayer`, `ride` and `applySelfBlast` run on both the host and the owning client. They
  must depend only on the player's state, the command, the map and the rules: no randomness, clocks or other players.
  Values are rounded to float32 because that is what the network carries.
- **Bump `PROTOCOL_VERSION`** when published builds would no longer understand each other.
- **Call `Controls.sample()` only from the game tick.** It releases tapped keys and uses up mouse movement, so calling it
  elsewhere loses input.
- **Deflected shots are new shots**, numbered from `DEFLECTED` (commands never get that high), and only the host creates them.
  Unlike your own rockets, their push on you isn't predicted.
- **Boarding is decided by the host**, not predicted, because two people can want the same seat. A pilot's commands carry
  a stick position instead of a view direction, marked by `Button.Stick`, so commands sent around the switch are safe.
- Players and helicopters share one id space on the network: players up to 200, helicopters from 240.
- **The model and hitbox share the numbers in `body.ts`.** `tests/hitbox.test.ts` fires rays at the real mesh to compare
  them. Leg hitboxes do not swing with the walk animation.
- Collision has boxes and upright convex prisms only. Slopes are steps of at most 0.45 m, and nothing moves.
- Ceilings and outer walls go in the mesh that casts no shadow, or they block the sun.
- three.js axes: yaw 0 faces -Z, positions are at the feet, and units are metres. Durations in the rules are in ticks
  (60 a second).
- Imports need the `.ts` extension, and only erasable TypeScript syntax works (no enums or parameter properties).
- Browser tests render in software. Running several scenes at once can starve a match until it times out.

## Current state

**Test mode is on.** The gun game progression is switched off so weapons are easy to try: everyone picks with the 1, 2
and 3 keys, and most kills in 10 minutes wins. Set `FREE_WEAPONS` to `false` in `src/app/main.ts` to bring back the gun
game (5 kills per weapon). Both modes are tested. The host's rules apply to everyone who joins.

Not tested yet: a match between real people on different home networks, frame rate on a real graphics card, and a host
who puts the tab in the background. Some networks block direct connections, and there is no relay server for them.

Known limits: if the host leaves, the match ends (if their browser closes abruptly, others wait up to 10 seconds).
Enemy rockets do damage but don't push you.
Helicopters pass through each other and through people on foot, and only maps with `helis` have them.

Ideas the owner has not decided on: bots or a practice mode, more weapons, better hit feedback and sounds, a relay
server, moving the match to another player when the host leaves, and more photos to improve the mall.
