import * as THREE from 'three'
import { CEILING, HALF_X, HALF_Z, LANTERNS, PLATES, RESTAURANT_BOXES } from '../map/restaurant.ts'
import { Builder } from './build.ts'
import { material } from './models.ts'

const PLATE_COLORS = [0x3f8fd9, 0xc33737, 0xe6a532, 0x4fae5b]

/** Draw the whole level in three meshes: things that cast shadows, things that don't, and glowing lamps. */
export function createRestaurant(): THREE.Group {
  const b = new Builder()
  // The ceiling, outer walls and bar canopy would keep the sun out and leave the room in the dark.
  const shell = new Builder()
  for (const { min, max, color } of RESTAURANT_BOXES) {
    const target = max.y >= CEILING || min.y > 3 || max.y <= 0 ? shell : b
    target.box(max.x - min.x, max.y - min.y, max.z - min.z, color, {
      x: (min.x + max.x) / 2, y: (min.y + max.y) / 2, z: (min.z + max.z) / 2,
    })
  }
  const planks = [0xd4b287, 0xcba679, 0xdab98f, 0xc79f70]
  for (let i = 0; i < HALF_X * 2; i++) {
    shell.box(0.98, 0.01, HALF_Z * 2, planks[(i * 7) % 4]!, { x: -HALF_X + 0.5 + i, y: 0.0005 })
  }
  for (let x = -12; x <= 12; x += 4) shell.box(0.25, 0.3, HALF_Z * 2, 0x3b3230, { x, y: CEILING - 0.15 })

  PLATES.forEach((p, i) => {
    b.cylinder(0.17, 0.11, 0.03, PLATE_COLORS[i % 4]!, { x: p.x, y: p.y + 0.015, z: p.z }, 18)
    if (i % 2) {
      // Two pieces of nigiri
      for (const dz of [-0.05, 0.05]) {
        b.rounded(0.15, 0.05, 0.06, 0.02, 0xfbf8ee, { x: p.x, y: p.y + 0.055, z: p.z + dz })
        b.rounded(0.17, 0.025, 0.065, 0.01, i % 3 ? 0xf0895f : 0xd8433f, { x: p.x, y: p.y + 0.088, z: p.z + dz })
      }
    } else {
      // Three pieces of maki
      for (let k = 0; k < 3; k++) {
        const a = k * 2.1
        const at = { x: p.x + Math.cos(a) * 0.06, z: p.z + Math.sin(a) * 0.06 }
        b.cylinder(0.045, 0.045, 0.06, 0x1c2f22, { ...at, y: p.y + 0.06 }, 14)
        b.cylinder(0.039, 0.039, 0.064, 0xfbf8ee, { ...at, y: p.y + 0.06 }, 14)
        b.cylinder(0.018, 0.018, 0.068, 0xf0895f, { ...at, y: p.y + 0.06 }, 8)
      }
    }
  })

  const glow = new Builder()
  for (const { x, y, z } of LANTERNS) {
    b.cylinder(0.02, 0.02, CEILING - y, 0x0e0e0e, { x, y: (CEILING + y) / 2, z }, 6)
    b.cylinder(0.1, 0.36, 0.22, 0xc33737, { x, y: y + 0.05, z }, 24)
    glow.cylinder(0.3, 0.3, 0.03, 0xfff3d6, { x, y: y - 0.06, z }, 24)
  }

  const level = new THREE.Mesh(b.build(), material)
  const surroundings = new THREE.Mesh(shell.build(), material)
  level.castShadow = level.receiveShadow = surroundings.receiveShadow = true
  const group = new THREE.Group()
  group.add(level, surroundings, new THREE.Mesh(glow.build(), new THREE.MeshBasicMaterial({ vertexColors: true })))
  return group
}
