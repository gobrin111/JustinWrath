import { Button } from '../sim/player.ts'

const KEYS: Record<string, number> = {
  KeyW: Button.Forward, ArrowUp: Button.Forward, KeyS: Button.Back, ArrowDown: Button.Back,
  KeyA: Button.Left, ArrowLeft: Button.Left, KeyD: Button.Right, ArrowRight: Button.Right,
  // Not Ctrl: Ctrl+W would close the tab.
  Space: Button.Jump, KeyC: Button.Crouch, ShiftLeft: Button.Sprint, KeyR: Button.Reload,
  Digit1: Button.Weapon1, Digit2: Button.Weapon2,
}
const MOUSE = 'Mouse'
const MAX_PITCH = 1.55

/** Keyboard and mouse state while the pointer is locked to the canvas. */
export class Controls {
  yaw = 0
  pitch = 0
  sensitivity = 1
  scoresHeld = false
  /** A key let go before any game tick read it stays down until one has, so quick taps always count. */
  #held = new Map<string, { read: boolean; released: boolean }>()
  #canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, onLockChange: (locked: boolean) => void) {
    this.#canvas = canvas
    addEventListener('keydown', (e) => {
      if (!this.locked) return
      if (e.code === 'Tab') this.scoresHeld = true
      else if (!(e.code in KEYS)) return
      else if (!e.repeat) this.#press(e.code)
      e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (e.code === 'Tab') this.scoresHeld = false
      this.#release(e.code)
    })
    addEventListener('mousedown', (e) => { if (this.locked && e.button === 0) this.#press(MOUSE) })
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

  /** For the game tick only: reading this is what lets go of keys that were tapped. */
  get buttons(): number {
    let bits = 0
    for (const [key, state] of this.#held) {
      bits |= key === MOUSE ? Button.Fire : KEYS[key]!
      state.read = true
      if (state.released) this.#held.delete(key)
    }
    return bits
  }

  #press(key: string): void { this.#held.set(key, { read: false, released: false }) }
  #release(key: string): void {
    const state = this.#held.get(key)
    if (!state) return
    if (state.read) this.#held.delete(key)
    else state.released = true
  }
  #clear(): void { this.#held.clear(); this.scoresHeld = false }
}
