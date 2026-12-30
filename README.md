# JustinWrath

Peer-to-peer browser FPS: a free-for-all gun game for 2-8 players in a sushi restaurant, a mall or a wide-open sandbox
with helicopters.

New here? Read [context.md](context.md) first.

`npm install`, then `npm run dev` to play locally. `npm run build` writes a static site to `dist/`.

One player's browser runs the authoritative game and everyone connects to it directly over WebRTC.
PeerJS's public broker is used only to introduce browsers to each other.

- `src/sim`: the game itself (movement, weapons, spawning, rules). No networking or browser APIs.
- `src/net`: host and client sessions, wire format, WebRTC.
- `src/index.ts`: the API used by the frontend.
- `src/map`: the maps. Each is one list of solids that drives both collision and drawing.
- `src/render`: three.js models, effects and scene. Models are built in code and merged to one mesh per moving part.
- `src/app`: menu, controls, HUD and sound.

## Deploying

Every push to `main` is tested, built and published to GitHub Pages by `.github/workflows/deploy.yml`.
The repository's Pages source must be set to "GitHub Actions".

## Using it

```ts
const match = await createMatch({ name, map })                 // host; share match.link
const match = await joinMatch({ name, code: roomFromUrl()!, loadMap: (id) => map })

match.client.input = { buttons: Button.Forward | Button.Fire, yaw, pitch }  // on input
const { self, others, projectiles, phase } = match.client.view(performance.now())  // each frame
match.client.on((event) => { /* shot, impact, hit, kill, tier, phase, end... */ })
```

Angles and axes follow three.js. Positions are at the player's feet, in metres; use `eyeOf(self)` for the camera.

## Projectiles

Every weapon fires real, dodgeable projectiles. They fly straight at a constant speed, so a launch says everything:

- The host sends each launch once (repeated briefly in case of packet loss), never positions.
- Wall impact is worked out once at launch. Per tick, only nearby players are tested, along the path flown that tick.
- On arrival at the host, a shot first catches up with the shooter's delay, so aim follows what they saw.

Rockets push their shooter, as in TF2: jump, fire at your feet, and crouch for extra height. The push is scheduled in the
shooter's own commands, so it is predicted exactly and feels instant (`src/sim/blast.ts`).

## Helicopters

`src/sim/heli.ts` has the flight physics, seats and hitbox. The pilot's commands move the helicopter, so it is predicted
exactly like walking is. A gunner sees it as late as every other object, and the host takes that into account for their
shots. Riders can't be hit themselves: shooting the helicopter down kills them. A map gets helicopters by listing `helis`.

## Changing things

- **Weapons**: stats and order are in `DEFAULT_RULES.ladder` in `src/sim/rules.ts`; models in `src/render/models.ts`.
- **Maps**: `src/map`, drawn by the matching file in `src/render`. Solids are boxes and upright prisms; slopes are made of steps.

## Checks

`npm run typecheck`, `npm test`, and `npm run test:e2e` (real browsers over the public broker, with
screenshots in `tests/e2e/shots`; needs internet
and `npx playwright install chromium firefox`).
