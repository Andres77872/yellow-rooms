import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChunkData } from '../../ChunkData.js'
import { LOAD_RADIUS } from '../../constants.js'
import { forcedFamilyConfig } from '../../families/forced.js'
import { familyGenerator } from '../../families/generators.js'
import { resolveMapFamily } from '../../mapFamily.js'
import { bakeTile, tileBakeAt, tileCache } from '../familyChunk.js'
import { PoolTilePrefetch } from '../poolTilePrefetch.js'

const config = forcedFamilyConfig('poolrooms')
const gen = familyGenerator('poolrooms')
const seed = 1239

class FakeWorker {
  sent = []
  postMessage(data) { this.sent.push(structuredClone(data)) }
  terminate = vi.fn()
}

afterEach(() => {
  vi.unstubAllGlobals()
  tileCache.clear()
})

describe('Poolrooms anticipatory tile generation', () => {
  it('starts only when moving, holds one request and installs an intact, equivalent bake', () => {
    vi.stubGlobal('Worker', FakeWorker)
    const p = new PoolTilePrefetch(gen, seed, config, () => true)
    p.step(0, 0, 0, 0, 0)
    expect(p.worker).toBeNull()
    p.step(0, 0, 0, -0.1, 0.02)
    p.step(0, 0, 0, -0.1, 0.02)
    const w = p.worker
    expect(w.sent).toHaveLength(1)
    const { id, k, config: copied } = w.sent[0]
    expect(k.tx).toBe(Math.floor((-LOAD_RADIUS - 1) / gen.tile.w))
    const bake = bakeTile(gen, resolveMapFamily(copied), seed, copied, k)
    const data = structuredClone({ id, bake })
    w.onmessage({ data })
    expect(p.pending).toBeNull()
    expect(tileCache.size(gen)).toBe(1)
    const cached = tileBakeAt(seed, k, config)
    expect(cached).toBe(data.bake)
    expect(Object.isFrozen(cached)).toBe(true)
    expect(cached.chunks.size).toBe(27)
    for (const [key, d] of cached.chunks) {
      expect(d).toBeInstanceOf(ChunkData)
      expect(d).toEqual(bake.chunks.get(key))
      if (d.structure) expect(Object.isFrozen(d.structure)).toBe(true)
    }
    p.dispose()
    expect(w.terminate).toHaveBeenCalledOnce()
  })

  it('discards late replies from another level and never overwrites a foreground result', () => {
    vi.stubGlobal('Worker', FakeWorker)
    let active = false
    const p = new PoolTilePrefetch(gen, seed, config, () => active)
    p.step(0, 0, 0, 0, -0.1)
    const w = p.worker
    w.onmessage({ data: { id: w.sent[0].id, bake: null } })
    expect(p.failed).toBe(false)
    expect(tileCache.size(gen)).toBe(0)
    active = true
    p.step(0, 0, 0, 0, -0.1)
    const { id, k } = w.sent[1]
    const foreground = tileBakeAt(seed, k, config)
    w.onmessage({ data: { id, bake: structuredClone(foreground) } })
    expect(tileBakeAt(seed, k, config)).toBe(foreground)
    p.step(0, 0, 0, 0, -0.1)
    p.dispose()
    w.onmessage({ data: { id: w.sent[2].id, bake: null } })
    expect(tileCache.size(gen)).toBe(1)
  })

  it('falls back on startup failure or a rejected bake without caching the failure', () => {
    vi.stubGlobal('Worker', class { constructor() { throw new Error('disabled') } })
    const p = new PoolTilePrefetch(gen, seed, config, () => true)
    p.step(0, 0, 0, 0.1, 0)
    expect(p.failed).toBe(true)
    expect(p.pending).toBeNull()
    vi.stubGlobal('Worker', FakeWorker)
    const next = new PoolTilePrefetch(gen, seed, config, () => true)
    next.step(0, 0, 0, 0.1, 0)
    next.worker.onmessage({ data: { id: next.pending.id, bake: null } })
    expect(next.failed).toBe(true)
    expect(tileCache.size(gen)).toBe(0)
  })
})
