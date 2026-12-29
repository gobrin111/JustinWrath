import { type DataConnection, Peer, type PeerOptions } from 'peerjs'
import type { Connection } from './connection.ts'

const PREFIX = 'justinwrath-2-'
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 6
const TIMEOUT_MS = 20_000
const FAST_CHANNEL_ID = 10
const MAX_BACKLOG = 64 * 1024

export class RoomError extends Error {
  readonly code: 'not-found' | 'timeout' | 'network'
  constructor(code: RoomError['code'], message: string) {
    super(message)
    this.code = code
  }
}

class WebRtcConnection implements Connection {
  onReliable: (message: unknown) => void = () => {}
  onUnreliable: (data: ArrayBuffer) => void = () => {}
  onClose: () => void = () => {}
  #conn: DataConnection
  #fast: RTCDataChannel
  #closed = false

  /** `conn` must already be open. */
  constructor(conn: DataConnection) {
    this.#conn = conn
    // PeerJS always retransmits lost data, so add a truly lossy channel beside its own.
    // Both sides declare it with the same id, which needs no further negotiation.
    this.#fast = conn.peerConnection.createDataChannel('fast', {
      negotiated: true, id: FAST_CHANNEL_ID, ordered: false, maxRetransmits: 0,
    })
    this.#fast.binaryType = 'arraybuffer'
    this.#fast.onmessage = (e) => { if (e.data instanceof ArrayBuffer) this.onUnreliable(e.data) }
    conn.on('data', (data) => this.onReliable(data))
    conn.on('close', () => this.#didClose())
    conn.on('error', (e) => console.warn('Peer connection error', e))
    conn.peerConnection.addEventListener('connectionstatechange', () => {
      if (conn.peerConnection?.connectionState === 'failed') this.close()
    })
  }

  sendReliable(message: unknown): void { if (this.#conn.open) this.#conn.send(message) }
  sendUnreliable(data: ArrayBuffer): void {
    // On a congested link, stale updates are worse than missing ones.
    if (this.#fast.readyState === 'open' && this.#fast.bufferedAmount < MAX_BACKLOG) this.#fast.send(data)
  }
  close(): void { this.#conn.close(); this.#didClose() }
  #didClose(): void {
    if (this.#closed) return
    this.#closed = true
    this.onClose()
  }
}

export interface Room { code: string; close(): void }

/** Register a room with the broker and pass on each player who connects. */
export async function openRoom(onConnection: (conn: Connection) => void, options: PeerOptions = {}): Promise<Room> {
  for (let attempt = 0; ; attempt++) {
    const code = randomCode()
    const peer = new Peer(PREFIX + code, options)
    try {
      await opened(peer)
    } catch (e) {
      peer.destroy()
      if ((e as { type?: string }).type === 'unavailable-id' && attempt < 3) continue
      throw toRoomError(e)
    }
    peer.on('connection', (conn) => conn.on('open', () => onConnection(new WebRtcConnection(conn))))
    // Losing the broker doesn't affect current players, but new ones need it.
    let closed = false
    peer.on('error', (e) => console.warn('Broker error', e))
    peer.on('disconnected', () => {
      const retry = () => {
        if (closed || peer.destroyed || !peer.disconnected) return
        peer.reconnect()
        setTimeout(retry, 5000)
      }
      setTimeout(retry, 1000)
    })
    return { code, close: () => { closed = true; peer.destroy() } }
  }
}

export async function connectToRoom(code: string, options: PeerOptions = {}): Promise<Connection> {
  const peer = new Peer(options)
  try {
    await opened(peer)
    const conn = peer.connect(PREFIX + normalizeCode(code), { serialization: 'json', reliable: true })
    await withTimeout(new Promise<void>((resolve, reject) => {
      conn.on('open', resolve)
      conn.on('error', reject)
      peer.on('error', reject)
    }))
    const connection = new WebRtcConnection(conn)
    // The game link is direct now, so free the broker slot. Existing connections survive this.
    peer.disconnect()
    conn.on('close', () => peer.destroy())
    return connection
  } catch (e) {
    peer.destroy()
    throw toRoomError(e)
  }
}

export const normalizeCode = (code: string): string => code.trim().toUpperCase()

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, (b) => CODE_LETTERS[b % CODE_LETTERS.length]).join('')
}

const opened = (peer: Peer): Promise<void> => withTimeout(new Promise((resolve, reject) => {
  peer.once('open', () => resolve())
  peer.on('error', reject)
}))

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new RoomError('timeout', 'Timed out while connecting')), TIMEOUT_MS)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function toRoomError(e: unknown): RoomError {
  if (e instanceof RoomError) return e
  if ((e as { type?: string }).type === 'peer-unavailable') return new RoomError('not-found', 'No such room')
  return new RoomError('network', e instanceof Error ? e.message : String(e))
}
