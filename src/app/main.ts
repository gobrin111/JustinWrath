import { DEFAULT_RULES, type Match, RoomError, createMatch, joinMatch, roomFromUrl } from '../index.ts'
import { MAPS, mapById } from '../map/index.ts'
import type { SpawnPoint } from '../sim/map.ts'
import type { ClientEvent } from '../net/client.ts'
import { GameRenderer } from '../render/renderer.ts'
import { type Vec3, distance } from '../sim/vec.ts'
import { PILOT, openSeat } from '../sim/heli.ts'
import { Controls } from './controls.ts'
import { END_TEXT, Hud, byId } from './hud.ts'
import { Sound } from './sound.ts'

/** For testing: everyone picks their weapon with the number keys. Set to false for the real gun game. */
const FREE_WEAPONS = true

const canvas = byId<HTMLCanvasElement>('game')
const nameInput = byId<HTMLInputElement>('name')
const codeInput = byId<HTMLInputElement>('code')
const mapInput = byId<HTMLSelectElement>('map')
const status = byId('status')
const buttons = [byId<HTMLButtonElement>('host'), byId<HTMLButtonElement>('join')]
const sound = new Sound()

mapInput.append(...MAPS.map(({ name, map }) => new Option(name, map.id)))
nameInput.value = localStorage.getItem('name') ?? ''
codeInput.value = roomFromUrl() ?? ''

byId('host').addEventListener('click', () => void start((name) => createMatch({
  name, map: mapById(mapInput.value), rules: { ...DEFAULT_RULES, freeWeapons: FREE_WEAPONS },
})))
byId('lobby-form').addEventListener('submit', (e) => {
  e.preventDefault()
  if (!codeInput.value.trim()) { status.textContent = 'Enter a room code, or host a match.'; return }
  void start((name) => joinMatch({ name, code: codeInput.value, loadMap: mapById }))
})

async function start(connect: (name: string) => Promise<Match>): Promise<void> {
  const name = nameInput.value.trim()
  localStorage.setItem('name', name)
  sound.unlock()
  for (const b of buttons) b.disabled = true
  status.textContent = 'Connecting…'
  try {
    const match = await connect(name)
    // For the browser tests. Left out of the published build.
    if (import.meta.env.DEV) Object.assign(window, { match })
    play(match)
  } catch (e) {
    console.error(e)
    status.textContent = !(e instanceof RoomError) ? 'Something went wrong starting the match.'
      : e.code === 'not-found' ? 'No match with that code. The host may have left.'
      : e.code === 'timeout' ? 'Could not connect in time. One of your networks may block direct connections.'
      : 'Could not reach the matchmaking service. Check your connection.'
    for (const b of buttons) b.disabled = false
  }
}

function play({ client, link, leave }: Match): void {
  let renderer: GameRenderer | null = null
  const hud = new Hud()
  const pause = byId('pause')
  const controls = new Controls(canvas, (locked) => { pause.hidden = locked })
  let running = true
  // Read on every game tick, so a slow frame rate never swallows a click.
  client.input = () => controls.sample()
  controls.onCameraKey = () => { if (renderer) renderer.cockpit = !renderer.cockpit }

  history.replaceState(null, '', link)
  byId('lobby').hidden = true
  byId('hud').hidden = false
  pause.hidden = false
  byId('link').textContent = link

  const sensitivity = byId<HTMLInputElement>('sensitivity')
  sensitivity.value = localStorage.getItem('sensitivity') ?? '1'
  controls.sensitivity = Number(sensitivity.value)
  sensitivity.addEventListener('input', () => {
    controls.sensitivity = Number(sensitivity.value)
    localStorage.setItem('sensitivity', sensitivity.value)
  })
  const mouseLifts = byId<HTMLInputElement>('mouse-lifts')
  mouseLifts.checked = localStorage.getItem('mouse-lifts') === 'yes'
  controls.mouseLifts = mouseLifts.checked
  mouseLifts.addEventListener('change', () => {
    controls.mouseLifts = mouseLifts.checked
    localStorage.setItem('mouse-lifts', mouseLifts.checked ? 'yes' : 'no')
  })
  pause.addEventListener('click', (e) => {
    if ((e.target as Element).closest('button, label, code')) return
    sound.unlock()
    void controls.lock()
  })
  byId('copy').addEventListener('click', async (e) => {
    const button = e.currentTarget as HTMLButtonElement
    try { await navigator.clipboard.writeText(link); button.textContent = 'Copied' }
    catch { button.textContent = 'Select the link to copy it' }
  })
  byId('leave').addEventListener('click', leave)

  const resize = () => renderer?.resize(innerWidth, innerHeight)
  addEventListener('resize', resize)

  client.on((e: ClientEvent) => {
    renderer?.onEvent(e)
    switch (e.type) {
      case 'shot': sound.shot(e.weapon.id, e.local ? undefined : e.origin); break
      case 'impact':
        sound.impact(e.weapon.splash !== null, e.pos)
        // Your direct hits register as you see them land. Splash damage comes through 'hit'.
        if (e.shooter === client.id && e.target !== null) { hud.hit(); sound.hit(false) }
        break
      case 'deflect': sound.deflect(e.pos); break
      case 'hit':
        if (e.target === client.id) { hud.hurt(); sound.hurt() }
        else if (e.splash) { hud.hit(); sound.hit(false) }
        break
      case 'kill': hud.kill(client, e.killer, e.victim, e.weapon, e.headshot); break
      case 'heal': sound.heal(e.id === client.id ? undefined : e.pos); break
      case 'wreck': sound.impact(true, e.pos); sound.impact(true, e.pos); break
      case 'tier': if (e.id === client.id) sound.promote(); break
      case 'end':
        running = false
        sound.silence()
        document.exitPointerLock()
        byId('hud').hidden = pause.hidden = true
        byId('lobby').hidden = false
        // The page is reloaded for a new match, which guarantees a clean start.
        byId('lobby-form').replaceChildren(
          Object.assign(document.createElement('p'), { textContent: END_TEXT[e.reason] }),
          Object.assign(document.createElement('button'), { type: 'button', textContent: 'Back to menu', onclick: () => {
            history.replaceState(null, '', location.pathname + location.search)
            location.reload()
          } }),
        )
    }
  })

  let last = performance.now()
  let life = -1
  /** The seat being used, so that changes can be noticed. */
  let place = ''
  let hull = 0
  const crosshair = byId('crosshair')
  const frame = (): void => {
    if (!running) return
    requestAnimationFrame(frame)
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const view = client.view(now)
    if (!view.self || !client.rules || !client.map) return
    if (!renderer) {
      renderer = new GameRenderer(canvas, client.map.id)
      resize()
    }
    if (view.self.alive && view.self.life !== life) {
      life = view.self.life
      const spawn = nearestSpawn(client.map.spawns, view.self.pos)
      controls.yaw = spawn.yaw
      controls.pitch = 0
    }
    const { vehicle, seat } = view.self
    const heli = view.helis.find((h) => h.id === vehicle)
    if (place !== `${vehicle}:${seat}`) {
      place = `${vehicle}:${seat}`
      controls.flying = vehicle !== 0 && seat === PILOT
      hull = heli?.health ?? 0
      // Look the way the helicopter was facing.
      if (vehicle || life === view.self.life) { controls.yaw = view.self.yaw; controls.pitch = 0 }
    }
    if (heli && heli.health < hull) { hud.hurt(); sound.hurt() }
    hull = heli?.health ?? 0
    sound.listen(view.self.pos, controls.flying ? view.self.yaw : controls.yaw)
    for (const h of view.helis) sound.rotor(h.id, h.alive ? h.lift : 0, h.pos)
    renderer.render(view, client.rules, controls, dt)
    crosshair.style.transform = `translate(${renderer.aim.x * innerWidth / 2}px, ${-renderer.aim.y * innerHeight / 2}px)`
    const me = view.self
    hud.update(client, view, client.rules, controls.scoresHeld, view.helis.find((h) => openSeat(h, me) !== null))
  }
  requestAnimationFrame(frame)
}

/** Which way to face after spawning. */
function nearestSpawn(spawns: readonly SpawnPoint[], pos: Vec3): SpawnPoint {
  return spawns.reduce((a, b) => (distance(b.pos, pos) < distance(a.pos, pos) ? b : a))
}
