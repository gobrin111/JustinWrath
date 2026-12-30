import * as THREE from 'three'
import { expect, test } from 'vitest'
import { Chef } from '../src/render/models.ts'
import { sweepBody } from '../src/sim/body.ts'
import { vec } from '../src/sim/vec.ts'
import { HeliModel } from '../src/render/heli.ts'
import { createHeli, sweepHeli } from '../src/sim/heli.ts'
import { DEFAULT_RULES } from '../src/sim/rules.ts'
import { seeded } from './fixtures.ts'

/** Fire thousands of thin rays at the real 3D model, and compare with what the game says they hit. */
function compare(pose: { yaw: number; pitch: number; crouched: boolean }) {
  const chef = new Chef(0xffffff)
  chef.pose({ ...pose, speed: 0, onGround: true }, 0)
  chef.root.position.set(3, 1, -2)
  chef.root.rotation.y = pose.yaw
  chef.root.updateMatrixWorld(true)
  const rand = seeded(11)
  const caster = new THREE.Raycaster()
  const count = { both: 0, onlyGame: 0, onlyModel: 0, worst: 0 }
  for (let i = 0; i < 2500; i++) {
    const a = rand() * Math.PI * 2
    const from = new THREE.Vector3(3 + Math.cos(a) * 6, 1 + rand() * 3, -2 + Math.sin(a) * 6)
    const at = new THREE.Vector3(3 + (rand() - 0.5) * 1.4, 1 + rand() * 2, -2 + (rand() - 0.5) * 1.4)
    const dir = at.sub(from).normalize()
    const hits = (d: THREE.Vector3) => { caster.set(from, d); return caster.intersectObject(chef.root, true).length > 0 }
    const model = hits(dir)
    const game = sweepBody(vec(from.x, from.y, from.z), vec(dir.x * 12, dir.y * 12, dir.z * 12), 0, { ...pose, pos: vec(3, 1, -2) }) !== null
    if (model && game) count.both++
    else if (model) count.onlyModel++
    else if (game) {
      count.onlyGame++
      // How far off the model was it? Look for the model in growing circles around the ray.
      const side = new THREE.Vector3(-dir.z, 0, dir.x).normalize()
      const up = new THREE.Vector3().crossVectors(side, dir)
      let miss = 0.02
      search: for (; miss < 0.3; miss += 0.02) for (let k = 0; k < 12; k++) {
        const b = (k / 12) * Math.PI * 2
        const offset = side.clone().multiplyScalar(Math.cos(b)).addScaledVector(up, Math.sin(b)).multiplyScalar(miss / 6)
        if (hits(dir.clone().add(offset).normalize())) break search
      }
      count.worst = Math.max(count.worst, miss)
    }
  }
  return count
}

for (const [name, pose] of Object.entries({
  standing: { yaw: 0, pitch: 0, crouched: false },
  'turned sideways': { yaw: 0.9, pitch: 0, crouched: false },
  'looking up': { yaw: 2.4, pitch: 0.9, crouched: false },
  'looking down': { yaw: -1.8, pitch: -0.9, crouched: false },
  crouching: { yaw: 0.6, pitch: 0.2, crouched: true },
})) {
  test(`hits match the visible model: ${name}`, () => {
    const c = compare(pose)
    console.log(name, c)
    expect(c.both).toBeGreaterThan(400)
    expect(c.onlyGame / c.both, 'hits beside the model').toBeLessThan(0.08)
    expect(c.onlyModel / c.both, 'misses through the model').toBeLessThan(0.05)
    expect(c.worst, 'metres off the model').toBeLessThan(0.1)
  })
}

test('hits match the visible helicopter, apart from its rotor, skids and gun', () => {
  const model = new HeliModel()
  const h = createHeli(240, { pos: vec(0, 0, 0), yaw: 0.7 }, DEFAULT_RULES.heli)
  model.update(h, [], DEFAULT_RULES, null, 0)
  model.root.updateMatrixWorld(true)
  // The hull is the first single mesh; the pods are groups.
  const solid = model.root.children.filter((c) => c.type === 'Group' && c.children.length > 1)
  solid.push(model.root.children.find((c) => c instanceof THREE.Mesh)!)
  const rand = seeded(5)
  const caster = new THREE.Raycaster()
  const count = { both: 0, onlyGame: 0, onlyModel: 0 }
  for (let i = 0; i < 1500; i++) {
    const from = new THREE.Vector3(rand() - 0.5, (rand() - 0.5) * 0.8, rand() - 0.5).normalize().multiplyScalar(20).add(h.pos as THREE.Vector3)
    const dir = new THREE.Vector3((rand() - 0.5) * 9, (rand() - 0.5) * 4 + 0.3, (rand() - 0.5) * 9).add(h.pos as THREE.Vector3).sub(from).normalize()
    caster.set(from, dir)
    const seen = caster.intersectObjects(solid, true).length > 0
    const hit = sweepHeli(vec(from.x, from.y, from.z), vec(dir.x * 40, dir.y * 40, dir.z * 40), 0, h) !== null
    if (seen && hit) count.both++
    else if (seen) count.onlyModel++
    else if (hit) count.onlyGame++
  }
  console.log('helicopter', count)
  expect(count.both).toBeGreaterThan(200)
  expect(count.onlyGame / count.both).toBeLessThan(0.3)
  expect(count.onlyModel / count.both).toBeLessThan(0.1)
})
