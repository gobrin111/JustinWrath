import { TICK_RATE } from '../sim/rules.ts'

const TICK_MS = 1000 / TICK_RATE
const MAX_CATCH_UP = 30

/** Turns irregular wake-ups into fixed ticks. After a long stall (laptop sleep) it skips ahead. */
export class FixedStep {
  #next: number | null = null
  advance(now: number, step: (due: number) => void): void {
    this.#next ??= now
    if (now - this.#next > MAX_CATCH_UP * TICK_MS) this.#next = now
    while (this.#next <= now) {
      const due = this.#next
      this.#next += TICK_MS
      step(due)
    }
  }
}

/**
 * Browsers slow timers in hidden tabs to about one per second, which would freeze the match for
 * everyone when the host switches tabs. Worker timers are not slowed. Returns a stop function.
 */
export function startTicker(onTick: () => void): () => void {
  const source = `setInterval(() => postMessage(0), ${TICK_MS / 2})`
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }))
  const worker = new Worker(url)
  worker.onmessage = onTick
  return () => {
    worker.terminate()
    URL.revokeObjectURL(url)
  }
}
