import * as THREE from 'three'

const CAPACITY = 600
const BLASTS = 8

interface Particle {
  pos: THREE.Vector3; vel: THREE.Vector3; spin: THREE.Euler
  size: number; life: number; age: number; gravity: number
}

/** Crumbs, rice grains and blasts. Fixed-size pools: nothing is allocated during play. */
export class Effects {
  readonly root = new THREE.Group()
  #mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.6, 0.6), new THREE.MeshLambertMaterial(), CAPACITY)
  #particles: Particle[] = Array.from({ length: CAPACITY }, () => ({
    pos: new THREE.Vector3(), vel: new THREE.Vector3(), spin: new THREE.Euler(), size: 0, life: 0, age: 1, gravity: 0,
  }))
  #next = 0
  #blasts = Array.from({ length: BLASTS }, () => {
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 14),
      new THREE.MeshBasicMaterial({ color: 0xffc766, transparent: true, depthWrite: false }),
    )
    mesh.visible = false
    this.root.add(mesh)
    return { mesh, age: 1 }
  })
  #nextBlast = 0
  #matrix = new THREE.Matrix4()
  #quaternion = new THREE.Quaternion()
  #scale = new THREE.Vector3()
  #color = new THREE.Color()

  constructor() {
    this.#mesh.frustumCulled = false
    this.#mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    for (let i = 0; i < CAPACITY; i++) {
      this.#mesh.setMatrixAt(i, this.#matrix.makeScale(0, 0, 0))
      this.#mesh.setColorAt(i, this.#color.set(0xffffff))
    }
    this.root.add(this.#mesh)
  }

  emit(
    at: { x: number; y: number; z: number }, count: number, colors: readonly number[],
    { speed = 2, size = 0.04, life = 0.6, gravity = 9, push = { x: 0, y: 0, z: 0 } } = {},
  ): void {
    for (let i = 0; i < count; i++) {
      const index = this.#next
      this.#next = (index + 1) % CAPACITY
      const p = this.#particles[index]!
      p.pos.copy(at)
      p.vel.randomDirection().multiplyScalar(speed * (0.3 + Math.random() * 0.7)).add(push as THREE.Vector3)
      p.spin.set(Math.random() * 6, Math.random() * 6, 0)
      p.size = size * (0.6 + Math.random() * 0.8)
      p.life = life * (0.6 + Math.random() * 0.6)
      p.gravity = gravity
      p.age = 0
      this.#mesh.setColorAt(index, this.#color.set(colors[i % colors.length]!))
    }
    this.#mesh.instanceColor!.needsUpdate = true
  }

  blast(at: { x: number; y: number; z: number }, radius: number): void {
    const b = this.#blasts[this.#nextBlast]!
    this.#nextBlast = (this.#nextBlast + 1) % BLASTS
    b.age = 0
    b.mesh.position.copy(at as THREE.Vector3)
    b.mesh.userData.radius = radius
    b.mesh.visible = true
  }

  update(dt: number): void {
    this.#particles.forEach((p, i) => {
      if (p.age >= p.life) return
      p.age += dt
      p.vel.y -= p.gravity * dt
      p.pos.addScaledVector(p.vel, dt)
      if (p.pos.y < 0.02 && p.gravity > 0) { p.pos.y = 0.02; p.vel.multiplyScalar(0.3); p.vel.y = Math.abs(p.vel.y) }
      p.spin.x += dt * 9
      const s = p.age >= p.life ? 0 : p.size * Math.min(1, (1 - p.age / p.life) * 2)
      this.#matrix.compose(p.pos, this.#quaternion.setFromEuler(p.spin), this.#scale.setScalar(s))
      this.#mesh.setMatrixAt(i, this.#matrix)
    })
    this.#mesh.instanceMatrix.needsUpdate = true
    for (const b of this.#blasts) {
      if (!b.mesh.visible) continue
      b.age += dt / 0.28
      b.mesh.scale.setScalar(b.mesh.userData.radius * (0.25 + 0.75 * Math.sqrt(Math.min(1, b.age))))
      b.mesh.material.opacity = Math.max(0, 0.5 * (1 - b.age))
      if (b.age >= 1) b.mesh.visible = false
    }
  }
}
