/** A two-lane link to one peer. Implemented over WebRTC and, for the host's own player, in memory. */
export interface Connection {
  /** Ordered and guaranteed: joins, kills, scores. */
  sendReliable(message: unknown): void
  /** Latest-wins and may be dropped: inputs and snapshots. */
  sendUnreliable(data: ArrayBuffer): void
  close(): void
  onReliable: (message: unknown) => void
  onUnreliable: (data: ArrayBuffer) => void
  onClose: () => void
}

export type Schedule = (deliver: () => void, reliable: boolean) => void

class LoopbackEnd implements Connection {
  onReliable: (message: unknown) => void = () => {}
  onUnreliable: (data: ArrayBuffer) => void = () => {}
  onClose: () => void = () => {}
  peer!: LoopbackEnd
  #open = true
  #schedule: Schedule
  constructor(schedule: Schedule) { this.#schedule = schedule }

  sendReliable(message: unknown): void {
    const copy = structuredClone(message)
    if (this.#open) this.#schedule(() => this.peer.#open && this.peer.onReliable(copy), true)
  }
  sendUnreliable(data: ArrayBuffer): void {
    if (this.#open) this.#schedule(() => this.peer.#open && this.peer.onUnreliable(data), false)
  }
  close(): void {
    if (!this.#open) return
    this.#open = false
    this.#schedule(() => {
      if (!this.peer.#open) return
      this.peer.#open = false
      this.peer.onClose()
    }, true)
  }
}

/** Two connected in-memory ends. Tests pass a schedule that adds latency and packet loss. */
export function createLoopback(schedule: Schedule = (deliver) => queueMicrotask(deliver)): [Connection, Connection] {
  const a = new LoopbackEnd(schedule)
  const b = new LoopbackEnd(schedule)
  a.peer = b
  b.peer = a
  return [a, b]
}
