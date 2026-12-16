import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { Vector3 } from 'three'
import { describe, expect, it } from 'vitest'
const STABLE_IDS = ["office", "sewer", "tower", "lattice", "hotel", "stairwell", "nightlot", "showroom", "poolrooms", "babel", "suburb", "terminal", "theater", "playplace", "train", "house", "funhouse"]
import { worlds, worldId, objective } from '../catalog.js'
import { locationAt, layerAt } from '../layers.js'
import { generate } from '../generate.js'
import { Space, PLAYER, HUNTER } from '../space.js'
import { Navigation } from '../navigation.js'
import { modelURL } from '../render/staticModel.js'

const point = (p) => new Vector3(...p)
const ids = Object.keys(worlds)
const metres = (route) =>
  route.slice(1).reduce((total, node, i) => total + node.p.distanceTo(route[i].p), 0)

function shape(data) {
  const digest = createHash('sha256')
  for (const body of data.bodies) digest.update(new Uint8Array(body.position.buffer))
  return digest.digest('hex')
}

describe('Browser world catalogue', () => {
  it('uses the exact 17 public family ids, never resolves a prototype as a generator', () => {
    expect(ids).toEqual([...STABLE_IDS])
    for (const bad of ['__proto__', 'toString', 'bogus']) {
      expect(worldId(bad)).toBe('sewer')
      expect(() => generate(bad, 'example')).toThrow('Unknown world')
    }
  })
  it('has a physically different layout in every family even with the materials stripped', () => {
    const idsByShape = new Set(ids.map((id) => shape(generate(id, 'catalogue'))))
    expect(idsByShape.size).toBe(ids.length)
  }, 30000)
  it.each(ids)(
    '%s uses local assets, finite support and navigable entrances at both stops',
    (id) => {
      const data = generate(id, '0')
      const space = new Space(data)
      const other = generate(id, '1')
      expect(shape(data)).not.toBe(shape(other))
      // A different trim, sign, decal or object pose cannot satisfy this.
      // The public entrance or the destination must physically move.
      expect(
        point(data.spawn.p).distanceTo(point(other.spawn.p)) +
          point(data.exit.p).distanceTo(point(other.exit.p)),
      ).toBeGreaterThan(0.05)
      expect(data.storeys.length).toBeGreaterThanOrEqual(3)
      expect(objective(data)).toBeTruthy()
      for (const stop of data.storeys) {
        expect(stop.name).toBeTruthy()
        expect(Number.isFinite(stop.y)).toBe(true)
        expect(layerAt(data.storeys, stop.y)).toBe(stop)
      }
      for (const p of [data.spawn.p, data.exit.p]) expect(locationAt(data, point(p))).toBeTruthy()
      for (const batch of data.batches) {
        if (batch.index) {
          expect(batch.position.length % 3).toEqual(0)
          expect(batch.index.length % 3).toEqual(0)
          expect(batch.index.every((v) => v < batch.position.length / 3)).toBe(true)
        } else expect(batch.position.length % 9).toEqual(0)
        expect(batch.position.every(Number.isFinite)).toBe(true)
        expect(batch.uv.length * 3).toEqual(batch.position.length * 2)
        expect(batch.uv.every(Number.isFinite)).toBe(true)
        expect(batch.color.length).toEqual(batch.position.length)
      }
      for (const asset of new Set(data.props.map((p) => p.asset))) {
        const url = modelURL(asset)
        expect(url).toMatch(/^\/(models|worlds)\/[a-z0-9_-]+\/[a-z0-9_-]+\.glb$/)
        expect(existsSync(resolve('public', url.slice(1))), url).toBe(true)
      }
      const nav = new Navigation(space)
      const a = point(data.spawn.p),
        c = point(data.exit.p)
      for (const phase of [0, 1]) {
        space.set(phase)
        expect(space.valid(data.spawn.p)).toBe(true)
        expect(space.valid(data.exit.p)).toBe(true)
        const route = nav.path(a, c)
        expect(metres(route)).toBeGreaterThan(180)
        expect(metres(route)).toBeGreaterThan(1.7 * a.distanceTo(c))
        const elevations = route.map((node) => node.p.y)
        expect(Math.max(...elevations) - Math.min(...elevations)).toBeGreaterThan(6)
        expect(route.at(-1).p.distanceTo(c)).toBeLessThan(0.85)
        expect(metres(nav.path(c, a))).toBeGreaterThan(165)
        expect(new Navigation(space, HUNTER).path(a, c).length).toBeGreaterThan(1)
      }
      space.dispose()
    },
    30000,
  )
  it('bundles one isolated Blender scene per authored prop', () => {
    const root = 'public/worlds/props/'
    const files = JSON.parse(readFileSync(root + 'manifest.json', 'utf8'))
    for (const [key, { bytes, size }] of Object.entries(files)) {
      const file = readFileSync(root + key + '.glb')
      const doc = JSON.parse(file.toString('utf8', 20, 20 + file.readUInt32LE(12)))
      expect(file.toString('ascii', 0, 4)).toBe('glTF')
      expect(file.length).toBe(bytes)
      expect(size.every((m) => m > 0)).toBe(true)
      expect(doc.scenes).toHaveLength(1)
      expect(doc.meshes.length).toBeGreaterThan(0)
      expect(doc.buffers.some((b) => b.uri)).toBe(false)
    }
  })
  it.each([
    ['poolrooms', '64'],
    ['poolrooms', '96'],
    ['hotel', '61'],
    ['hotel', '72'],
    ['lattice', '12'],
    ['lattice', '56'],
    ['stairwell', '30'],
    ['office', '115'],
    ['terminal', '48'],
    ['terminal', '64'],
    ['train', '54'],
  ])(
    'fits narrow or steep regression routes in %s, seed %s',
    (id, seed) => {
      const data = generate(id, seed)
      const s = new Space(data)
      s.set(0)
      for (const agent of [PLAYER, HUNTER]) {
        const nav = new Navigation(s, agent)
        expect(nav.path(point(data.spawn.p), point(data.exit.p)).length).toBeGreaterThan(0)
      }
      s.dispose()
    },
    30000,
  )
})
