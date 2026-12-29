import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export interface Placement { x?: number; y?: number; z?: number; rx?: number; ry?: number; rz?: number }

/**
 * Collects coloured shapes and merges them into a single geometry, so that a model made of
 * dozens of parts still costs one draw call.
 */
export class Builder {
  #parts: THREE.BufferGeometry[] = []

  add(geometry: THREE.BufferGeometry, color: number, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0 }: Placement = {}): this {
    const g = geometry.index ? geometry.toNonIndexed() : geometry
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name)
    g.clearGroups()
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z))
    const c = new THREE.Color(color)
    const count = g.getAttribute('position').count
    const colors = new Float32Array(count * 3)
    for (let i = 0; i < count; i++) c.toArray(colors, i * 3)
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    this.#parts.push(g)
    return this
  }

  box(w: number, h: number, d: number, color: number, at?: Placement): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, at)
  }
  rounded(w: number, h: number, d: number, r: number, color: number, at?: Placement): this {
    return this.add(new RoundedBoxGeometry(w, h, d, 2, r), color, at)
  }
  /** Cylinder with its axis along Z, the direction weapons point. */
  rod(front: number, back: number, length: number, color: number, at: Placement = {}, sides = 16): this {
    const g = new THREE.CylinderGeometry(back, front, length, sides)
    g.rotateX(Math.PI / 2)
    return this.add(g, color, at)
  }
  /** Upright cylinder. */
  cylinder(top: number, bottom: number, height: number, color: number, at?: Placement, sides = 16): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), color, at)
  }
  ball(rx: number, ry: number, rz: number, color: number, at?: Placement, detail = 10): this {
    return this.add(new THREE.SphereGeometry(1, detail, Math.ceil(detail * 0.7)).scale(rx, ry, rz), color, at)
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.#parts)
    for (const p of this.#parts) p.dispose()
    merged.computeBoundingSphere()
    return merged
  }
}
