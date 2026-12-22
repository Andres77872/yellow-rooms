import { describe, expect, it } from 'vitest'
import { Builder } from '../builder.js'
import { smoothNormals } from '../normals.js'
import { box, courses, dist, plan, polar, sample, skin, springing, TAU, TILES } from '../shape.js'

function sketch() {
  const b = new Builder('office', 'relief')
  b.start([0, 0, 0], [0, 0, -1])
  b.exit([0, 0, -1], [0, 0, 0])
  return b
}
const post = (sides, r = 1, top = 3) =>
  [0, top].map((y) => sample(sides, (t) => polar([0, y, 0], t * TAU, r)))

// Call fn(point, normal, face normal, batch) for every corner of a finish.
function corners(batches, mat, fn) {
  let count = 0
  for (const batch of batches.filter((b) => !mat || b.mat === mat)) {
    const { position: p, normal: n } = batch
    for (let i = 0; i < p.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((k) => [p[i + k], p[i + k + 1], p[i + k + 2]])
      const u = b.map((x, k) => x - a[k]),
        v = c.map((x, k) => x - a[k])
      const face = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const size = Math.hypot(...face)
      for (const k of [0, 3, 6]) {
        const normal = [0, 1, 2].map((q) => n[i + k + q] / 32767)
        fn([p[i + k], p[i + k + 1], p[i + k + 2]], normal, face.map((x) => x / size), batch)
        count++
      }
    }
  }
  return count
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

describe('Smooth curves with hard edges', () => {
  it('rounds a sixteen-sided post across alternating finishes', () => {
    const b = sketch()
    skin(b, (_, j) => (j % 2 ? 'porcelain' : 'lapis'), post(16))
    const { batches } = b.finish()
    expect(new Set(batches.map((x) => x.mat)).size).toBeGreaterThan(1)
    smoothNormals(batches)
    const seen = corners(batches, null, ([x, , z], n, face) => {
      const radial = [x, 0, z].map((q) => q / Math.hypot(x, z))
      expect(Math.abs(dot(n, radial))).toBeGreaterThan(0.9999)
      // The facet itself is a visible 0.2 rad away from the curve.
      expect(Math.abs(dot(face, radial))).toBeLessThan(0.982)
    })
    expect(seen).toBe(16 * 6)
  })
  it('keeps boxes, octagons and long shallow pitches flat', () => {
    const b = sketch()
    box(b, 'wood', [0, 1, 0], 1, 2, 0.4)
    skin(b, 'steel', post(8).map((ring) => ring.map(([x, y, z]) => [x + 5, y, z])))
    // Two roof pitches of four metres that meet at 0.3 rad.
    const eave = 4 * Math.sin(0.15),
      run = 4 * Math.cos(0.15)
    b.quad('brick', [20 - run, 0, 0], [20, eave, 0], [20, eave, 6], [20 - run, 0, 6])
    b.quad('brick', [20, eave, 0], [20 + run, 0, 0], [20 + run, 0, 6], [20, eave, 6])
    const { batches } = b.finish()
    smoothNormals(batches)
    const seen = corners(batches, null, (_, n, face) => expect(dot(n, face)).toBeGreaterThan(0.99999))
    expect(seen).toBeGreaterThan(60)
  })
  it('leaves moving assemblies and swept meshes alone', () => {
    const [low, high] = post(16)
    const half = (from) => {
      const position = []
      for (let j = from; j < from + 8; j++)
        for (const p of [low[j], high[j], high[j + 1], low[j], high[j + 1], low[j + 1]]) position.push(...p)
      return Float32Array.from(position)
    }
    const still = { mat: 'steel', group: 0, position: half(0) },
      moving = { mat: 'steel', group: 1, position: half(8) }
    const own = new Int8Array(still.position.length),
      swept = { mat: 'rubber', group: 0, position: half(0), normal: own }
    smoothNormals([still, moving, swept])
    expect(swept.normal).toBe(own)
    let split = 0
    corners([still, moving], null, ([x, , z], n, face, batch) => {
      // Both halves end on the same edge, but only the inner ones are round.
      if (Math.abs(z) < 1e-6) {
        split++
        expect(dot(n, face)).toBeGreaterThan(0.99999)
      } else expect(Math.abs(n[0] * x + n[2] * z)).toBeGreaterThan(0.9999)
      expect(batch.normal).toHaveLength(batch.position.length)
    })
    expect(split).toBe(12)
  })
})

describe('Tiled layouts', () => {
  // Record the four texture coordinates of every quad of a swept skin.
  function layout(rings, lay) {
    const quads = []
    skin({ quad: (...q) => quads.push({ points: q.slice(1, 5), uv: q[6] }) }, 'porcelain', rings, 'solid', false, lay)
    return quads
  }
  it('gives every course of a flared column a whole number of tiles', () => {
    const density = TILES.porcelain,
      sides = 20
    const rings = sample(18, (t) =>
      sample(sides, (f) => polar([0, 0, 0], f * TAU, 0.52 + 2.4 * t ** 5, t * 6.2)),
    )
    const quads = layout(rings, courses(rings, density))
    const counts = []
    for (let i = 0; i < 18; i++) {
      const band = quads.slice(i * sides, (i + 1) * sides)
      const count = band.at(-1).uv[3][1] * density
      expect(count).toBeCloseTo(Math.round(count), 6)
      // Joints climb straight up: both ends of an edge share a coordinate.
      for (const { uv } of band) {
        expect(uv[0][1]).toBeCloseTo(uv[1][1], 8)
        expect(uv[3][1]).toBeCloseTo(uv[2][1], 8)
      }
      // No tile is stretched or squeezed far enough to look like another one.
      const around = band.reduce((sum, { points: [a, b, c, d] }) => sum + (dist(a, d) + dist(b, c)) / 2, 0)
      const stretch = (around * density) / count
      expect(stretch).toBeGreaterThan(0.64)
      expect(stretch).toBeLessThan(1.5)
      // A course may only change its count where the previous one ends.
      if (counts.length && counts.at(-1) !== Math.round(count)) {
        const row = band[0].uv[0][0] * density
        expect(row).toBeCloseTo(Math.round(row), 6)
        expect(Math.round(count)).toBe(2 * counts.at(-1))
      }
      counts.push(Math.round(count))
    }
    expect(new Set(counts).size).toBeGreaterThan(1)
  })
  it('lays floors on one square grid and vaults from both springing lines', () => {
    const [a, b] = [
      [3.2, -1, 4.7],
      [3.9, -1.4, 4.7],
    ]
    expect([plan(a), plan(b)]).toEqual([
      [3.2, 4.7],
      [3.9, 4.7],
    ])
    const arch = (z, r) => sample(12, (t) => [Math.cos(t * Math.PI) * r, Math.sin(t * Math.PI) * r, z])
    const rings = [arch(0, 2), arch(1, 2.6)]
    const quads = layout(rings, springing(rings))
    for (let j = 0; j < 12; j++) {
      const left = quads[j].uv,
        right = quads[11 - j].uv
      expect(left[0][1]).toBeCloseTo(right[3][1], 8)
      expect(left[1][1]).toBeCloseTo(right[2][1], 8)
    }
    expect(quads[0].uv[0][1]).toBe(0)
  })
  it('keeps the measured lengths of a skin without a layout', () => {
    const rings = [0, 2].map((z) => [
      [0, 0, z],
      [1.5, 0, z],
      [1.5, 1, z],
    ])
    expect(layout(rings, null).map((q) => q.uv)).toEqual([
      [
        [0, 0],
        [2, 0],
        [2, 1.5],
        [0, 1.5],
      ],
      [
        [0, 1.5],
        [2, 1.5],
        [2, 2.5],
        [0, 2.5],
      ],
    ])
  })
})
