import { createHash } from 'node:crypto'
import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector3,
} from 'three'
import { describe, expect, it } from 'vitest'
import { Builder, transferBuffers } from '../builder.js'
import { pose } from '../space.js'
import { generate } from '../generate.js'
import { installParts } from '../render/parts.js'
import { partitionCasters } from '../render/shadows.js'
import { collar } from '../worlds/latticeSteel.js'
import { UP } from '../shape.js'

// Recover the actual ends from the rings sent to the GPU. Each first quad
// starts on the UV seam. Ignore the repeated vertex when finding a centre.
function sweeps(data) {
  const runs = []
  for (const { mat, group, position, index, uv } of data.batches) {
    if (!index || (mat !== 'steel' && mat !== 'rubber')) continue
    const vertex = new Vector3()
    const centre = (i, stride) => {
      const sum = new Vector3()
      for (let j = 0; j < stride - 1; j++) sum.add(vertex.fromArray(position, (i + j) * 3))
      return sum.divideScalar(stride - 1)
    }
    for (let i = 0; i < index.length; i += 6) {
      const a = index[i],
        b = index[i + 1]
      if (uv[2 * a + 1] !== 0) continue
      if (!uv[2 * a]) runs.push({ group, start: centre(a, b - a) })
      runs.at(-1).end = centre(b, b - a)
    }
  }
  return runs
}

const key = (x, y, z) => Math.floor(x / 2) * 65536 + Math.floor(y / 2) * 256 + Math.floor(z / 2)
const box = new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5))
const cylinder = new Box3(new Vector3(-1, -0.5, -1), new Vector3(1, 0.5, 1))
function looseEnds(data, runs, amount) {
  const cells = new Map(),
    ends = []
  const transforms = [new Matrix4(), ...data.motions.map((m) => pose(new Matrix4(), m, amount))]
  for (const { form, matrices, group } of data.parts) {
    const square = form === 'box'
    for (let j = 0; j < matrices.length; j += 16) {
      const m = new Matrix4().fromArray(matrices, j).premultiply(transforms[group])
      if (!(m.determinant() > 0)) throw Error('Invalid fitting transform')
      const item = { square, inverse: m.clone().invert() }
      const bounds = (square ? box : cylinder).clone().applyMatrix4(m).expandByScalar(0.001)
      const lo = bounds.min.multiplyScalar(0.5).floor(),
        hi = bounds.max.multiplyScalar(0.5).floor()
      for (let x = lo.x; x <= hi.x; x++)
        for (let y = lo.y; y <= hi.y; y++)
          for (let z = lo.z; z <= hi.z; z++) {
            const id = key(2 * x, 2 * y, 2 * z)
            if (!cells.has(id)) cells.set(id, [])
            cells.get(id).push(item)
          }
      if (form === 'pipe' || form === 'rod')
        for (const y of [-0.5, 0.5]) ends.push({ item, p: new Vector3(0, y, 0).applyMatrix4(m) })
    }
  }
  for (const { group, start, end } of runs) {
    if (start.distanceTo(end) < 0.001) continue // closed drum winding
    for (const p of [start, end]) ends.push({ p: p.clone().applyMatrix4(transforms[group]) })
  }
  const point = new Vector3()
  return ends
    .filter(
      ({ item, p }) =>
        !cells.get(key(p.x, p.y, p.z))?.some((other) => {
          if (item === other) return false
          const { x, y, z } = point.copy(p).applyMatrix4(other.inverse)
          if (Math.abs(y) > 0.501) return false
          return other.square ? Math.max(Math.abs(x), Math.abs(z)) < 0.501 : x * x + z * z < 1.001
        }),
    )
    .map(({ p }) => p.toArray())
}

describe('Lattice suspended plant', () => {
  // The hashes are from the original V2 collision buffers, before adding
  // the service galleries. A cosmetic change must preserve saved positions.
  it.each([
    ['0', 1, '9596220e058daa43'],
    ['12', 1, '63be380558fb3bec'],
    ['56', 1, '869ab8f1a6666c5a'],
    ['0', 4, '13a3802063f88bc5'],
  ])(
    'keeps the complete contact mesh for %s at level %i',
    (seed, level, signature) => {
      const world = generate('lattice', seed, level)
      const hash = createHash('sha256')
      for (const body of world.bodies) hash.update(body.position)
      expect(hash.digest('hex').slice(0, 16)).toBe(signature)
      expect(world.climate.shaftLimits[0]).toBeLessThan(world.storeys[0].y)
      expect(world.climate.shaftLimits[1]).toBeGreaterThan(world.storeys.at(-1).y)
      const buffers = transferBuffers(world)
      expect(new Set(buffers).size).toBe(buffers.length)
      const copy = structuredClone(world, { transfer: buffers })
      for (const batch of copy.batches)
        if (batch.normal) expect(batch.normal.length).toBe(batch.position.length)
      expect(copy.parts.every((p) => p.matrices.length > 0 && p.matrices.length % 16 === 0)).toBe(true)
    },
    30000,
  )

  it.each([1, 4])(
    'seats open stock, elbows and cables in fittings through the stroke at level %i',
    (level) => {
      const data = generate('lattice', '0', level)
      const runs = sweeps(data)
      expect(runs.length).toBeGreaterThan(100)
      for (const amount of [0, 0.5, 1]) expect(looseEnds(data, runs, amount).slice(0, 5)).toEqual([])
    },
    30000,
  )

  it('keeps the suspended structure when menu sizes are passed to the worker', () => {
    const data = generate('lattice', '0', 1, 0, { size: 'medium', levels: 5 })
    expect(data.probes.some((p) => p.type === 'cradle' && data.motions[p.group - 1]?.carry)).toBe(true)
    expect(data.parts.some((p) => p.form === 'pipe')).toBe(true)
    expect(sweeps(data).length).toBeGreaterThan(100)
  }, 30000)

  it('keeps indexed bends and plain faces intact across shadow cell boundaries', () => {
    const group = new Group(),
      material = new MeshBasicMaterial()
    const plain = [0, 1, 0, 32, 1, 1, 32, 2, 2]
    const bent = [-50, 0, -1, -48, 1, 0, -49, 1, 0]
    for (const points of [plain, bent]) {
      const geom = new BufferGeometry()
      if (points === bent) geom.setIndex(Array(1000).fill([2, 0, 1]).flat())
      const vertices = points === bent ? points : Array(1000).fill(points).flat()
      geom.setAttribute('position', new BufferAttribute(new Float32Array(vertices), 3))
      const mesh = new Mesh(geom, material)
      mesh.layers.enable(1)
      group.add(mesh)
    }
    partitionCasters(group, material)
    const casters = group.children.filter((m) => m.layers.isEnabled(1))
    expect(casters.length).toBe(2)
    expect(casters.map((m) => m.geometry.index.count)).toEqual([3000, 3000])
    const [deck, pipe] = casters.map((m) => m.geometry)
    expect(deck.attributes.position).toBe(pipe.attributes.position)
    expect(deck.boundingBox.max.x).toBe(32)
    expect(pipe.boundingBox.max.x).toBe(-48)
    expect([...pipe.index.array.slice(0, 3)]).toEqual([3002, 3000, 3001])
    for (const m of group.children) m.geometry.dispose()
    material.dispose()
  })

  it('retains distant collars and restores near bolt heads on approach', () => {
    const b = new Builder('lattice', 'detail', 1)
    const p = [0, 0, -3]
    b.start([0, 0, 0], p)
    b.exit(p, [0, 0, 0])
    collar(b, 'steel', p, UP, 0.24, 0.2)
    collar(b, 'steel', p, UP, 0.03, 0.08)
    const group = new Group(),
      material = new MeshBasicMaterial()
    const update = installParts(b.finish().parts, [group], { material: () => material })
    const eye = new PerspectiveCamera(73, 1, 0.043, 225)
    const visible = (z) => {
      eye.position.z = z
      update(eye, 1080)
      return group.children.filter((m) => m.visible).map((m) => m.geometry.parameters.radialSegments)
    }
    expect(visible(0)).toEqual([16, 6])
    expect(visible(95)).toEqual([7])
    expect(visible(0)).toEqual([16, 6])
    for (const m of group.children) {
      m.geometry.dispose()
      m.dispose()
    }
    material.dispose()
  })
})
