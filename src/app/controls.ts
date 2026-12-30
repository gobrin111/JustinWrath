import type { Input } from '../net/client.ts'
import { Button } from '../sim/player.ts'

const KEYS: Record<string, number> = {
  KeyW: Button.Forward, ArrowUp: Button.Forward, KeyS: Button.Back, ArrowDown: Button.Back,
  KeyA: Button.Left, ArrowLeft: Button.Left, KeyD: Button.Right, ArrowRight: Button.Right,
  // Not Ctrl: Ctrl+W would close the tab.
  Space: Button.Jump, KeyC: Button.Crouch, ShiftLeft: Button.Sprint, KeyR: Button.Reload,
  Digit1: Button.Weapon1, Digit2: Button.Weapon2, Digit3: Button.Weapon3, KeyE: Button.Use, Mouse: Button.Fire, MouseRight: Button.Guard,
}
const MOUSE: Record<number, string> = { 0: 'Mouse', 2: 'MouseRight' }
const MAX_PITCH = 1.55
/** Mouse movement, in radians, that holds the stick fully over for one tick. Matches how fast a helicopter turns. */
const FULL_STICK = { roll: 2.2 / 60, pitch: 1.6 / 60 }
/** A big flick is flown out over the following moments, up to this much. */
const MAX_FLICK = 0.5

/** Keyboard and mouse state while the pointer is locked to the canvas. */
export class Controls {
  yaw = 0
  pitch = 0
  sensitivity = 1
  scoresHeld = false
  /** While piloting, the mouse moves the stick instead of the view. */
  flying = false
  /** Mouse forward lifts the nose, instead of pushing it down like a real stick. */
  mouseLifts = false
  onCameraKey = (): void => {}
  #stick = { roll: 0, pitch: 0 }
  /** A key let go before any game tick read it stays down until one has, so quick taps always count. */
  #held = new Map<string, { read: boolean; released: boolean }>()
  #canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement, onLockChange: (locked: boolean) => void) {
    this.#canvas = canvas
    addEventListener('keydown', (e) => {
      if (!this.locked) return
      if (e.code === 'Tab') this.scoresHeld = true
      else if (e.code === 'KeyV') { if (!e.repeat) this.onCameraKey() }
      else if (!(e.code in KEYS)) return
      else if (!e.repeat) this.#press(e.code)
      e.preventDefault()
    })
    addEventListener('keyup', (e) => {
      if (e.code === 'Tab') this.scoresHeld = false
      this.#release(e.code)
    })
    addEventListener('mousedown', (e) => { if (this.locked && e.button in MOUSE) this.#press(MOUSE[e.button]!) })
    canvas.addEventListener('contextmenu', (e) => e.preventDefault())
    addEventListener('mouseup', (e) => { if (e.button in MOUSE) this.#release(MOUSE[e.button]!) })
    addEventListener('mousemove', (e) => {
      if (!this.locked) return
      if (this.flying) {
        const add = (v: number, by: number) => Math.max(-MAX_FLICK, Math.min(MAX_FLICK, v + by * 0.0026 * this.sensitivity))
        this.#stick.roll = add(this.#stick.roll, e.movementX)
        this.#stick.pitch = add(this.#stick.pitch, this.mouseLifts ? -e.movementY : e.movementY)
        return
      }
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

  /** For the game tick only, once each: this uses up mouse movement and lets go of keys that were tapped. */
  sample(): Input {
    const buttons = this.#buttons()
    if (!this.flying) return { buttons, yaw: this.yaw, pitch: this.pitch }
    const take = (axis: 'roll' | 'pitch') => {
      const part = Math.max(-1, Math.min(1, this.#stick[axis] / FULL_STICK[axis]))
      this.#stick[axis] -= part * FULL_STICK[axis]
      return part
    }
    return { buttons: buttons | Button.Stick, yaw: take('roll'), pitch: take('pitch') }
  }

  #buttons(): number {
    let bits = 0
    for (const [key, state] of this.#held) {
      bits |= KEYS[key]!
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
  #clear(): void { this.#held.clear(); this.scoresHeld = false; this.#stick = { roll: 0, pitch: 0 } }
}
