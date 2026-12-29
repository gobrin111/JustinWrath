import type { Vec3 } from '../sim/vec.ts'

/** Small synthesised sounds, so there are no audio files to load or license. */
export class Sound {
  #ctx: AudioContext | null = null
  #out!: GainNode
  #noise!: AudioBuffer
  #ear = { pos: { x: 0, y: 0, z: 0 } as Vec3, yaw: 0 }

  /** Browsers only allow sound after a click. */
  unlock(): void {
    if (this.#ctx) { void this.#ctx.resume(); return }
    const ctx = new AudioContext()
    this.#ctx = ctx
    this.#out = ctx.createGain()
    this.#out.gain.value = 0.5
    this.#out.connect(ctx.createDynamicsCompressor()).connect(ctx.destination)
    this.#noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate)
    const data = this.#noise.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  }

  listen(pos: Vec3, yaw: number): void { this.#ear = { pos, yaw } }

  shot(weapon: string, at?: Vec3): void {
    if (weapon === 'ebi-launcher') { this.#tone(150, 45, 0.28, 0.7, at); this.#hiss(700, 0.3, 0.5, at) }
    else { this.#tone(620, 170, 0.08, 0.5, at); this.#hiss(2600, 0.05, 0.35, at) }
  }
  impact(big: boolean, at: Vec3): void {
    if (big) { this.#tone(95, 28, 0.6, 1.1, at); this.#hiss(420, 0.65, 1.2, at) }
    else this.#tone(260, 90, 0.05, 0.25, at)
  }
  hit(headshot: boolean): void { this.#tone(headshot ? 1500 : 950, headshot ? 1500 : 950, 0.05, 0.25) }
  hurt(): void { this.#tone(210, 80, 0.15, 0.6) }
  promote(): void { [660, 880, 1320].forEach((f, i) => this.#tone(f, f, 0.14, 0.3, undefined, i * 0.08)) }

  #tone(from: number, to: number, length: number, volume: number, at?: Vec3, delay = 0): void {
    if (!this.#ctx) return
    const t = this.#ctx.currentTime + delay
    const osc = this.#ctx.createOscillator()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(from, t)
    osc.frequency.exponentialRampToValueAtTime(to, t + length)
    osc.connect(this.#envelope(t, length, volume, at))
    osc.start(t)
    osc.stop(t + length)
  }

  #hiss(cutoff: number, length: number, volume: number, at?: Vec3): void {
    if (!this.#ctx) return
    const t = this.#ctx.currentTime
    const source = this.#ctx.createBufferSource()
    source.buffer = this.#noise
    const filter = this.#ctx.createBiquadFilter()
    filter.frequency.value = cutoff
    source.connect(filter).connect(this.#envelope(t, length, volume, at))
    source.start(t, Math.random() * 0.3, length)
  }

  #envelope(t: number, length: number, volume: number, at?: Vec3): AudioNode {
    const gain = this.#ctx!.createGain()
    const pan = this.#ctx!.createStereoPanner()
    if (at) {
      const { pos, yaw } = this.#ear
      const dx = at.x - pos.x
      const dz = at.z - pos.z
      const d = Math.hypot(dx, at.y - pos.y, dz)
      volume /= 1 + d / 6
      if (d > 0.5) pan.pan.value = (0.7 * (dx * Math.cos(yaw) - dz * Math.sin(yaw))) / d
    }
    gain.gain.setValueAtTime(volume, t)
    gain.gain.exponentialRampToValueAtTime(0.001, t + length)
    gain.connect(pan).connect(this.#out)
    return gain
  }
}
