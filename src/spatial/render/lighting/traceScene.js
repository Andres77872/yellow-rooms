import { BufferAttribute, BufferGeometry } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { ROW, rows } from './probes.js'
import { reflectance } from './reflectance.js'

// Stops of a mechanism in which a surface exists. Fixed walls are in both.
const BOTH = 3

// One list of opaque triangles for both stops. A door contributes a copy at
// each end of its stroke, and a ray keeps the first hit of either stop.
function gather(world, layers, palette) {
  const lists = []
  for (const [i, body] of world.bodies.entries()) {
    if (!body.group) {
      lists.push({ ...body, stops: BOTH })
      continue
    }
    const [first, last] = layers.map((layer) => layer.bodies[i])
    // Doors that only move during the stroke rest at the same place.
    const still = first.position.every((x, j) => Math.abs(x - last.position[j]) < 1e-4)
    if (still) lists.push({ ...first, stops: BOTH })
    else lists.push({ ...first, stops: 1 }, { ...last, stops: 2 })
  }
  for (const list of lists) list.opaque = (t) => palette[list.finish?.[t] ?? 0]
  return lists
}

const length = (p, i, j) => Math.hypot(p[j] - p[i], p[j + 1] - p[i + 1], p[j + 2] - p[i + 2])

// Builder.quad writes the triangles abc and acd one after the other. Join
// them again: a pair needs one grid of patches, and light crosses its
// diagonal without a seam.
function pairs(lists) {
  const quads = []
  let area = 0
  for (const { position: p, opaque, finish, stops } of lists) {
    for (let i = 0; i < p.length; i += 9) {
      const colour = opaque(i / 9)
      if (!colour) continue
      const j = i + 9
      let whole = j < p.length && finish?.[j / 9] === finish?.[i / 9]
      for (let k = 0; whole && k < 3; k++) whole = p[j + k] === p[i + k] && p[j + 3 + k] === p[i + 6 + k]
      const d = whole ? j + 6 : i + 6
      const u = Math.max(length(p, i, i + 3), length(p, d, i + 6))
      const v = Math.max(length(p, i, d), length(p, i + 3, i + 6))
      quads.push({ p, i, d, u, v, whole, colour, stops })
      area += u * v
      if (whole) i = j
    }
  }
  return { quads, area }
}

// Surfaces hold their light in patches, one set per side. The size follows
// from the budget, so a large map gets larger patches and not a longer wait.
export function patchSize(area, budget) {
  return Math.max(0.3, Math.sqrt((2 * area) / budget))
}

// Leaves hold runs of consecutive triangles and inner nodes hold the boxes of
// both children. A step of the ray then reads one node, not two.
export function flatten(bvh) {
  const nodes = []
  const ends = []
  const open = []
  let count = 0
  const attach = (ref, box) => {
    while (open.at(-1)?.children === 2) open.pop()
    const parent = open.at(-1)
    if (!parent) return
    const at = parent.index * 16 + parent.children++ * 8
    for (let k = 0; k < 3; k++) {
      nodes[at + k] = box[k]
      nodes[at + 4 + k] = box[3 + k]
    }
    nodes[at + 3] = ref
  }
  // A child that never arrives keeps a box that no ray can enter.
  const missing = [1e30, 1e30, 1e30, -1, -1e30, -1e30, -1e30, 0]
  const branch = (box) => {
    attach(count, box)
    open.push({ index: count++, children: 0 })
    nodes.push(...missing, ...missing)
  }
  bvh.traverse((depth, isLeaf, box, offset, size) => {
    if (!isLeaf || !count) branch(box)
    if (!isLeaf) return
    attach(-1 - offset, box)
    ends.push(offset + size - 1)
  })
  return { nodes, count, ends }
}

// Everything that the shaders need to follow light through one level.
export function traceScene(world, layers, budget = 400000) {
  const palette = (world.finishes?.length ? world.finishes : [{ mat: null }]).map(reflectance)
  const { quads, area } = pairs(gather(world, layers, palette))
  const size = patchSize(area, budget)
  const count = quads.reduce((n, q) => n + (q.whole ? 2 : 1), 0)
  const position = new Float32Array(9 * Math.max(1, count))
  const source = new Uint32Array(Math.max(1, count))
  // First patch, grid and reflectance (8 bits per channel) of each quad, and
  // then its corners a, b, c and d. A lone triangle repeats c.
  const table = new Float32Array(ROW * rows(5 * quads.length) * 4)
  let patches = 0,
    t = 0
  for (const [id, q] of quads.entries()) {
    const { p, i, d } = q
    const m = Math.min(4095, Math.max(1, Math.ceil(q.u / size)))
    const n = Math.min(4095, Math.max(1, Math.ceil(q.v / size)))
    const [r, g, b] = q.colour.map((c) => Math.round(255 * Math.min(1, c)))
    const at = id * 20
    table[at] = patches
    table[at + 1] = m
    table[at + 2] = n
    table[at + 3] = r * 65536 + g * 256 + b
    for (const [j, corner] of [i, i + 3, i + 6, d].entries())
      for (let k = 0; k < 3; k++) table[at + 4 + 4 * j + k] = p[corner + k]
    table[at + 7] = Number(q.whole)
    q.first = patches
    q.count = 2 * m * n
    patches += q.count
    for (let half = 0; half < (q.whole ? 2 : 1); half++, t++) {
      position.set(p.subarray(i + 9 * half, i + 9 * half + 9), 9 * t)
      source[t] = 2 * id + half
    }
  }
  const owner = new Uint32Array(ROW * rows(patches))
  for (const [id, q] of quads.entries()) owner.fill(id, q.first, q.first + q.count)

  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(position, 3))
  const bvh = new MeshBVH(geometry, { maxDepth: 30, targetLeafSize: 4 })
  const { nodes, count: inner, ends } = flatten(bvh)
  const index = geometry.index.array
  // First corner and two edges, in the order of the leaves.
  const tris = new Float32Array(ROW * rows(3 * count) * 4)
  for (let k = 0; k < count; k++) {
    const from = index[3 * k] / 3
    const a = 9 * from,
      out = 12 * k
    for (let c = 0; c < 3; c++) {
      tris[out + c] = position[a + c]
      tris[out + 4 + c] = position[a + 3 + c] - position[a + c]
      tris[out + 8 + c] = position[a + 6 + c] - position[a + c]
    }
    tris[out + 3] = source[from]
    tris[out + 7] = quads[source[from] >> 1]?.stops ?? 0
  }
  for (const k of ends) tris[12 * k + 11] = 1
  const packed = new Float32Array(ROW * rows(4 * inner) * 4)
  packed.set(nodes)
  return {
    nodes: packed,
    tris,
    quads: table,
    owner,
    patches,
    size,
    area,
    triangles: count,
    // Many levels keep every wall in place. They need one copy of their light.
    moving: quads.some((q) => q.stops !== BOTH),
  }
}
