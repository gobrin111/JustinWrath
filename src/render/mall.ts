import * as THREE from 'three'
import { BLOSSOM, CAT, HANDRAILS, HALF_X, HALF_Z, MALL_SIGNS, MALL_SOLIDS, ROOF, type Sign } from '../map/mall.ts'
import { Builder } from './build.ts'
import { material } from './models.ts'

const GOLD = 0xf2b632

export function createMall(): THREE.Group {
  const solid = new Builder()
  // The roof and outer walls would keep the sun out.
  const shell = new Builder()
  const glass = new Builder()
  for (const s of MALL_SOLIDS) {
    const [minY, maxY] = 'points' in s ? [s.minY, s.maxY] : [s.min.y, s.max.y]
    const target = s.glass ? glass : maxY > ROOF - 0.1 || maxY <= 0 ? shell : solid
    if ('points' in s) {
      const outline = new THREE.Shape(s.points.map((p) => new THREE.Vector2(p.x, -p.z)))
      const g = new THREE.ExtrudeGeometry(outline, { depth: maxY - minY, bevelEnabled: false }).rotateX(-Math.PI / 2)
      target.add(g, s.color, { y: minY })
    } else {
      const { min, max } = s
      target.box(max.x - min.x, maxY - minY, max.z - min.z, s.color, {
        x: (min.x + max.x) / 2, y: (minY + maxY) / 2, z: (min.z + max.z) / 2,
      })
    }
  }
  for (const { from, to } of HANDRAILS) {
    const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z]
    const flat = Math.hypot(dx, dz)
    solid.box(0.12, 0.08, Math.hypot(flat, dy), 0x2a2829, {
      x: from.x + dx / 2, y: from.y + dy / 2, z: from.z + dz / 2,
      ...slope(Math.atan2(dx, dz), -Math.atan2(dy, flat)),
    })
  }
  floorPattern(shell)
  cat(solid)
  blossom(solid)

  // Decorations hang in the light, and casting shadows from them would only clutter the floor.
  dragon(shell, [0xd8262f, GOLD], [[-11, 7.9, -5.5], [-8, 6, -3], [-4, 4.9, -1.5], [-1.2, 6.1, -2], [1, 7.7, -1], [4, 5.6, 1.5], [8, 6.2, 3], [10.5, 7.9, 1]])
  dragon(shell, [0xc21f2b, 0xf7e3c0], [[10, 7.8, -5], [6.5, 6.3, -4.5], [3, 5.1, -4], [-0.5, 6.4, -5], [-3, 7.8, -4.5], [-5.2, 6.4, -4.4], [-5.6, 5.2, -4]])
  dragon(shell, [0x2f8fe0, 0xbfe4ff], [[-2, 7.9, 5], [0.5, 6, 3.6], [3, 5.2, 4.2], [5.5, 6.6, 4.8], [7, 7.9, 3.5]])
  dragon(shell, [0x2fbf4f, 0xd8f7a0], [[11, 7.8, 4], [9.6, 6.2, 0], [8.2, 5.7, -2.5], [5.5, 6.7, -1], [4.8, 7.9, 0.6]])
  for (const [x, y, z] of [[-8, 7, 2], [-5, 6.6, 4.5], [-3.5, 7.2, 1], [0, 7, -6], [1.5, 6.8, 6], [5, 7.3, -6], [8, 7, -4.5], [9.8, 6.9, 4.6], [6, 7.2, 1.8], [-9.5, 6.8, -2.5]] as const) {
    lantern(shell, x, y, z)
  }

  const level = new THREE.Mesh(solid.build(), material)
  level.castShadow = level.receiveShadow = true
  const surroundings = new THREE.Mesh(shell.build(), material)
  surroundings.receiveShadow = true
  const panes = new THREE.Mesh(glass.build(), new THREE.MeshLambertMaterial({
    vertexColors: true, transparent: true, opacity: 0.2, depthWrite: false,
  }))
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(30, 22), new THREE.MeshBasicMaterial({ color: 0xf6fbff }))
  sky.rotation.x = Math.PI / 2
  sky.position.y = ROOF - 0.01
  const group = new THREE.Group()
  group.add(level, surroundings, sky, signage(MALL_SIGNS), panes)
  return group
}

/** Rotation for something along Z that is tilted by `pitch` and then turned by `yaw`. */
function slope(yaw: number, pitch: number): { rx: number; ry: number; rz: number } {
  const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch, yaw, 0, 'YXZ')))
  return { rx: e.x, ry: e.y, rz: e.z }
}

/** Long shards of white and grey stone, like folded paper. */
function floorPattern(b: Builder): void {
  const colors = [0xf7f5f1, 0xa9a7a5, 0xe9dfd2, 0xc4c1bd, 0xffffff, 0xb4b1ae]
  const ends = [-20, -15.5, -12, -7.5, -4, 0.5, 4.5, 8, 12.5, 16, 20]
  let n = 0
  const triangle = (points: [number, number][]) => {
    const shape = new THREE.Shape(points.map(([x, z]) => new THREE.Vector2(x, -z)))
    b.add(new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2), colors[n++ % colors.length]!, { y: 0.004 })
  }
  for (const [z0, z1, shift] of [[-HALF_Z, -4.5, 1.8], [-4.5, 5.5, -2.4], [5.5, HALF_Z, 1.2]] as const) {
    const far = (i: number) => (i === 0 || i === ends.length - 1 ? ends[i]! : ends[i]! + shift * (i % 2 ? 1 : -0.6))
    for (let i = 0; i < ends.length - 1; i++) {
      triangle([[ends[i]!, z0], [ends[i + 1]!, z0], [far(i), z1]])
      triangle([[ends[i + 1]!, z0], [far(i + 1), z1], [far(i), z1]])
    }
  }
  // Pale tiles upstairs would hide nothing, so the upper floor stays plain.
  b.box(HALF_X * 2, 0.002, 0.03, 0x8d8b89, { y: 0.006, z: -4.5 }).box(HALF_X * 2, 0.002, 0.03, 0x8d8b89, { y: 0.006, z: 5.5 })
}

/** A parade dragon draped along a curve: striped scales, a pale belly, fins and a snarling head. */
function dragon(b: Builder, [scales, trim]: [number, number], path: [number, number, number][]): void {
  const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)))
  const length = curve.getLength()
  const count = Math.round(length / 0.22)
  const aim = new THREE.Matrix4()
  const turn = new THREE.Euler()
  const up = new THREE.Vector3(0, 1, 0)
  const place = (at: THREE.Vector3, dir: THREE.Vector3) => {
    aim.lookAt(new THREE.Vector3(), dir, up)
    turn.setFromRotationMatrix(aim)
    return { x: at.x, y: at.y, z: at.z, rx: turn.x, ry: turn.y, rz: turn.z }
  }
  const belly = new THREE.Vector3()
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count
    const at = curve.getPointAt(t)
    const dir = curve.getTangentAt(t)
    const r = 0.3 * Math.min(1, 0.45 + (1 - t) * 4) * Math.min(1, 0.6 + t * 4)
    b.rod(r, r * 0.93, 0.25, i % 3 === 2 ? trim : scales, place(at, dir), 10)
    aim.lookAt(new THREE.Vector3(), dir, up)
    belly.set(0, -1, 0).transformDirection(aim)
    b.rod(r * 0.72, r * 0.72, 0.2, 0xfbeed8, place(at.clone().addScaledVector(belly, r * 0.38), dir), 8)
    if (i % 2 === 0) b.box(0.05, 0.24, 0.18, GOLD, place(at.clone().addScaledVector(belly, -r - 0.06), dir))
  }
  // Head at the end of the path, looking along it and a little down
  const nose = curve.getPointAt(1)
  const dir = curve.getTangentAt(1).setY(-0.15).normalize()
  aim.lookAt(new THREE.Vector3(), dir, up)
  turn.setFromRotationMatrix(aim)
  const part = (w: number, h: number, d: number, color: number, x: number, y: number, z: number) => {
    const p = new THREE.Vector3(x, y, z).applyMatrix4(aim).add(nose)
    b.rounded(w, h, d, 0.04, color, { x: p.x, y: p.y, z: p.z, rx: turn.x, ry: turn.y, rz: turn.z })
  }
  part(0.8, 0.5, 0.75, scales, 0, 0.12, -0.2)
  part(0.62, 0.2, 0.55, scales, 0, 0.1, -0.75)
  part(0.55, 0.12, 0.6, trim, 0, -0.28, -0.6)
  part(0.42, 0.06, 0.5, 0xb3202a, 0, -0.18, -0.6)
  for (const s of [-1, 1]) {
    part(0.2, 0.2, 0.12, 0xffffff, s * 0.25, 0.38, -0.5)
    part(0.09, 0.09, 0.09, 0x111111, s * 0.25, 0.38, -0.57)
    part(0.1, 0.45, 0.1, GOLD, s * 0.28, 0.6, -0.05)
    part(0.12, 0.35, 0.3, GOLD, s * 0.46, 0, 0.05)
    for (const z of [-0.95, -0.7, -0.45]) part(0.07, 0.13, 0.07, 0xffffff, s * 0.22, -0.06, z)
  }
}

function lantern(b: Builder, x: number, y: number, z: number): void {
  b.ball(0.52, 0.36, 0.52, 0xd01f38, { x, y, z }, 16)
    .cylinder(0.24, 0.24, 0.09, GOLD, { x, y: y + 0.35, z }, 14)
    .cylinder(0.24, 0.24, 0.09, GOLD, { x, y: y - 0.35, z }, 14)
    .box(0.12, 0.4, 0.12, GOLD, { x, y: y - 0.6, z })
    .cylinder(0.01, 0.01, ROOF - y - 0.4, 0x777777, { x, y: (ROOF + y + 0.4) / 2, z }, 4)
}

/** A giant pink lucky cat, one paw raised. */
function cat(b: Builder): void {
  const { x, y, z } = CAT
  const pink = 0xf0528c
  b.ball(0.78, 0.8, 0.62, pink, { x, y: y + 0.7, z }, 18)
    .ball(0.64, 0.56, 0.54, pink, { x, y: y + 1.7, z }, 18)
    .ball(0.46, 0.5, 0.2, 0xffd3e4, { x, y: y + 0.66, z: z + 0.5 }, 14)
    .ball(0.2, 0.44, 0.2, pink, { x: x + 0.66, y: y + 1.55, z: z + 0.2 }, 12)
    .ball(0.2, 0.18, 0.24, 0xffd3e4, { x: x + 0.66, y: y + 1.96, z: z + 0.24 }, 12)
    .ball(0.2, 0.34, 0.22, pink, { x: x - 0.6, y: y + 0.75, z: z + 0.34 }, 12)
    .cylinder(0.46, 0.5, 0.1, 0xc33737, { x, y: y + 1.26, z }, 20)
    .ball(0.11, 0.11, 0.11, GOLD, { x, y: y + 1.17, z: z + 0.5 }, 10)
    .rounded(0.34, 0.5, 0.08, 0.04, GOLD, { x, y: y + 0.62, z: z + 0.7, rx: -0.1 })
    .ball(0.05, 0.035, 0.03, 0x5a1f35, { x, y: y + 1.64, z: z + 0.54 })
  for (const s of [-1, 1]) {
    b.add(new THREE.ConeGeometry(0.2, 0.36, 4), pink, { x: x + s * 0.38, y: y + 2.2, z, rz: s * -0.25 })
      .box(0.17, 0.035, 0.03, 0x5a1f35, { x: x + s * 0.24, y: y + 1.78, z: z + 0.5, rz: s * -0.25 })
      .ball(0.3, 0.2, 0.36, pink, { x: x + s * 0.42, y: y + 0.17, z: z + 0.36 }, 12)
  }
}

function blossom(b: Builder): void {
  const { x, y, z } = BLOSSOM
  for (let i = 0; i < 26; i++) {
    const a = i * 2.4
    const r = 0.25 + (i / 26) * 0.95
    const size = 0.26 + ((i * 7) % 5) * 0.04
    b.ball(size, size * 0.8, size, [0xf7a8c8, 0xfbd0e0, 0xef84b0][i % 3]!, {
      x: x + Math.cos(a) * r, y: y + 0.55 - r * 0.45 + ((i * 3) % 4) * 0.12, z: z + Math.sin(a) * r,
    }, 7)
  }
}

/** Every sign shares one texture, so all of them together are a single draw call. */
function signage(signs: readonly Sign[]): THREE.Mesh {
  const [width, row] = [512, 88]
  const texts = [...new Map(signs.map((s) => [s.text, s])).values()]
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = row * texts.length
  const ctx = canvas.getContext('2d')!
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  texts.forEach((s, i) => {
    ctx.fillStyle = s.paper
    ctx.fillRect(0, i * row, width, row)
    ctx.fillStyle = s.ink
    ctx.font = '800 58px system-ui, sans-serif'
    ctx.fillText(s.text, width / 2, i * row + row / 2 + 3, width - 40)
  })
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8

  const positions: number[] = []
  const uvs: number[] = []
  for (const s of signs) {
    const g = new THREE.PlaneGeometry(s.width, s.height).toNonIndexed()
    g.rotateY(s.yaw).translate(s.pos.x, s.pos.y, s.pos.z)
    const i = texts.findIndex((t) => t.text === s.text)
    const uv = g.getAttribute('uv')
    for (let k = 0; k < uv.count; k++) uvs.push(uv.getX(k), 1 - (i + 1 - uv.getY(k)) / texts.length)
    positions.push(...g.getAttribute('position').array)
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map: texture }))
}
