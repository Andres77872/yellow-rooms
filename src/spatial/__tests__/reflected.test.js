import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Vector3 } from 'three'
import { Builder } from '../builder.js'
import { worlds } from '../catalog.js'
import { generate } from '../generate.js'
import { box } from '../shape.js'
import { Space } from '../space.js'
import { endpoints, fieldInput } from '../render/lighting/field.js'
import { packShared, placeProbes, REACH, sections, unpackShared } from '../render/lighting/probes.js'
import { reflectance } from '../render/lighting/reflectance.js'
import { coarser } from '../render/lighting/tracer.js'
import { traceScene } from '../render/lighting/traceScene.js'

const both = (input) => [endpoints(input, 0), endpoints(input, 1)]
const sceneOf = (world, budget) => {
  const input = fieldInput(world)
  return traceScene(input, both(input), budget)
}
function room() {
  const b = new Builder('office', 'reflected')
  b.start([0, 0, 0], [0, 0, -1])
  b.exit([0, 0, -1], [0, 0, 0])
  return b
}
// The same numbers in every run.
function dice(seed = 1) {
  let x = seed
  return () => (x = (x * 16807) % 2147483647) / 2147483647
}

// The steps of bricksAt and probeAt in the shader, for the fine lattice.
function probeAt({ index, levels }, cell, corner) {
  const [nx, ny, nz] = levels[0].size
  const [x, y, z] = cell.map((c) => c >> 1)
  if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) return -1
  const c = cell.map((v, a) => (v & 1) + corner[a]),
    b = c.map((v) => v >> 1)
  const row = index[4 * (x + nx * (y + ny * z)) + b[1] + 2 * b[2]]
  if (!((row >> b[0]) & 1)) return -1
  return 8 * ((row >>> 2) + (row & b[0])) + (c[0] & 1) + 2 * (c[1] & 1) + 4 * (c[2] & 1)
}
const eight = Array.from({ length: 8 }, (_, i) => [i & 1, (i >> 1) & 1, i >> 2])

describe('Samples of the reflected light', () => {
  it.each(Object.keys(worlds))('surrounds every surface of %s with eight samples', (family) => {
    const world = generate(family, '0', 1),
      layers = both(fieldInput(world, 'low')),
      plan = placeProbes(layers, 'low'),
      [{ origin, step }] = plan.levels,
      random = dice()
    let missing = 0,
      misplaced = 0,
      tried = 0
    for (const { bodies } of layers)
      for (const { position: p } of bodies)
        for (let s = 0; s < p.length; s += 9 * Math.ceil(p.length / 9 / 40)) {
          const u = random(),
            v = random() * (1 - u)
          const at = [0, 1, 2].map((k) => p[s + k] * (1 - u - v) + p[s + 3 + k] * u + p[s + 6 + k] * v)
          const e = [0, 1, 2].map((k) => p[s + 3 + k] - p[s + k]),
            f = [0, 1, 2].map((k) => p[s + 6 + k] - p[s + k])
          const n = new Vector3(...e).cross(new Vector3(...f)).normalize()
          if (!n.lengthSq()) continue
          const side = random() < 0.5 ? -REACH * step[0] : REACH * step[0]
          const q = at.map((x, k) => (x + n.getComponent(k) * side - origin[k]) / step[k]),
            cell = q.map(Math.floor)
          for (const corner of eight) {
            tried++
            const id = probeAt(plan, cell, corner)
            if (id < 0) {
              missing++
              continue
            }
            const brick = plan.bricks[id >> 3]
            const place = [brick & 2047, (brick >>> 11) & 1023, brick >>> 21].map((b, k) => 2 * b + ((id >> k) & 1))
            if (place.some((x, k) => x !== cell[k] + corner[k])) misplaced++
          }
        }
    expect(tried).toBeGreaterThan(1000)
    expect([missing, misplaced]).toEqual([0, 0])
    // Every finish that light bounces off has a measured colour.
    const unknown = reflectance({ mat: 'unheard of' }).join()
    const { finishes } = world
    expect(finishes.filter(({ mat }) => mat && reflectance({ mat })?.join() === unknown)).toEqual([])
  })
  it('leaves the open air to a coarse lattice and grows with the preset, within its limit', () => {
    const b = room()
    box(b, 'plaster', [0, 0, 0], 60, 0.2, 60)
    box(b, 'plaster', [0, 24, 0], 60, 0.2, 60)
    const layers = both(fieldInput(b.finish()))
    const plans = ['low', 'medium', 'high', 'ultra', 'cinematic'].map((tier) => placeProbes(layers, tier))
    for (const [i, plan] of plans.entries()) {
      const [fine, coarse] = plan.levels
      const cell = [0, 12, 0].map((x, a) => Math.floor((x - fine.origin[a]) / fine.step[a]))
      expect(eight.every((corner) => probeAt(plan, cell, corner) === -1)).toBe(true)
      expect(plan.count).toBe(8 * plan.bricks.length)
      expect(8 * coarse.first).toBeLessThanOrEqual([110e3, 150e3, 280e3, 440e3, 640e3][i])
      expect(plan.bricks.length - coarse.first).toBe(coarse.size[0] * coarse.size[1] * coarse.size[2])
      expect(coarse.step[0]).toBeGreaterThanOrEqual(3 * fine.step[0])
      if (i) expect(plan.count).toBeGreaterThan(plans[i - 1].count)
    }
  })
  it('keeps the sections of the texture apart, and one copy of a light that does not change', () => {
    const b = room()
    box(b, 'plaster', [0, 0, 0], 9, 0.2, 9)
    const plan = placeProbes(both(fieldInput(b.finish())), 'high')
    const two = sections(plan, 2),
      one = sections(plan, 1)
    const starts = [...two.light, ...two.walls, two.height * 2048]
    expect(starts[0]).toBe(plan.index.length / 4)
    for (let i = 1; i < starts.length; i++) expect(starts[i] - starts[i - 1]).toBeGreaterThanOrEqual(plan.count)
    expect(one.light[0]).toBe(one.light[1])
    expect(two.height - one.height).toBe(two.stride / 2048)
  })
  it('packs light over the whole range of the lamps', () => {
    const random = dice(7)
    for (let i = 0; i < 4000; i++) {
      const k = 10 ** (random() * 6 - 3),
        rgb = [random() * k, random() * k, random() * k],
        top = Math.max(...rgb)
      unpackShared(packShared(...rgb)).forEach((x, c) => expect(Math.abs(x - rgb[c])).toBeLessThanOrEqual(top / 500))
    }
    expect(unpackShared(packShared(0, 0, 0))).toEqual([0, 0, 0])
    expect(packShared(1, 1, 1)).toBeGreaterThan(0)
  })
})

describe('The scene that the tracer follows', () => {
  // The traversal of the shader. Distance to the first surface at one stop.
  function closest({ nodes, tris }, o, d, stop) {
    const stack = [0]
    let best = Infinity
    while (stack.length) {
      const node = stack.pop()
      if (node >= 0) {
        for (const at of [16 * node, 16 * node + 8]) {
          let near = 0,
            far = best
          for (let k = 0; k < 3; k++) {
            const a = (nodes[at + k] - o[k]) / d[k],
              b = (nodes[at + 4 + k] - o[k]) / d[k]
            near = Math.max(near, Math.min(a, b))
            far = Math.min(far, Math.max(a, b))
          }
          if (near <= far) stack.push(nodes[at + 3])
        }
        continue
      }
      for (let i = -1 - node; ; i++) {
        const [p, u, v] = [0, 4, 8].map((k) => new Vector3().fromArray(tris, 12 * i + k))
        const h = new Vector3(...d).cross(v),
          det = u.dot(h),
          s = new Vector3(...o).sub(p),
          q = s.clone().cross(u),
          a = s.dot(h) / det,
          b = q.dot(new Vector3(...d)) / det,
          t = v.dot(q) / det
        if (det && a >= 0 && b >= 0 && a + b <= 1 && t > 1e-4 && (tris[12 * i + 7] >> stop) & 1) best = Math.min(best, t)
        if (tris[12 * i + 11]) break
      }
    }
    return best
  }
  it('meets the same walls as the player at both stops, and lets glass through', () => {
    const b = room()
    box(b, 'plaster', [0, -2, 0], 8, 4.5, 8)
    box(b, 'pane', [1.4, -2, 0], 0.05, 4, 3, 0, 'glass')
    for (let i = 0; i < 9; i++) box(b, 'wood', [Math.sin(i) * 3, -1 + 0.2 * i, Math.cos(i) * 3], 0.4, 0.3, 0.7, i)
    b.motion({ delta: [0, 0, 2.4], turn: 0.8 }, () => box(b, 'iron', [2.2, -2, 0], 0.08, 4, 2))
    const world = b.finish(),
      space = new Space(world),
      scene = sceneOf(world, 4000),
      random = dice(3),
      hit = { normal: new Vector3(), position: new Vector3() }
    expect(scene.moving).toBe(true)
    let moved = 0
    for (let i = 0; i < 1500; i++) {
      const o = [random() - 0.5, random() - 0.5, random() - 0.5],
        d = new Vector3(random() - 0.5, random() - 0.5, random() - 0.5).normalize()
      const seen = [0, 1].map((stop) => {
        space.set(stop)
        expect(space.beamHit(new Vector3(...o), d, 40, hit)).toBe(true)
        expect(closest(scene, o, d.toArray(), stop)).toBeCloseTo(hit.distance, 3)
        return hit.distance
      })
      if (Math.abs(seen[0] - seen[1]) > 0.01) moved++
    }
    expect(moved).toBeGreaterThan(20)
    space.dispose()
  })
  it('gives each quad one grid of patches per side, whole across its diagonal', () => {
    const b = room()
    b.quad('plaster', [0, 0, 0], [6, 0, 0], [6, 3, 0], [0, 3, 0])
    b.tri('plaster', [0, 0, 2], [1, 0, 2], [0, 1, 2])
    b.quad('pane', [0, 0, 4], [6, 0, 4], [6, 3, 4], [0, 3, 4], 'glass')
    const scene = sceneOf(b.finish(), 800)
    // The glass is not there. The other three triangles make two grids.
    expect(scene.triangles).toBe(3)
    expect(scene.moving).toBe(false)
    const grids = [0, 1].map((id) => {
      const [first, m, n] = scene.quads.subarray(20 * id)
      return { first, count: 2 * m * n, whole: scene.quads[20 * id + 7] }
    })
    expect(grids.map((g) => g.whole).sort()).toEqual([0, 1])
    expect(grids[0].count + grids[1].count).toBe(scene.patches)
    for (const [id, { first, count }] of grids.entries())
      expect(scene.owner.subarray(first, first + count).every((owner) => owner === id)).toBe(true)
    // Sides of about a quarter of a metre, by the budget.
    expect(Math.max(...grids.map((g) => g.count))).toBeGreaterThan(200)
    expect(scene.patches).toBeLessThan(1000)
  })
})

describe('A slow or missing GPU', () => {
  it('steps down as many presets as the work has to shrink', () => {
    expect(coarser('ultra', 1.1)).toBe('high')
    expect(coarser('ultra', 1.9)).toBe('medium')
    expect(coarser('cinematic', 3.9)).toBe('low')
    expect(coarser('low', 1.01)).toBeUndefined()
    expect(coarser('cinematic', 90)).toBeUndefined()
  })

  let workers, jobs
  class FakeWorker extends EventTarget {
    constructor(url) {
      super()
      this.name = String(url).match(/(\w+)\.js/)[1]
      this.sent = []
      workers.push(this)
    }
    postMessage(data) {
      this.sent.push(data)
    }
    terminate() {
      this.gone = true
    }
    answer(data) {
      this.onmessage?.({ data })
      this.dispatchEvent(new Event('message'))
    }
  }
  const data = { lights: [], motions: [], finishes: [], bodies: [], climate: {}, family: 'office' }
  const renderer = { capabilities: { maxTextureSize: 4096 } }
  const named = (name) => workers.filter((w) => w.name === name)
  const settle = () => new Promise((done) => setTimeout(done, 0))

  beforeEach(async () => {
    workers = []
    vi.stubGlobal('Worker', FakeWorker)
    vi.stubGlobal('OffscreenCanvas', class {})
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.resetModules()
    jobs = await import('../jobs.js')
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('takes one tracer from level to level, and drops what an earlier level left', async () => {
    let warm = false
    jobs.warmTracer().then(() => (warm = true))
    await settle()
    expect(warm).toBe(false)
    const [tracer] = named('traceWorker')
    tracer.answer({ opened: true })
    await settle()
    expect(warm).toBe(true)

    // The player leaves the first level while its light is on the way.
    const first = new AbortController(),
      signal = new AbortController().signal
    const gone = jobs.illuminate(data, first.signal, 'high', renderer)
    first.abort()
    expect(await gone).toBeNull()
    const next = jobs.illuminate(data, signal, 'high', renderer, true)
    const [old, stop, job] = tracer.sent
    expect(stop).toEqual({ stop: old.job })
    expect([old.rest, job.rest > 0]).toEqual([0, true])
    tracer.answer({ job: old.job, data: 'the light of the first level' })
    named('fieldWorker')[1].answer({ data: { grid: 1, light: null } })
    tracer.answer({ job: job.job, data: 'light' })
    expect(await next).toEqual({ grid: 1, light: 'light' })
    expect(named('traceWorker')).toHaveLength(1)
    expect(tracer.gone).toBeUndefined()
    expect(named('fieldWorker').every((w) => w.gone && w.sent[0].bake === false)).toBe(true)
  })
  it('solves on the CPU what the GPU cannot, and stops asking after two in a row', async () => {
    const { signal } = new AbortController()
    const level = async (reply) => {
      const from = workers.length
      const result = jobs.illuminate(data, signal, 'low', renderer)
      const tracer = named('traceWorker').at(-1),
        asked = tracer && !tracer.gone
      workers.slice(from).find((w) => w.name === 'fieldWorker').answer({ data: { light: asked ? null : 'cpu' } })
      if (asked) tracer.answer({ job: tracer.sent.at(-1).job, ...reply })
      await settle()
      const last = workers.at(-1)
      if (last.sent[0].bake && !last.gone) last.answer({ data: { light: 'cpu' } })
      return [asked, (await result).light]
    }
    expect(await level({ error: 'too slow' })).toEqual([true, 'cpu'])
    expect(await level({ data: 'gpu' })).toEqual([true, 'gpu'])
    expect(await level({ error: 'too slow' })).toEqual([true, 'cpu'])
    expect(await level({ error: 'lost' })).toEqual([true, 'cpu'])
    expect(named('traceWorker')).toHaveLength(1)
    expect(named('traceWorker')[0].gone).toBe(true)
    expect(await level()).toEqual([false, 'cpu'])
    expect(named('traceWorker')).toHaveLength(1)
  })
  it('does not wait for a tracer that never answers', async () => {
    vi.useFakeTimers()
    const warm = jobs.warmTracer()
    vi.advanceTimersByTime(1000)
    await warm
    vi.useRealTimers()
    // One that breaks fails its job, and the next level starts another.
    const { signal } = new AbortController()
    const result = jobs.illuminate(data, signal, 'low', renderer)
    named('fieldWorker')[0].answer({ data: { light: null } })
    named('traceWorker')[0].onerror({ message: 'no module' })
    await settle()
    named('fieldWorker')[1].answer({ data: { light: 'cpu' } })
    expect((await result).light).toBe('cpu')
    expect(named('traceWorker')[0].gone).toBe(true)
    jobs.warmTracer()
    expect(named('traceWorker')).toHaveLength(2)
  })
})
