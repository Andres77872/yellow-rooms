import { describe, expect, it, vi } from 'vitest'
import {
  Box3,
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Vector2,
  Vector3,
  Vector4,
} from 'three'
import { eyeCheck } from '../../../scripts/spatial-clearance.mjs'
import { AudioBus } from '../../audio/AudioBus.js'
import { Builder, transferBuffers } from '../builder.js'
import { worlds } from '../catalog.js'
import { generate } from '../generate.js'
import { Explorer } from '../explorer.js'
import { plate, pin } from '../stock.js'
import { smooth, tube } from '../shape.js'
import { RoomAcoustics } from '../acoustics.js'
import { Fixtures } from '../render/fixtures.js'
import { installParts, partGeometry } from '../render/parts.js'
import { selectVapour } from '../render/lighting/atmosphere.js'
import { Occlusion } from '../render/lighting/contact.js'
import { rainUniforms, underCanopy } from '../render/lighting/rain.js'
import { modulation } from '../render/lighting/rig.js'
import { partitionCasters, PointCasters, shadowFaces } from '../render/shadows.js'
import { Surfaces } from '../render/surface.js'
import { Space } from '../space.js'

function room() {
  const b = new Builder('office', 'fit')
  b.start([0, 0, 0], [0, 0, 1])
  b.exit([0, 0, 9], [0, 0, 8])
  return b
}

describe('Room detail', () => {
  it('retains white before and after a coloured instance across a real buffer transfer', () => {
    const b = room()
    const add = (i) => plate(b, 'fabric', [i, 0, 0], 1, 1, 1)
    add(0)
    b.tint(0x143577, () => add(1))
    add(2)
    pin(b, 'brass', [0, 0, 0], [0, 2, 0], 0.05)
    const data = b.finish()
    const result = structuredClone(data, { transfer: transferBuffers(data) })
    expect(data.parts[0].color.byteLength).toBe(0)
    expect([...result.parts[0].color]).toEqual([255, 255, 255, 20, 53, 119, 255, 255, 255])
    expect(result.parts[1].color).toBeUndefined()
    expect(result.bodies).toHaveLength(0)
  })

  it('culls distant relief by cell and restores the same tint and instance buffer on return', () => {
    const b = room()
    b.relief(8, () => {
      for (const z of [1, 64]) b.tint(0x793742, () => plate(b, 'wood', [0, 0, z], 1, 2, 0.01))
      b.motion({ delta: [0, 0, 64] }, () => plate(b, 'wood', [0, 0, 0], 1, 2, 0.01))
    })
    plate(b, 'wood', [0, 0, 0], 1, 2, 1)
    const { parts } = b.finish()
    expect(parts.map((p) => [p.group, p.range, p.cast])).toEqual([
      [0, 8, false],
      [0, 8, false],
      [1, 0, false],
      [0, 0, true],
    ])
    const mat = new MeshBasicMaterial()
    const groups = [new Group(), new Group()]
    const apply = installParts(parts, groups, { material: () => mat }, mat)
    const [here, there, support] = groups[0].children
    const data = here.instanceMatrix
    const camera = new PerspectiveCamera()
    for (const z of [0, 64, 0]) {
      camera.position.z = z
      apply(camera, 1440)
      expect([here.visible, there.visible, support.visible, groups[1].children[0].visible]).toEqual([
        z === 0,
        z === 64,
        true,
        true,
      ])
      expect(here.instanceMatrix).toBe(data)
      expect(here.instanceColor.normalized).toBe(true)
    }
    for (const group of groups) for (const mesh of group.children) mesh.dispose()
    here.geometry.dispose()
    mat.dispose()
  })

  it('keeps the complete wet query hull including the sides of a vertical discharge', () => {
    const b = room()
    b.data.surface = 'wet'
    const path = [
      [0, 2, 0],
      [0, -1, 0],
    ]
    tube(b, 'water', path, 0.5, 12)
    tube(b, 'steel', path, 0.6, 12)
    const data = b.finish()
    expect(data.bodies).toHaveLength(1)
    expect(data.bodies[0].kind).toBe('fluid')
    expect(data.bodies[0].position.length / 9).toBe(12 * 4)
    expect(data.batches.find((p) => p.mat === 'steel' && p.index).index.length).toBe(12 * 6)
  })

  it.each(['box', 'globe', 'pin', 'tuft'])('shares a finite indexed %s with camera clearance', (form) => {
    const g = partGeometry(form)
    const { normal, uv, position } = g.attributes
    expect(Math.max(...g.index.array)).toBeLessThan(position.count)
    expect(normal.count).toBe(position.count)
    expect(uv.count).toBe(position.count)
    for (const { array } of [position, normal, uv]) expect(array.every(Number.isFinite)).toBe(true)
    g.dispose()
  })

  it('winds the pulley through the actual stroke and respects reduced motion', () => {
    const b = room()
    b.effect('sheave', [1, 2, 3], { radius: 0.4, travel: 1 })
    b.effect('manometer', [0, 0, 0], { heading: 0 })
    const mat = new MeshBasicMaterial(),
      g = new Group()
    const fixtures = new Fixtures(b.finish(), { material: () => mat }, [g])
    const mesh = g.children[0]
    const sample = (index, phase, reduced) => {
      fixtures.update(0, phase, new Vector3(), reduced)
      const matrix = new Matrix4()
      mesh.getMatrixAt(index, matrix)
      return new Vector3(0, 0.5, 0).applyMatrix4(matrix)
    }
    const spoke = sample(0, 0.25, false)
    expect(spoke.x).toBeCloseTo(1 + 0.4 * Math.cos(-smooth(0.25) / 0.4))
    expect(spoke.y).toBeCloseTo(2 + 0.4 * Math.sin(-smooth(0.25) / 0.4))
    expect(sample(0, 1, true)).toEqual(sample(0, 0, false))
    expect(sample(6, 1, true).z).toBeLessThan(0)
    expect(sample(6, 0, true).z).toBeGreaterThan(0)
    mesh.geometry.dispose()
    mesh.dispose()
    mat.dispose()
  })

  it('moves steam with the eased tide and fades the last bank before changing the selection', () => {
    const positions = Array.from({ length: 6 }, () => new Vector4())
    const shape = positions.map(() => new Vector2())
    const banks = [0, 2, 4, 6, 8, 10, 10.1].map((x) => ({
      p: [x, -1, 0],
      radius: 1,
      height: 1,
      density: 0.1,
      rise: 2,
    }))
    const choose = (eye) => selectVapour(banks, eye, 0.25, positions, shape)
    expect(choose(new Vector3())).toBe(6)
    expect(positions[0].y).toBeCloseTo(-1 + 2 * smooth(0.25))
    expect(shape[0].y).toBeCloseTo(0.1)
    expect(shape[5].y).toBeLessThan(0.001)
    expect(choose(new Vector3(0, 50, 0))).toBe(0)
  })

  it('turns the pool clock backwards while the train display visits each stop', () => {
    const b = room()
    b.effect('paceClock', [0, 0, 0], { heading: Math.PI / 2 })
    b.effect('trainStop', [0, 0, 0], { heading: 0 })
    const mat = new MeshBasicMaterial()
    const g = new Group()
    const objects = new Fixtures(b.finish(), { material: () => mat }, [g])
    const m = new Matrix4()
    const centre = (mesh) => {
      mesh.getMatrixAt(0, m)
      return new Vector3().setFromMatrixPosition(m)
    }
    const indicators = new Set()
    for (let j = 0; j <= 90; j++) {
      objects.update(15, j / 90, new Vector3())
      indicators.add(Math.round(centre(g.children[1]).z / 0.167))
    }
    expect(centre(g.children[0]).x).toBeLessThan(0)
    expect(indicators).toEqual(new Set([-4, -3, -2, -1, 0, 1, 2, 3, 4]))
    objects.update(15, 0.32, new Vector3(), true)
    expect(centre(g.children[0]).y).toBeGreaterThan(0)
    expect(centre(g.children[1]).z).toBeCloseTo(0.668)
    for (const mesh of g.children) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    mat.dispose()
  })
})

describe('Light and shelter', () => {
  it('keeps both sides of a cube seam and excludes floors beyond a lamp even for a long beam', () => {
    const eye = new Vector3(-17, 9, 14)
    const mask = (x, y, z, w = 0.08) => {
      const box = new Box3().setFromCenterAndSize(
        eye.clone().add(new Vector3(x, y, z)),
        new Vector3(w, 0.08, 0.08),
      )
      return shadowFaces(box, eye, 0.043, 8)
    }
    expect(mask(0, 10, 0, 100)).toBe(0)
    expect(mask(0, 4, 0, 100)).toBe(1 | 2 | 4)
    expect(mask(-4, -4, 4)).toBe(2 | 8 | 16)
    expect(mask(7, 7, -7)).toBe(1 | 4 | 32)
    expect(mask(0, 0, 0)).toBe(0)
    expect(mask(0, 0, -8)).toBe(32)
  })

  it('tracks a carriage across two faces without reparenting it or copying the instanced meshes', () => {
    const world = new Group()
    const groups = [new Group(), new Group()]
    world.add(...groups)
    const geo = new BoxGeometry()
    const depth = new MeshBasicMaterial()
    const mesh = new InstancedMesh(geo, depth, 1)
    mesh.setMatrixAt(0, new Matrix4().makeTranslation(0, 0, 0.13))
    mesh.layers.enable(1)
    groups[1].add(mesh)
    const casters = new PointCasters(groups, depth)
    const camera = new PerspectiveCamera(90, 1, 0.043, 10)
    for (const x of [-3, 3]) {
      groups[1].position.x = x
      casters.update(world)
      casters.select(camera)
      expect(casters.face(x < 0 ? 1 : 0).children).toEqual([mesh])
      expect(casters.face(x < 0 ? 0 : 1).children).toHaveLength(0)
      expect(mesh.parent).toBe(groups[1])
    }
    groups[1].visible = false
    casters.select(camera)
    expect(casters.face(0).children).toHaveLength(0)
    geo.dispose()
    depth.dispose()
    mesh.dispose()
  })

  it('keeps an uncut beam in exactly one shadow cell even when finishes are pooled', () => {
    const group = new Group()
    const geo = new BoxGeometry(),
      depth = new MeshBasicMaterial()
    const n = 1500
    for (const x of [-3, 4]) {
      const batch = new InstancedMesh(geo, new MeshBasicMaterial(), n)
      batch.layers.enable(1)
      for (let i = 0; i < n; i++)
        batch.setMatrixAt(i, new Matrix4().makeScale(120, 1, 1).setPosition(x, i % 17, 0))
      group.add(batch)
    }
    partitionCasters(group, depth)
    expect(group.children).toHaveLength(4)
    for (const m of group.children) {
      expect(m.count).toBe(n)
      expect(m.geometry).toBe(geo)
      expect(m.layers.mask).toBe(m.material === depth ? 2 : 1)
      if (m.material === depth) {
        const x = m.instanceMatrix.array[12]
        expect(m.boundingBox.min.x).toBe(x - 60)
        expect(m.boundingBox.max.x).toBe(x + 60)
        expect(m.boundingSphere.radius).toBeGreaterThan(60)
      }
      m.dispose()
      if (m.material !== depth) m.material.dispose()
    }
    expect(group.children.slice(2).map((m) => m.instanceMatrix.array[12])).toEqual([-3, 4])
    depth.dispose()
    geo.dispose()
  })

  it('clips the reflected view only and restores the direct programme with its live uniforms', () => {
    const surfaces = new Surfaces({ time: { value: 0 } }, 1)
    const direct = surfaces.material('silvered')
    const geometry = new BoxGeometry()
    const a = new Mesh(geometry, direct),
      b = new Mesh(geometry, direct)
    const hidden = new Mesh(geometry, direct)
    hidden.layers.set(1)
    const select = surfaces.reflectionPass(new Group().add(a, b, hidden))
    select(true)
    expect(a.material.defines).toEqual({ CUTOUT: 1 })
    expect(a.material).toBe(b.material)
    expect(hidden.material).toBe(direct)
    expect(a.material.uniforms).toBe(direct.uniforms)
    select(false)
    expect(a.material).toBe(direct)
    expect(a.material.defines).toEqual({})
    // The holes of a net are the only reason to discard in a direct view.
    expect(surfaces.material('mesh').defines).toEqual({ CUTOUT: 1 })
    surfaces.dispose()
    geometry.dispose()
  })

  it('aligns all contact passes with native pixels only at Cinematic and recovers from disabling', () => {
    const ao = new Occlusion(new PerspectiveCamera(), { textures: [] })
    ao.resize(935, 527)
    for (const [preset, aoQuality, width, height, scale] of [
      ['ultra', 'ultra', 468, 264, 0.5],
      ['cinematic', 'ultra', 935, 527, 1],
      ['custom', 'off', 1, 1, 0.5],
      ['custom', 'high', 468, 264, 0.5],
    ]) {
      ao.configure({ preset, aoQuality, shadowQuality: 'ultra' })
      for (const target of [ao.raw, ao.local, ao.resolved])
        expect([target.width, target.height]).toEqual([width, height])
      for (const pass of [ao.trace, ao.horizon, ao.resolve]) expect(pass.u.uScale.value).toBe(scale)
    }
    ao.dispose()
  })

  it('keeps both edges of the bus shelter dry and the opposite sides of the roof exposed', () => {
    const data = generate('nightlot', '0', 1)
    const covers = data.effects.filter((e) => e.type === 'canopy')
    const rain = rainUniforms(data)
    expect(covers.length).toBeGreaterThanOrEqual(4)
    for (const {
      p: [x, y, z],
      width,
      depth,
    } of covers) {
      const q = new Vector3(x, y - 0.3, z)
      expect(underCanopy(rain, q)).toBe(true)
      expect(underCanopy(rain, new Vector3(x + width / 2 - 0.02, y - 0.1, z - depth / 2 + 0.02))).toBe(true)
      expect(underCanopy(rain, new Vector3(x, y + 0.1, z))).toBe(false)
      expect(underCanopy(rain, new Vector3(x + width / 2 + 0.1, y - 0.1, z))).toBe(false)
    }
  })

  it('brings headlights up in sequence and respects steady lighting and reduced motion', () => {
    const lamp = { cue: 'headlights', p: [3, 0, 7], order: 0.45 }
    expect(modulation(lamp, 9, 0.4, false)).toBe(0)
    expect(modulation(lamp, 9, 0.7, false)).toBe(1)
    expect(modulation(lamp, 9, 0.4, true)).toBeCloseTo(0.4)
    expect(modulation({ ...lamp, reverse: true }, 9, 0.4, false, true)).toBeCloseTo(0.6)
  })
})

describe('Head clearance', () => {
  it('restores the camera after leaving a world during a stride, including at zero delta time', () => {
    vi.stubGlobal('addEventListener', () => {})
    vi.stubGlobal('document', new EventTarget())
    try {
      const camera = new PerspectiveCamera(73)
      const player = new Explorer(camera, {}, { phase: 'PLAYING' })
      const pose = { p: [-3, 16, 42], yaw: 1.27, pitch: -0.12 }
      player.place(pose)
      const eye = camera.position.clone()
      const direction = camera.quaternion.clone()
      player.speed = 3.4
      player.applyFrame(0.24)
      expect(camera.position.distanceTo(eye)).toBeGreaterThan(0.01)
      player.place(pose)
      expect(camera.position).toEqual(eye)
      expect(camera.quaternion.toArray()).toEqual(direction.toArray())
      expect(player.headbob.phase).toBe(0)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    ['hotel', '25', { size: 'medium' }, [-27.962, 7.568, -1.371]],
    ['hotel', '12', { size: 'medium' }, [-27.413, 16.334, -11.89]],
    ['nightlot', '0', null, [-41.667, 2.516, -58.376]],
    ['train', '0', null, [28.756, 2.495, -54.191]],
  ])(
    'keeps the recorded %s / %s approach clear of trim at each stop',
    async (id, seed, options, eye) => {
      const data = generate(id, seed, 1, 0, options)
      const space = new Space(data)
      const probe = await eyeCheck(data)
      try {
        for (const t of [0, 0.5, 1]) {
          space.set(t)
          probe.sample(space, { pos: new Vector3(...eye), eye: 0 }, t * 7)
        }
        expect(probe.results()).toEqual({ samples: 3, hits: [] })
      } finally {
        probe.dispose()
        space.dispose()
      }
    },
    20000,
  )
})

describe('Sound behind a door', () => {
  it('reserves silence for the room director and leaves the classic fallback available', () => {
    const bus = {
      started: true,
      tension: 0,
      music: { update: vi.fn() },
      _ambT: 12,
      ambientCues: { update: () => 'distant' },
      _muted: false,
      _stalled: () => false,
      _distantEvent: vi.fn(),
      _ringVoice: vi.fn(),
      _noiseVoice: vi.fn(),
    }
    const update = (distant) => AudioBus.prototype.update.call(bus, 1 / 60, { distant })
    const distant = vi.fn(() => [{ freqs: [222] }, { vol: 0.083 }])
    update(distant)
    expect(bus._noiseVoice).toHaveBeenCalledOnce()
    expect(bus._ringVoice).toHaveBeenCalledOnce()
    update(() => [])
    expect(bus._distantEvent).not.toHaveBeenCalled()
    update(undefined)
    expect(bus._distantEvent).toHaveBeenCalledOnce()
    bus._muted = true
    update(distant)
    expect(distant).toHaveBeenCalledOnce()
  })

  it('uses the current equipment transform, angular position and actual occlusion', () => {
    const data = {
      family: 'lattice',
      level: 1,
      seed: '0',
      effects: [{ type: 'winch', group: 1, p: [0, 0, 0] }],
    }
    const position = new Vector3()
    const player = { camera: { position }, yaw: 0 }
    const move = new Matrix4().makeTranslation(10, 0, 0)
    const space = { data, transforms: [new Matrix4(), move], visible: () => true }
    const sound = new RoomAcoustics(space)
    const event = () => sound.distant(player, { time: 32 })
    const [open, tone] = event()
    expect(open.pan).toBeGreaterThan(0)
    expect(open.at).toBeCloseTo(10 / 343)
    expect(event()[0]).toEqual(open)
    space.visible = () => false
    move.makeTranslation(-10, 0, 0)
    const [shut, muffled] = event()
    expect(shut.pan).toBeLessThan(0)
    expect(shut.vol).toBeLessThan(open.vol)
    expect(muffled.filter.freq).toBeLessThan(tone.filter.freq)
    expect(sound.distant(player, { time: 32, warning: true })).toEqual([])
    expect(sound.distant(player, { time: 32, moving: true })).toEqual([])
    move.makeTranslation(62, 0, 0)
    expect(event()).toEqual([])
  })

  it.each(Object.keys(worlds))(
    'anchors %s to real sources and valid instance transforms',
    (family) => {
      const data = generate(family, '0', 1, 0, { size: 'medium' })
      const acoustics = new RoomAcoustics({ data })
      expect(acoustics.origins.length).toBeGreaterThan(0)
      expect(acoustics.score.length).toBeLessThanOrEqual(3)
      const m = new Matrix4()
      for (const { matrices, form, color } of data.parts) {
        if (color) expect(color.length).toBe((3 * matrices.length) / 16)
        for (let i = 0; i < matrices.length; i += 16) {
          if (!(m.fromArray(matrices, i).determinant() > 0)) throw Error('Collapsed ' + form)
        }
      }
    },
    20000,
  )
})
