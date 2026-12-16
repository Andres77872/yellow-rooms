import { afterEach, describe, expect, it, vi } from 'vitest'
import { Vector3, MeshBasicMaterial, WebGLRenderTarget } from 'three'
import { Settings } from '../../core/Settings.js'
import { GPU_PROFILE_KEY } from '../../render/gpuProfile.js'
import { viewBytes } from '../../render/resources.js'
import { FrameBudget, targetRate } from '../frameBudget.js'
import { requestedWorld, worldIds } from '../catalog.js'
import { forget, readSave, save } from '../checkpoint.js'
import { GameState } from '../../core/GameState.js'
import { Survey } from '../survey.js'
import { footstepDirection } from '../hunter.js'
import { fallbackFigure } from '../render/view.js'
import { stepSurface } from '../sound.js'
import { Space } from '../space.js'
import { Builder } from '../builder.js'
import { deck } from '../shape.js'
import { Cycle } from '../cycle.js'
import { compatibleFrame, PerformanceLog } from '../diagnostics.js'

afterEach(() => vi.unstubAllGlobals())

function storage() {
  const items = new Map()
  const store = { getItem: k => items.get(k) ?? null, setItem: (k, v) => items.set(k, v),
    removeItem: k => items.delete(k) }
  vi.stubGlobal('localStorage', store)
  return store
}

describe('A single game entry', () => {
  it.each([
    ['', 'office'], ['seed=0', 'office'], ['family=%20Tower%20', 'tower'],
    ['family=unknown', 'office'], ['family=toString', 'office'], ['world=unknown', 'sewer'],
    ['world=lattice&family=office', 'lattice'], ['family=babel', 'babel'],
  ])('resolves %s to %s', (query, expected) => {
    expect(requestedWorld(new URLSearchParams(query))).toBe(expected)
  })

  it('accepts all shared IDs without a second catalogue or opt-in', () => {
    for (const id of worldIds)
      expect(requestedWorld(new URLSearchParams({ family: id }))).toBe(id)
  })

  it('keeps unrelated preferences and editor data intact', () => {
    const s = storage()
    s.setItem('yellowrooms.settings', JSON.stringify({ extra: 123, look: 'classic', music: 0.3 }))
    s.setItem('yr-editor-autosave-v1', 'existing')
    const settings = new Settings()
    settings.set('volume', 0.6)
    expect(JSON.parse(s.getItem('yellowrooms.settings'))).toMatchObject({ extra: 123, look: 'classic', music: 0.3 })
    expect(s.getItem('yr-editor-autosave-v1')).toBe('existing')
  })
})

function room() {
  const b = new Builder('office', 'test', 1)
  b.start([0, 0, 0], [0, 0, -1])
  b.exit([0, 0, -3], [0, 0, -4])
  b.storey('Ground', 0)
  b.storey('Upper', 4)
  for (const [i, mat] of ['carpet', 'tiles', 'steel', 'stone'].entries())
    deck(b, mat, [0, 0, -i * 4], [0, 0, -i * 4 - 4], 5)
  deck(b, 'wood', [0, 4, 0], [0, 4, -4], 5)
  return new Space(b.finish())
}

it('keeps a prior good checkpoint and protects rejected poses and exploration', () => {
  const s = storage()
  const space = room()
  const state = Object.assign(new GameState(), { seedText: 'test' })
  const engine = { space, state, cycle: new Cycle(space),
    player: { grounded: true, pos: new Vector3(), yaw: 0, pitch: 0, low: false } }
  expect(save(engine)).toBe(true)
  state.battery = 0.3
  expect(save(engine)).toBe(true)
  expect(readSave('office', true).battery).toBe(1)
  const id = 'yellowrooms.spatial.v2.office'
  s.setItem(id, JSON.stringify({ ...readSave('office'), p: [999, 999, 999] }))
  engine.saveBlocked = true
  expect(save(engine)).toBe(false)
  expect(readSave('office').p[0]).toBe(999)
  engine.saveBlocked = false
  engine.exploring = true
  expect(save(engine)).toBe(false)
  engine.exploring = false
  engine.recoveringSave = true
  expect(save(engine)).toBe(true)
  expect(readSave('office', true).p[0]).toBe(0)
  expect(readSave('sewer')).toBeNull()
  forget('office')
  expect(readSave('office')).toBeNull()
  expect(readSave('office', true)).toBeNull()
  space.dispose()
})

it('uses the actual support material after BVH sorting and across storeys', () => {
  const space = room()
  const at = (y, z, depth = 0) => stepSurface(space, new Vector3(0, y, z), depth)
  expect([at(0, -2), at(0, -6), at(0, -10), at(0, -14)]).toEqual(['carpet', 'tile', 'deck', 'concrete'])
  expect(at(4, -2)).toBe('deck')
  expect(at(4, -2, 0.09)).toBe('tile')
  const lower = new Vector3(0, 0, -2), upper = new Vector3(0, 4, -2)
  expect(footstepDirection(space, lower, lower)).toBe('nearby')
  expect(footstepDirection(space, upper, lower)).toBe('above')
  expect(footstepDirection(space, lower, upper)).toBe('below')
  space.dispose()
})

it('separates discovery by floor, keeps hidden signs secret and bounds the survey', () => {
  const sign = { p: [2, 1, 0], width: 1, type: 'sign', group: 0, name: 'A' }
  const survey = new Survey({ effects: [sign, { ...sign, group: 1 }] })
  survey.remember(2, 1, 0)
  survey.remember(2, 1, 1)
  expect(survey.cells.size).toBe(2)
  for (let i = 0; i < 4000; i++) survey.remember(i, 1, 1)
  expect(survey.cells.size).toBe(3200)
  survey.discover({ visible: () => false }, new Vector3(), 0)
  expect(survey.landmarks.size).toBe(0)
  survey.discover({ visible: () => true }, new Vector3(), 0)
  expect(survey.landmarks.size).toBe(1)
  expect(survey.landmarks.get(sign)).toBe(0)
})

it.each(['stalker', 'husk', 'pursuer'])('can always draw a grounded %s silhouette', kind => {
  const material = new MeshBasicMaterial()
  const { object, height } = fallbackFigure(kind, material)
  const geo = object.geometry
  geo.computeBoundingBox()
  expect(geo.boundingBox.min.y + height / 2).toBeCloseTo(0)
  expect(geo.attributes.position.count).toBe(geo.attributes.surface.count)
  expect(geo.attributes.color.count).toBe(geo.attributes.position.count)
  geo.dispose()
  material.dispose()
})

describe('Adapting to measured costs', () => {
  it('honours manual presets, Cinematic capture and frame caps', () => {
    expect(targetRate('half', 120)).toBe(60)
    expect(targetRate(120, 60)).toBe(60)
    expect(targetRate(30, 144)).toBe(30)
    const s = new Settings()
    const budget = new FrameBudget({ getContext: () => null })
    s.setMany({ preset: 'cinematic', renderScale: 0.7, dynamicRes: true })
    expect(budget.configure(s, 1600, 900, 1)).toBe(0.7)
    expect(budget.dynamic).toBe(false)
    s.set('preset', 'custom')
    budget.configure(s, 1920, 1080, 1)
    expect(budget.dynamic).toBe(true)
    expect(s.get('renderScale')).toBe(0.7)
  })

  it('excludes busy frames, calibrates Auto from GPU samples and never updates the prior profile', () => {
    const store = storage()
    store.setItem('yellowrooms.gpuProfile', 'other runtime')
    const s = new Settings()
    const budget = new FrameBudget({ getContext: () => null })
    budget.configure(s, 1920, 1080, 1)
    budget.timer = { supported: true, poll: () => 8 }
    budget.warm = 0
    for (let i = 0; i < 100; i++) budget.sample(i * 17, 2073600, 0, true)
    expect(budget.samples).toHaveLength(0)
    for (let i = 100; i < 200; i++) budget.sample(i * 17, 2073600, 0, false)
    expect(JSON.parse(store.getItem(GPU_PROFILE_KEY)).score).toBeGreaterThan(0)
    expect(store.getItem('yellowrooms.gpuProfile')).toBe('other runtime')
  })

  it('counts aliased resources once and discards old samples', () => {
    const t = new WebGLRenderTarget(20, 10, { depthBuffer: false })
    const estimate = viewBytes({ finish: { a: t, b: t }, surfaces: { loaded: [t.texture] } })
    expect(estimate).toMatchObject({ targets: 1, bytes: 800 })
    t.dispose()
    const log = new PerformanceLog()
    for (let n = 0; n <= 500; n++) log.record(n * 16, 3, n % 2 ? 10 : null)
    expect(log.report().intervalMs).toMatchObject({ p95: 16, count: 300 })
    expect(log.report().gpuMs.count).toBe(150)
  })
})

it('rejects stills with a different repair attempt, graphics setup or malformed matrices', () => {
  const ref = {
    identity: { attempt: 2, tier: 'high' }, camera: Array(10).fill(1), fov: 73,
    time: 0, amount: 0, danger: 0, torch: 0, grain: 0, count: 0,
    occluders: [], capsules: [], figures: [],
  }
  expect(compatibleFrame(ref, ref)).toBe(true)
  for (const override of [{ attempt: 1 }, { tier: 'low' }])
    expect(compatibleFrame({ ...ref, identity: { ...ref.identity, ...override } }, ref)).toBe(false)
  expect(compatibleFrame({ ...ref, camera: [NaN] }, ref)).toBe(false)
})
