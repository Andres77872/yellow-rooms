import { it, expect, vi } from 'vitest'
import { ChunkManager } from '../../world/ChunkManager.js'
import { createEntry, runSteps, recordSlice, uploadArt } from '../loadSession.js'

it('cancels at a yield and closes the producer even if an entry is immediately replaced', async () => {
  const old = createEntry(1, 'office')
  let active = old
  const finish = vi.fn()
  function* producer() {
    try { yield 1; throw new Error('resumed obsolete work') } finally { finish() }
  }
  let clock = 0
  const result = await runSteps(old, 'art', producer(), { active: () => active === old,
    now: () => (clock += 7), yieldTask: () => { active = createEntry(1, 'office') } })
  expect(result).toBeUndefined()
  expect(active.id).not.toBe(old.id)
  expect(finish).toHaveBeenCalledOnce()
  expect(old.workMs.art).toBe(7)
  expect(active.slices).toBe(0)
})

it('lets cancellation retire the remaining residents without disposing a replacement', async () => {
  const old = Array.from({ length: 3 }, () => ({ dispose: vi.fn() }))
  const cm = { chunks: new Map(old.entries()), lightGrid: { reset() {} }, apertures: new Map(),
    queue: [], queued: new Set() }
  const replacement = { dispose: vi.fn() }
  let clock = 0
  let current = true
  await runSteps(createEntry(1, 'office'), 'retire', ChunkManager.prototype.retireResidents.call(cm), {
    active: () => current, now: () => (clock += 6),
    yieldTask: () => {
      current = false
      ChunkManager.prototype.reset.call(cm)
      cm.chunks.set(0, replacement)
    },
  })
  for (const c of old) expect(c.dispose).toHaveBeenCalledOnce()
  expect(replacement.dispose).not.toHaveBeenCalled()
  expect(cm.chunks.get(0)).toBe(replacement)
})

it('bounds costly slice details and counts every long slice', () => {
  const entry = createEntry(1, 'sewer')
  for (let i = 0; i <= 100; i++) recordSlice(entry, 'setup', i)
  recordSlice(entry, 'grid', 130)
  for (let i = 0; i < 50; i++) recordSlice(entry, 'grid', 60)
  expect(entry.longSliceCount).toBe(101)
  expect(entry.longSlices).toHaveLength(64)
  expect(entry.longestSliceMs).toBe(130)
})

it('uploads active textures exactly once, preserving the generator return value', async () => {
  const renderer = { initTexture: vi.fn() }
  function* paint() {
    yield* uploadArt(renderer, new Set(['a', 'b', 'a']))
    return 123
  }
  const result = await runSteps(createEntry(1, 'hotel'), 'uploads', paint(), {
    active: () => true, yieldTask: async () => {}, now: () => 0,
  })
  expect(result).toBe(123)
  expect(renderer.initTexture.mock.calls).toEqual([['a'], ['b']])
})
