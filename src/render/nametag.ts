import * as THREE from 'three'

const FONT = '700 56px system-ui, sans-serif'
const HEIGHT = 80
/** Letters stay this tall in metres up close, and stop shrinking on screen beyond some distance. */
const NEAR_SIZE = 0.26
const FAR_SIZE = 0.036

/** A player's name floating over their head. Walls hide it, so it never gives anyone away. */
export class NameTag {
  readonly sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false }))
  #name = ''
  #aspect = 1
  #at = new THREE.Vector3()

  constructor() {
    this.sprite.visible = false
    // Over the see-through blur of a rotor
    this.sprite.renderOrder = 1
  }

  /** `y` is its height above the feet. `row` stacks tags that share a spot. */
  update(name: string, y: number, camera: THREE.Camera, row = 0): void {
    if (name !== this.#name) this.#draw(name)
    this.sprite.visible = name !== ''
    this.sprite.position.set(0, y, 0)
    const size = Math.max(NEAR_SIZE, this.sprite.getWorldPosition(this.#at).distanceTo(camera.position) * FAR_SIZE)
    this.sprite.position.y += row * size
    this.sprite.scale.set(size * this.#aspect, size, 1)
  }

  #draw(name: string): void {
    this.#name = name
    const canvas = document.createElement('canvas')
    const c = canvas.getContext('2d')!
    c.font = FONT
    canvas.width = Math.ceil(c.measureText(name).width) + 28
    canvas.height = HEIGHT
    // Resizing a canvas resets its settings.
    c.font = FONT
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.lineJoin = 'round'
    c.lineWidth = 12
    c.strokeStyle = '#1b1716'
    c.fillStyle = '#ffffff'
    c.strokeText(name, canvas.width / 2, HEIGHT / 2 + 2)
    c.fillText(name, canvas.width / 2, HEIGHT / 2 + 2)
    this.#aspect = canvas.width / HEIGHT
    const { material } = this.sprite
    material.map?.dispose()
    material.map = new THREE.CanvasTexture(canvas)
    material.map.colorSpace = THREE.SRGBColorSpace
    material.needsUpdate = true
  }

  dispose(): void {
    this.sprite.material.map?.dispose()
    this.sprite.material.dispose()
  }
}
