import * as THREE from 'three'
import type { View } from '../net/client.ts'

const SIZE = 0.62
const PIXELS = 512

/** The launcher's cartoon chef, shrugging. Drawn in code like everything else. */
function drawFace(c: CanvasRenderingContext2D): void {
  const block = (x: number, y: number, w: number, h: number, r: number, color: string, turn = 0) => {
    c.save()
    c.translate(x, y)
    c.rotate(turn)
    c.fillStyle = color
    c.beginPath()
    c.roundRect(-w / 2, -h / 2, w, h, r)
    c.fill()
    c.restore()
  }
  const sky = c.createLinearGradient(0, 0, 0, PIXELS)
  sky.addColorStop(0, '#3f8fd9')
  sky.addColorStop(1, '#bfe6fb')
  c.fillStyle = sky
  c.fillRect(0, 0, PIXELS, PIXELS)
  for (const [x, y, s] of [[70, 235, 1], [440, 250, 1.1]] as const) {
    for (const [dx, dy, r] of [[-28, 6, 20], [0, -6, 28], [30, 6, 20]] as const) {
      c.fillStyle = '#ffffff'
      c.beginPath()
      c.arc(x + dx * s, y + dy * s, r * s, 0, 7)
      c.fill()
    }
  }
  // A chunky maki roll standing on end at each side of him: seaweed, then rice, salmon and cucumber on top
  const oval = (x: number, y: number, rx: number, ry: number, color: string) => {
    c.fillStyle = color
    c.beginPath()
    c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2)
    c.fill()
  }
  for (const x of [118, 394]) {
    c.fillStyle = '#1c3a28'
    c.fillRect(x - 58, 246, 116, PIXELS - 246)
    c.fillStyle = '#2a5139'
    for (const dx of [-40, -12, 22]) c.fillRect(x + dx, 256, 7, PIXELS - 256)
    oval(x, 246, 58, 25, '#1c3a28')
    oval(x, 245, 50, 20, '#fbf8ee')
    oval(x - 9, 245, 19, 9, '#f0895f')
    oval(x + 15, 246, 11, 7, '#8fc25a')
  }
  // Arms out, palms up
  for (const s of [-1, 1]) {
    const x = (d: number) => 256 + s * d
    block(x(150), 445, 130, 62, 22, '#2b3157', s * -0.35)
    block(x(205), 400, 46, 90, 18, '#e2b08a', s * 0.25)
    block(x(217), 345, 62, 50, 16, '#e2b08a', s * 0.25)
    for (let i = 0; i < 4; i++) block(x(196 + i * 15), 312 + i * 4, 12, 44, 6, '#e2b08a', s * 0.25)
    block(x(184), 340, 14, 36, 7, '#cf9873', s * -0.6)
  }
  // Jacket with its black collar
  block(256, 480, 250, 150, 40, '#2b3157')
  block(256, 408, 70, 60, 14, '#cf9873')
  for (const s of [-1, 1]) block(256 + s * 26, 452, 26, 130, 8, '#121216', s * 0.42)
  // Head
  for (const s of [-1, 1]) block(256 + s * 78, 330, 22, 40, 9, '#cf9873')
  block(256, 270, 172, 90, 34, '#17151a')
  block(256, 325, 144, 142, 34, '#e2b08a')
  for (let i = 0; i < 6; i++) block(192 + i * 25, 274 - i * 2, 34, 50 - i * 4, 9, i % 3 === 1 ? '#2b2833' : '#17151a', 0.45)
  for (const s of [-1, 1]) {
    block(256 + s * 34, 308, 36, 7, 3, '#17151a', s * -0.12 - 0.05)
    block(256 + s * 34, 324, 26, 9, 4, '#111114', s * 0.1)
  }
  block(256, 343, 24, 18, 8, '#cf9873')
  // A smug half smile
  c.strokeStyle = '#8f463f'
  c.lineWidth = 7
  c.lineCap = 'round'
  c.beginPath()
  c.moveTo(228, 368)
  c.quadraticCurveTo(262, 382, 288, 361)
  c.stroke()

  c.font = '900 92px "Comic Sans MS", "Comic Neue", system-ui, sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  c.lineJoin = 'round'
  c.lineWidth = 20
  c.strokeStyle = '#e3201b'
  c.fillStyle = '#ffee2e'
  for (const [text, y] of [['SHOW ME', 62], ['PROOF', 160]] as const) {
    c.strokeText(text, 256, y, 470)
    c.fillText(text, 256, y, 470)
  }
}

function drawCross(c: CanvasRenderingContext2D): void {
  c.fillStyle = '#fbf8ee'
  c.fillRect(0, 0, PIXELS, PIXELS)
  c.fillStyle = '#3fa650'
  c.fillRect(196, 76, 120, 360)
  c.fillRect(76, 196, 360, 120)
}

function painted(draw: (c: CanvasRenderingContext2D) => void): THREE.MeshLambertMaterial {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = PIXELS
  draw(canvas.getContext('2d')!)
  const map = new THREE.CanvasTexture(canvas)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  // Lit a little from within, so that packs stand out in dark corners.
  return new THREE.MeshLambertMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.25 })
}

/** Crates that float and turn: the chef on all four sides, a green cross on top and underneath. */
export class HealthPacks {
  readonly root = new THREE.Group()
  #crates: THREE.Mesh[] = []
  #geometry = new THREE.BoxGeometry(SIZE, SIZE, SIZE)
  #materials: THREE.Material[] | null = null
  #time = 0

  update(packs: View['packs'], dt: number): void {
    this.#time += dt
    packs.forEach(({ pos, ready }, i) => {
      let crate = this.#crates[i]
      if (!crate) {
        if (!this.#materials) {
          const [face, cross] = [painted(drawFace), painted(drawCross)]
          this.#materials = [face, face, cross, cross, face, face]
        }
        crate = new THREE.Mesh(this.#geometry, this.#materials)
        crate.scale.setScalar(0.001)
        this.#crates[i] = crate
        this.root.add(crate)
      }
      crate.visible = ready
      // Pops back in when it returns.
      crate.scale.setScalar(ready ? 1 + (crate.scale.x - 1) * Math.exp(-8 * dt) : 0.001)
      crate.position.set(pos.x, pos.y + 0.75 + Math.sin(this.#time * 2 + i) * 0.08, pos.z)
      crate.rotation.y = this.#time * 1.1 + i
    })
  }
}
