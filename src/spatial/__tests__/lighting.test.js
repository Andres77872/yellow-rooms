import { describe, expect, it } from 'vitest'
import {
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  Frustum,
  Matrix4,
  PerspectiveCamera,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three'
import { Builder, transferBuffers } from '../builder.js'
import { Space } from '../space.js'
import { worlds } from '../catalog.js'
import { generate } from '../generate.js'
import { physicalData } from '../qualification.js'
import { LightTextures } from '../render/lighting/bindings.js'
import { clusterGrid, cellIndex } from '../render/lighting/clusters.js'
import { endpoints, fieldInput, makeField } from '../render/lighting/field.js'
import { coverageLayer, coverageMaterial, primeDepth } from '../render/lighting/depth.js'
import { bounceBudget } from '../render/lighting/bounce.js'
import { TemporalCamera, samples } from '../render/lighting/temporal.js'
import { mirrorBounds, mirrorArea } from '../render/mirrors.js'
import { cutLinks, diffuse, probeLayout, skyRay } from '../render/lighting/irradiance.js'
import { photography } from '../render/lighting/profiles.js'
import { modulation } from '../render/lighting/rig.js'
import { waterPatches, choosePlane } from '../render/lighting/transmission.js'
import { visibleFrom, visibilityAtlas, cubeOffset } from '../render/lighting/visibility.js'
import { LampCache, liveBudget, placeTorch } from '../render/lamps.js'
import { sunLayout } from '../render/sun.js'
import { box } from '../shape.js'

function room() {
  const b = new Builder('office', 'lighting')
  b.start([0, 0, 0], [0, 0, -1])
  b.exit([0, 0, -1], [0, 0, 0])
  return b
}

function cell(grid, pos) {
  const i = cellIndex(grid, ...pos)
  if (i === -1) return []
  return Array.from(grid.indices.subarray(grid.indices[i], grid.indices[i + 1]))
}

describe('World-space light lists', () => {
  it('stores all co-located sources and excludes the floor beyond their range', () => {
    const lights = Array.from({ length: 65 }, (_, i) => ({ p: [i * 0.001, 0, 0], radius: 3, group: 0 }))
    lights.push({ p: [0, 18, 0], radius: 3, group: 0 })
    const grid = clusterGrid(lights, [])
    expect(cell(grid, [0, 0, 0])).toEqual(lights.slice(0, 65).map((l, i) => i))
    expect(cell(grid, [0, 18, 0])).toEqual([65])
    expect(cell(grid, [0, 50, 0])).toEqual([])
    expect(grid.indices.length % grid.width).toBe(0)
    expect(grid.peak).toBe(65)
    expect(cell(clusterGrid([], []), [0, 0, 0])).toEqual([])
  })
  it('keeps the entire swept radius through a rolling door nested on a rotating carriage', () => {
    const b = room()
    b.motion({ pivot: [-1, 0, 3], spin: 1.9, delta: [7, 1, -2] }, () => {
      b.motion({ pivot: [1, -2, 0], roll: 2.2, transient: true, to: 0.46 }, () => {
        b.lamp([3, 2, -1], 0xffffff, 8, 2.8)
      })
    })
    const w = b.finish(),
      grid = clusterGrid(w.lights, w.motions)
    for (let j = 0; j <= 50; j++) {
      const [p] = endpoints(w, j / 50).positions
      for (let axis = 0; axis < 3; axis++)
        for (const sign of [-1, 1]) {
          const sample = p.slice()
          sample[axis] += sign * 2.799
          expect(cell(grid, sample)).toContain(0)
        }
    }
  })
  it('keeps lamp, sun and volume budgets within device capabilities', () => {
    for (const tier of ['off', 'low', 'medium', 'high', 'ultra', 'cinematic']) {
      const { count, side, cols, rows } = liveBudget(tier, 2048)
      expect(cols * rows).toBeGreaterThanOrEqual(count)
      expect(side * Math.max(6 * cols, rows)).toBeLessThanOrEqual(2048)
      const { width, height, tiles } = sunLayout(tier, 2048)
      expect(width).toBeLessThanOrEqual(2048)
      expect(tiles.every((t) => t.x + t.w <= width && t.y + t.w <= height)).toBe(true)
    }
    const volume = probeLayout({ origin: [0, -6, 0], size: [250, 21, 125], step: 3 }, 'ultra', 128)
    expect(volume.n).toBeLessThanOrEqual(1400000)
    expect(Math.max(...volume.dims)).toBeLessThanOrEqual(128)
    const { width, height } = visibilityAtlas(1100, 64, 2048)
    expect(Math.max(width, height)).toBeLessThanOrEqual(2048)
  })
})

describe('Triangle occlusion and diffuse return', () => {
  it('compares all six cube faces and seams against the exact space rays', () => {
    const b = room()
    box(b, 'plaster', [0, -2, 0], 4, 4, 4)
    b.lamp([0, 0, 0], 0xffffff, 5, 7)
    const w = b.finish(),
      space = new Space(w),
      { atlas } = makeField(fieldInput(w, 'medium'))
    const centre = new Vector3()
    for (const x of [-1, 0, 1])
      for (const y of [-1, 0, 1])
        for (const z of [-1, 0, 1]) {
          if (!x && !y && !z) continue
          const ray = new Vector3(x, y, z)
          const k = cubeOffset(atlas, 0, x, y, z)
          expect(Math.abs((atlas.pixels[k] * 7) / 255 - 2)).toBeLessThan(0.035)
          for (const length of [1.86, 2.19]) {
            const end = ray.clone().multiplyScalar(length)
            expect(visibleFrom(atlas, 0, 0, ...end.toArray(), 7)).toBe(space.visible(centre, end))
          }
          expect(atlas.pixels[k + 1]).toBe(atlas.pixels[k])
        }
    space.dispose()
  })
  it('allows light through glass and an opened shutter, never through a closed wall', () => {
    const b = room()
    box(b, 'pane', [0.7, -2, 0], 0.05, 4, 3, 0, 'glass')
    b.motion({ delta: [0, 0, 3.8] }, () => box(b, 'iron', [1.4, -2, 0], 0.08, 4, 3))
    b.lamp([0, 0, 0], 0xff0000, 8, 6)
    const { atlas } = makeField(fieldInput(b.finish(), 'high'))
    expect(visibleFrom(atlas, 0, 0, 2.8, 0, 0, 6)).toBe(false)
    expect(visibleFrom(atlas, 0, 1, 2.8, 0, 0, 6)).toBe(true)
  })
  it('casts the same building onto the two poses of a moving lamp', () => {
    const b = room()
    box(b, 'iron', [1, -1, 0], 0.09, 2, 2)
    b.motion({ delta: [2.8, 0, 0] }, () => b.lamp([0, 0, 0], 0xffffff, 10, 6))
    const { atlas } = makeField(fieldInput(b.finish(), 'medium'))
    expect(visibleFrom(atlas, 0, 0, 2.8, 0, 0, 6)).toBe(false)
    expect(visibleFrom(atlas, 0, 1, 2.8, 0, 0, 6)).toBe(true)
    expect(visibleFrom(atlas, 0, 1, -2.8, 0, 0, 6)).toBe(false)
  })
  it('cuts both directions across a sub-cell divider, preserving a doorway', () => {
    const lattice = { dims: [7, 5, 5], origin: [0, 0, 0], step: [1, 1, 1], n: 175 }
    const entry = 2 + 7 * (2 + 5 * 2)
    const source = new Float32Array(4 * lattice.n)
    source[4 * entry] = 1
    const solve = (closed) => {
      const b = room()
      b.quad('concrete', [2.11, 0, 0], [2.11, 4, 0], [2.11, 4, closed ? 4 : 1.7], [2.11, 0, closed ? 4 : 1.7])
      const walls = cutLinks(lattice, b.finish().bodies, [null, [1, 1, 1]])
      expect(walls[6 * entry]).toBe(closed ? 1 : 0)
      expect(walls[6 * (entry + 1) + 1]).toBe(closed ? 1 : 0)
      return diffuse(lattice, walls, source, 7)[4 * (entry + 1)]
    }
    expect(solve(true)).toBe(0)
    expect(solve(false)).toBeGreaterThan(0.03)
  })
  it('colours the reflected field by the receiving surface and the active circuit', () => {
    const b = room()
    b.tint(0xff2200, () => box(b, 'porcelain', [0, -0.1, 0], 6, 0.1, 6, 0, 'floor'))
    b.lamp([0, 1.6, 0], 0xffffff, 36, 6, { circuit: 1 })
    const { volume } = makeField(fieldInput(b.finish(), 'high'))
    const rgb = [0, 0, 0, 0]
    for (let i = 0; i < volume.n; i++) {
      for (let j = 0; j < 3; j++) rgb[j] += volume.pixels[4 * i + j]
      rgb[3] += volume.pixels[4 * (i + volume.n)]
    }
    expect(rgb[0]).toBeGreaterThan(3 * rgb[1])
    expect(rgb[1]).toBeGreaterThan(rgb[2])
    expect(rgb[2] + rgb[3]).toBe(0)
  })
  it('retains a skylight above a roof while cutting it below the slab', () => {
    const b = room()
    b.data.climate.sun = 0xffffff
    box(b, 'concrete', [0, 3, 0], 28, 0.09, 28)
    b.lamp([0, 2, 0], 0xffffff, 0, 8)
    const { volume: v } = makeField(fieldInput(b.finish(), 'high'))
    const sky = (y) => {
      const [i, j, k] = [0, y, 0].map((value, d) => Math.round((value - v.origin[d]) / v.step[d]))
      return v.pixels[(i + v.dims[0] * (j + v.dims[1] * k)) * 4 + 3]
    }
    expect(sky(5)).toBeGreaterThan(128)
    expect(sky(1)).toBe(0)
  })
})

describe('Directional visibility and optical history', () => {
  it('admits raking sun under an overhang while blocking the normal ray', () => {
    const lattice = { dims: [7, 7, 7], step: [1, 1, 1] }
    const cuts = new Uint16Array(7 * 7 * 7 * 6),
      idx = 3 + 7 * (3 + 7 * 3)
    cuts[idx * 6 + 2] = 1
    expect(skyRay(lattice, cuts, [0, 1, 0])(3, 3, 3, idx)).toBe(false)
    expect(skyRay(lattice, cuts, [-1, 0.17, 0])(3, 3, 3, idx)).toBe(true)
    cuts[idx * 6 + 1] = 1
    expect(skyRay(lattice, cuts, [-1, 0.17, 0])(3, 3, 3, idx)).toBe(false)
    expect(skyRay(lattice, cuts, [0, 0, 0])(3, 3, 3, idx)).toBe(false)
  })
  it('clips a mirror outside the view and pads the visible pane for lens distortion', () => {
    const halves = mirrorBounds([
      { mat: 'mirror', position: [-1, -1, -8, -1, 1, -8, -1, 0, -7, 1, -1, 8, 1, 1, 8, 1, 0, 7] },
    ])
    const eye = new PerspectiveCamera(60, 1, 0.03, 90)
    const clip = eye.projectionMatrix
    const frustum = new Frustum().setFromProjectionMatrix(clip)
    const target = new WebGLRenderTarget(400, 400)
    const area = mirrorArea(halves[0], frustum, clip, target)
    expect(area.z).toBeGreaterThan(100)
    expect(area.z).toBeLessThan(400)
    expect(mirrorArea(halves[1], frustum, clip, target)).toBeNull()
    target.dispose()
  })
  it('uses a centred sequence, always restoring the original projection and inverse', () => {
    const offset = samples.reduce((sum, v) => sum.add(v), new Vector2())
    expect(offset.length()).toBeLessThan(1e-8)
    const eye = new PerspectiveCamera(63, 1.7, 0.043, 225)
    const base = eye.projectionMatrix.clone(),
      inv = eye.projectionMatrixInverse.clone()
    const rt = new WebGLRenderTarget(8, 8, { count: 2 })
    const t = new TemporalCamera(eye, rt, rt, true)
    const s = { preset: 'cinematic', aoQuality: 'ultra', fxaa: true }
    t.configure(s, false)
    t.resize(1931, 1079)
    for (let i = 0; i < samples.length; i++) {
      t.begin(new Vector2())
      expect(eye.projectionMatrix.equals(base)).toBe(false)
      const check = eye.projectionMatrix.clone().multiply(eye.projectionMatrixInverse)
      for (let j = 0; j < 16; j++) expect(check.elements[j]).toBeCloseTo(j % 5 === 0 ? 1 : 0, 8)
      t.end()
      expect(eye.projectionMatrix.equals(base) && eye.projectionMatrixInverse.equals(inv)).toBe(true)
    }
    t.configure(s, true)
    expect(t.enabled).toBe(false)
    expect(bounceBudget(s, false).rays).toBe(0)
    expect(bounceBudget(s, true).rays).toBeGreaterThan(bounceBudget({ ...s, preset: 'ultra' }, true).rays)
    t.dispose()
    rt.dispose()
  })
  it('uses both visibility endpoints for static tubes while moving and blocked sources retain their own budget', () => {
    const b = room()
    for (let i = 0; i < 9; i++)
      b.lamp([0.1 * i, 2, -2], 0xffffff, 14, 6, { span: 1.2, circuit: i < 5 ? 1 : 2 })
    const scene = {},
      w = b.finish(),
      space = new Space(w),
      eye = new PerspectiveCamera(),
      cache = new LampCache(w, true, 8192)
    cache.quality('ultra', 'high')
    cache.bind(makeField(fieldInput(w, 'low')))
    const faces = []
    cache.draw = (r, stage, l, slot = l.slot, shift = 0) => faces.push([l.index, slot, shift])
    const renderer = { getRenderTarget: () => null, setRenderTarget: () => {}, setClearColor: () => {} }
    cache.update(renderer, scene, eye, space, 1, 0, false)
    expect(faces.filter((a) => a[2] !== 0)).toHaveLength(4)
    expect(cache.pairs.every((l) => l.circuit === 1)).toBe(true)
    expect(new Set(faces.map((a) => a[1])).size).toBe(faces.length)
    cache.update(renderer, scene, eye, space, 1.1, 0, false)
    expect(cache.refreshed).toBe(0)
    space.set(1)
    cache.update(renderer, scene, eye, space, 1.2, 0, false)
    expect(cache.pairs.every((l) => l.circuit === 2)).toBe(true)
    expect(cache.pairs.every((l, i) => l.pair === i)).toBe(true)
    cache.dispose()
    space.dispose()
  })
})

describe('Runtime fixtures', () => {
  it('primes only opaque architecture, sharing buffers without affecting the light cameras', () => {
    const group = new Group(),
      material = coverageMaterial()
    const floor = new Mesh(new BufferGeometry(), new MeshBasicMaterial())
    for (const kind of ['mesh', 'rope', 'pane', 'poolwater', 'water', 'glass', 'unbound', 'streamer']) {
      floor.name = kind
      primeDepth(group, floor, material)
    }
    expect(group.children).toHaveLength(0)
    floor.name = 'concrete'
    primeDepth(group, floor, material)
    const [depth] = group.children
    expect(depth.geometry).toBe(floor.geometry)
    expect(depth.renderOrder).toBeLessThan(floor.renderOrder)
    expect(material.depthWrite).toBe(true)
    expect(material.colorWrite).toBe(false)
    expect(depth.layers.mask).toBe(1 << coverageLayer)
    floor.material.transparent = true
    primeDepth(group, floor, material)
    expect(group.children).toHaveLength(1)
    floor.geometry.dispose()
    floor.material.dispose()
    material.dispose()
  })
  it('recovers the hit material after BVH partitioning and pulls a hand torch out of a door', () => {
    const b = room()
    for (let i = -5; i < 6; i++) box(b, i === 0 ? 'brass' : 'concrete', [i * 3, -1, -4], 1.5, 4, 0.1)
    box(b, 'glass', [0, -1, -0.6], 1, 4, 0.04, 0, 'glass')
    box(b, 'veneer', [0.125, -1, 0], 0.02, 4, 1)
    const w = b.finish(),
      space = new Space(w)
    const hit = { normal: new Vector3(), position: new Vector3() }
    const eye = new PerspectiveCamera(),
      torch = new PerspectiveCamera()
    expect(space.beamHit(eye.position, new Vector3(0, 0, -1), 8, hit)).toBe(true)
    expect(w.finishes[hit.finish].mat).toBe('brass')
    expect(hit.normal.z).toBeCloseTo(1)
    expect(hit.distance).toBeCloseTo(3.95)
    placeTorch(torch, eye, space)
    expect(torch.position.x).toBeGreaterThan(0)
    expect(torch.position.x).toBeLessThan(0.115)
    space.dispose()
  })
  it('binds emitting triangles to their own source and omits optical data from the route job', () => {
    const b = room()
    const face = () => b.tri('bulb', [-1, 1, 1], [1, 1, 0], [1, 1, 1], 'detail')
    b.lamp([0, 0, 0], 0xffccaa, 8, 5, {}, face)
    const second = b.lamp([2, 1, 0], 0xffccaa, 5, 4)
    b.diffuser(second, face)
    face()
    box(b, 'concrete', [0, 2, 0], 3, 0.3, 3)
    const w = b.finish(),
      buffers = transferBuffers(w)
    expect([...w.batches.find((t) => t.emitter).emitter]).toEqual([1, 1, 1, 2, 2, 2])
    expect(new Set(buffers).size).toBe(buffers.length)
    expect(physicalData(w).bodies[0]).not.toHaveProperty('finish')
    expect(w.finishes[w.bodies[0].finish[0]].mat).toBe('concrete')
    const clone = structuredClone(w, { transfer: buffers })
    expect(clone.batches.find((t) => t.emitter).emitter[4]).toBe(2)
  })
  it('excludes unpowered lights from live slots and keeps their circuit state in the shared record', () => {
    const b = room()
    for (let i = 0; i < 20; i++) b.lamp([0.05 * i, 1, -1], 0xffffff, 5, 4, { circuit: i === 19 ? 2 : 1 })
    const w = b.finish(),
      cache = new LampCache(w, true, 4096),
      eye = new PerspectiveCamera(),
      space = new Space(w)
    cache.quality('low', 'low')
    expect(cache.select(eye, space, 0, false, false)).toBe(5)
    expect(cache.activeCount).toBe(19)
    space.set(1)
    expect(cache.select(eye, space, 0, false, false)).toBe(1)
    cache.upload()
    expect(cache.ranked[0].index).toBe(19)
    expect(cache.textures.sources.image.data[4]).toBe(0)
    cache.dispose()
    space.dispose()
  })
  it('replaces every field texture on quality changes without disposing the emitter table', () => {
    const b = room()
    b.lamp([0, 1, 0], 0xffffff, 1, 3)
    const f = makeField(fieldInput(b.finish(), 'low'))
    const t = new LightTextures(1)
    const disposed = []
    t.bind(f)
    for (const [k, v] of Object.entries(t.uniforms))
      if (v.value?.isTexture) v.value.addEventListener('dispose', () => disposed.push(k))
    t.bind(f)
    expect(disposed.sort()).toEqual(['bakedShadow', 'cellTable', 'radianceA', 'radianceB'])
    t.dispose()
    expect(disposed.at(-1)).toBe('emitters')
  })
  it('chooses the closest water plane across stacked moving baths, excluding vertical spray', () => {
    const plane = (y) => [0, y, 0, 1, y, 0, 0, y, 1]
    const patches = waterPatches([
      { mat: 'poolwater', group: 1, position: [...plane(0), ...plane(6), 0, 0, 0, 2, 6, 0, 3, 7, 1] },
    ])
    const transforms = [new Matrix4(), new Matrix4().makeTranslation(0, 0.4, 0)]
    expect(patches.length).toBe(2)
    for (const height of [0, 6])
      expect(
        choosePlane(patches, transforms, new Vector3(0, height + 2, 0), new Vector3(0, 0, -1), 0),
      ).toBeCloseTo(height + 0.4)
  })
})

describe('Photographic profiles', () => {
  it('covers every family and has independent camera and air settings', () => {
    expect(Object.keys(photography).sort()).toEqual(Object.keys(worlds).sort())
    const profiles = Object.values(photography)
    for (const key of ['air', 'radiometry'])
      expect(new Set(profiles.map((p) => p[key].join())).size).toBe(profiles.length)
    for (const p of profiles) {
      expect(p.minEv).toBeLessThan(0)
      expect(p.maxEv).toBeGreaterThan(0)
      expect(p.toe).toBeGreaterThan(0)
    }
  })
  it.each(Object.keys(worlds))('keeps a coherent light rig in %s', (family) => {
    const w = generate(family, '0', 1)
    expect(w.lights.some((l) => l.sensor || l.cue || l.follow)).toBe(true)
    expect(w.batches.some((b) => b.emitter)).toBe(true)
    let bad = 0
    for (const b of w.batches)
      if (b.emitter) {
        if (b.emitter.length !== b.position.length / 3) bad++
        for (const id of b.emitter) if (w.lights[id - 1]?.group !== b.group) bad++
      }
    expect(bad).toBe(0)
    expect(w.lights.every((l) => l.radius > 0 && l.power > 0 && Number.isFinite(l.power))).toBe(true)
    for (const cue of new Set(w.lights.map((l) => l.cue).filter(Boolean))) {
      // Parked cars run off the garage changeover. At a fixed switch
      // position they must hold their brightness, even in a long shot.
      if (cue === 'headlights') {
        for (const lamp of w.lights.filter((light) => light.cue === cue)) {
          const levels = [0, 0.24, 0.5, 0.76, 1].map((q) => modulation(lamp, 0, q, false))
          if (lamp.reverse) levels.reverse()
          expect(levels[0]).toBe(0)
          expect(levels.at(-1)).toBe(1)
          expect(levels.every((v, i) => i === 0 || v >= levels[i - 1])).toBe(true)
          expect(modulation(lamp, 12, 0.24, false)).toBe(modulation(lamp, 17, 0.24, false))
          expect(modulation(lamp, 12, 0.24, true)).toBeCloseTo(lamp.reverse ? 0.76 : 0.24)
        }
        continue
      }
      const l = w.lights.find((l) => l.cue === cue)
      const curves = Array.from({ length: 120 }, (_, i) => modulation(l, i * 0.23, 0.24, false))
      expect(curves.every((x) => x >= 0 && x <= 1.5)).toBe(true)
      expect(Math.max(...curves) - Math.min(...curves)).toBeGreaterThan(0.001)
      expect(modulation(l, 12, 0.24, true)).toBe(modulation(l, 17, 0.24, true))
    }
  })
})
