import * as THREE from 'three'
import { HALF, PADS } from '../map/sandbox.ts'
import { Builder } from './build.ts'
import { material } from './models.ts'

/** Tatami as far as the eye can see. The mats are 10 m squares, which makes distance and speed easy to read. */
export function createSandbox(): THREE.Group {
  const mat = 10
  const b = new Builder()
  const n = HALF / mat
  const tones = [0xa9bd77, 0x9fb36c, 0xb1c382, 0x98ad66]
  for (let i = -n; i < n; i++) for (let j = -n; j < n; j++) {
    b.add(new THREE.PlaneGeometry(mat, mat).rotateX(-Math.PI / 2), tones[(i & 1) + (j & 1) * 2]!, {
      x: (i + 0.5) * mat, z: (j + 0.5) * mat,
    })
  }
  // Dark cloth borders every 50 m
  for (let i = -4; i <= 4; i++) {
    const width = i === 0 ? 0.7 : 0.4
    b.box(width, 0.02, HALF * 2, 0x2f4a35, { x: i * 50, y: 0.012 }).box(HALF * 2, 0.02, width, 0x2f4a35, { y: 0.012, z: i * 50 })
  }
  for (const { pos } of PADS) {
    b.cylinder(5.6, 5.6, 0.03, 0x2a2829, { x: pos.x, y: 0.02, z: pos.z }, 40)
      .cylinder(5.2, 5.2, 0.03, 0xf4efe4, { x: pos.x, y: 0.03, z: pos.z }, 40)
      .cylinder(4.8, 4.8, 0.03, 0xc33737, { x: pos.x, y: 0.04, z: pos.z }, 40)
    for (const s of [-1, 1]) b.box(0.5, 0.03, 3.6, 0xf4efe4, { x: pos.x + s * 1.2, y: 0.06, z: pos.z })
    b.box(2, 0.03, 0.5, 0xf4efe4, { x: pos.x, y: 0.06, z: pos.z })
  }
  // A low bamboo fence marks the edge
  for (const s of [-1, 1]) for (const y of [0.45, 1]) {
    b.box(HALF * 2, 0.12, 0.12, 0xd2b06a, { y, z: s * (HALF + 0.2) }).box(0.12, 0.12, HALF * 2, 0xd2b06a, { x: s * (HALF + 0.2), y })
  }
  for (let i = -n; i <= n; i++) for (const s of [-1, 1]) {
    b.box(0.2, 1.4, 0.2, 0xa98545, { x: i * mat, y: 0.7, z: s * (HALF + 0.2) })
    b.box(0.2, 1.4, 0.2, 0xa98545, { x: s * (HALF + 0.2), y: 0.7, z: i * mat })
  }
  const field = new THREE.Mesh(b.build(), material)
  const beyond = new THREE.Mesh(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x7f9a5c }))
  beyond.position.y = -0.4

  // A few far hills, so that there is a horizon to fly by
  const hills = new Builder()
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2
    const r = 520 + ((i * 7) % 5) * 28
    const h = 45 + ((i * 11) % 7) * 14
    hills.add(new THREE.ConeGeometry(75 + ((i * 5) % 4) * 18, h, 7), i % 2 ? 0x6f8f74 : 0x7d9b80, { x: Math.cos(a) * r, y: h / 2 - 4, z: Math.sin(a) * r, ry: i })
    if (h > 95) hills.add(new THREE.ConeGeometry(22, h * 0.26, 7), 0xf5f3ec, { x: Math.cos(a) * r, y: h * 0.87 - 3, z: Math.sin(a) * r, ry: i })
  }
  const group = new THREE.Group()
  group.add(beyond, field, new THREE.Mesh(hills.build(), material))
  return group
}
