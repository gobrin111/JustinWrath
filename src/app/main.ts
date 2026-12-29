import { type Match, RoomError, createMatch, joinMatch, roomFromUrl } from '../index.ts'
import { RESTAURANT } from '../map/restaurant.ts'
import type { ClientEvent } from '../net/client.ts'
import { GameRenderer } from '../render/renderer.ts'
import { Controls } from './controls.ts'
import { END_TEXT, Hud, byId } from './hud.ts'
import { Sound } from './sound.ts'

const canvas = byId<HTMLCanvasElement>('game')
const nameInput = byId<HTMLInputElement>('name')
const codeInput = byId<HTMLInputElement>('code')
const status = byId('status')
const buttons = [byId<HTMLButtonElement>('host'), byId<HTMLButtonElement>('join')]
const sound = new Sound()

nameInput.value = localStorage.getItem('name') ?? ''
codeInput.value = roomFromUrl() ?? ''

byId('host').addEventListener('click', () => void start((name) => createMatch({ name, map: RESTAURANT })))
byId('lobby-form').addEventListener('submit', (e) => {
  e.preventDefault()
  if (!codeInput.value.trim()) { status.textContent = 'Enter a room code, or host a match.'; return }
  void start((name) => joinMatch({ name, code: codeInput.value, loadMap }))
})

function loadMap(id: string) {
  if (id !== RESTAURANT.id) throw new Error(`Unknown map "${id}"`)
  return RESTAURANT
}

async function start(connect: (name: string) => Promise<Match>): Promise<void> {
  const name = nameInput.value.trim()
  localStorage.setItem('name', name)
  sound.unlock()
  for (const b of buttons) b.disabled = true
  status.textContent = 'Connecting…'
  try {
    play(await connect(name))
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
  const renderer = new GameRenderer(canvas)
  const hud = new Hud()
  const pause = byId('pause')
  const controls = new Controls(canvas, (locked) => { pause.hidden = locked })
  let running = true
  // Read live on every game tick, so a slow frame rate never swallows a click.
  client.input = controls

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

  const resize = () => renderer.resize(innerWidth, innerHeight)
  addEventListener('resize', resize)
  resize()

  client.on((e: ClientEvent) => {
    renderer.onEvent(e)
    switch (e.type) {
      case 'shot': sound.shot(e.weapon.id, e.local ? undefined : e.origin); break
      case 'impact':
        sound.impact(e.weapon.splash !== null, e.pos)
        // Your direct hits register as you see them land. Splash damage comes through 'hit'.
        if (e.shooter === client.id && e.target !== null) { hud.hit(); sound.hit(false) }
        break
      case 'hit':
        if (e.target === client.id) { hud.hurt(); sound.hurt() }
        else if (e.splash) { hud.hit(); sound.hit(false) }
        break
      case 'kill': hud.kill(client, e.killer, e.victim, e.weapon, e.headshot); break
      case 'tier': if (e.id === client.id) sound.promote(); break
      case 'end':
        running = false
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
  const frame = (): void => {
    if (!running) return
    requestAnimationFrame(frame)
    const now = performance.now()
    const dt = Math.min(0.1, (now - last) / 1000)
    last = now
    const view = client.view(now)
    if (!view.self || !client.rules) return
    if (view.self.alive && view.self.life !== life) {
      life = view.self.life
      const spawn = nearestSpawn(view.self.pos)
      controls.yaw = spawn.yaw
      controls.pitch = 0
    }
    sound.listen(view.self.pos, controls.yaw)
    renderer.render(view, client.rules, controls, dt)
    hud.update(client, view, client.rules, controls.scoresHeld)
  }
  requestAnimationFrame(frame)
}

/** Which way to face after spawning. */
function nearestSpawn(pos: { x: number; z: number }) {
  const d = (s: (typeof RESTAURANT.spawns)[number]) => Math.hypot(s.pos.x - pos.x, s.pos.z - pos.z)
  return RESTAURANT.spawns.reduce((a, b) => (d(b) < d(a) ? b : a))
}
