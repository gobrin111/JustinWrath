import { Button } from '../sim/player.ts'

const KEYS: Record<string, number> = {
  KeyW: Button.Forward, ArrowUp: Button.Forward, KeyS: Button.Back, ArrowDown: Button.Back,
  KeyA: Button.Left, ArrowLeft: Button.Left, KeyD: Button.Right, ArrowRight: Button.Right,
  // Not Ctrl: Ctrl+W would close the tab.
  Space: Button.Jump, KeyC: Button.Crouch, ShiftLeft: Button.Sprint, KeyR: Button.Reload,
}
const MOUSE = 'Mouse'
/** Long enough that a very quick tap is still seen by a game tick. */
const MIN_PRESS_MS = 35
const MAX_PITCH = 1.55

/** Keyboard and mouse state while the pointer is locked to the canvas. */
export class Controls {
  yaw = 0
  pitch = 0
  sensitivity = 1
  scoresHeld = false
  #held = new Map<string, number>()
  #canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, onLockChange: (locked: boolean) => void) {
    this.#canvas = canvas
    addEventListener('keydown', (e) => {
      if (!this.locked) return
      if (e.code === 'Tab') this.scoresHeld = true
      else if (!(e.code in KEYS)) return
      else if (!e.repeat) this.#held.set(e.code, performance.now())
      e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (e.code === 'Tab') this.scoresHeld = false
      this.#release(e.code)
    })
    addEventListener('mousedown', (e) => { if (this.locked && e.button === 0) this.#held.set(MOUSE, performance.now()) })
    addEventListener('mouseup', (e) => { if (e.button === 0) this.#release(MOUSE) })
    addEventListener('mousemove', (e) => {
      if (!this.locked) return
      this.yaw -= e.movementX * 0.0022 * this.sensitivity
      this.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, this.pitch - e.movementY * 0.0022 * this.sensitivity))
    })
    addEventListener('blur', () => this.#clear())
    document.addEventListener('pointerlockchange', () => {
      this.#clear()
      onLockChange(this.locked)
    })
  }

  get locked(): boolean { return document.pointerLockElement === this.#canvas }

  /** Browsers refuse for about a second after Esc; the player can simply click again. */
  async lock(): Promise<void> { try { await this.#canvas.requestPointerLock() } catch { /* still unlocked */ } }

  get buttons(): number {
    let bits = 0
    for (const key of this.#held.keys()) bits |= key === MOUSE ? Button.Fire : KEYS[key]!
    return bits
  }

  #release(key: string): void {
    const since = this.#held.get(key)
    if (since === undefined) return
    const left = MIN_PRESS_MS - (performance.now() - since)
    if (left <= 0) this.#held.delete(key)
    else setTimeout(() => { if (this.#held.get(key) === since) this.#held.delete(key) }, left)
  }
  #clear(): void { this.#held.clear(); this.scoresHeld = false }
}
