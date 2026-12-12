import { describe, expect, it } from 'vitest'
import * as THREE from 'three'
import { artBudget, geometryBytes, resourceEstimate, textureBytes, TargetHistory } from '../resources.js'
import { tileCache } from '../../world/tiles/tileCache.js'
import { distribution, PerformanceReport } from '../../debug/performanceReport.js'

describe('logical backing allocation and cache limits', () => {
  it('accounts for mixed attachments, depth padding and shared targets after resize', () => {
    const gBuffer = new THREE.WebGLRenderTarget(8, 4, { count: 3, depthTexture: new THREE.DepthTexture(8, 4) })
    gBuffer.textures[0].type = THREE.HalfFloatType
    const d = { gBuffer, aliasRT: gBuffer }
    expect(resourceEstimate(d).targetBytes).toBe(32 * 20)
    gBuffer.setSize(4, 4)
    expect(resourceEstimate(d).targetBytes).toBe(16 * 20)
    const map = new THREE.DataArrayTexture(new Uint8Array(128), 4, 4, 2)
    map.generateMipmaps = true
    expect(textureBytes(map)).toBe(2 * (16 + 4 + 1) * 4)
    expect(resourceEstimate(d, [map, map]).artBytes).toBe(textureBytes(map))
    gBuffer.dispose()
    map.dispose()
  })

  it('observes real allocation changes, scratch aliases and shared instance data', () => {
    const a = new THREE.WebGLRenderTarget(16, 8)
    const history = new TargetHistory()
    const initial = resourceEstimate({ aRT: a, bRT: a })
    expect(initial.allocations[0].aliases).toEqual(['bRT'])
    history.observe(initial, 0)
    a.setSize(8, 8)
    history.observe(resourceEstimate({ aRT: a }), 60)
    history.observe(resourceEstimate({}), 120)
    expect(history.changes.map(e => e.change)).toEqual(['firstSeen', 'resize', 'retired'])
    const root = new THREE.Group()
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2)
    root.add(mesh)
    const one = geometryBytes(root)
    root.add(mesh.clone())
    expect(geometryBytes(root).bytes).toEqual(one.bytes + 2 * 16 * 4)
    a.dispose()
  })

  it('keeps sign detail independent of the low desktop surface budget', () => {
    expect(artBudget(false, 8, 'low')).toEqual({ capacity: 1, size: 256, decalSize: 2048 })
    expect(artBudget(true, 8, 'auto').capacity).toBe(1)
    expect(artBudget(false, 4, 'high').decalSize).toBe(1024)
    expect(artBudget(false, 8, 'high').size).toBe(512)
  })

  it('bounds aggregate tile retention while keeping the newest hit', () => {
    tileCache.clear()
    try {
      const generators = Array.from({ length: 12 }, () => ({ tile: { w: 4, d: 4 } }))
      for (let i = 0; i < 400; i++) {
        tileCache.set(generators[i % 12], i, { chunks: new Map([[i, i]]) })
        expect(tileCache.get(generators[0], 0)).toBeDefined()
      }
      const stats = tileCache.stats()
      expect(stats.entries).toBe(stats.capacity)
      expect(stats.slices).toBe(stats.capacity)
      expect(stats.evictions).toBe(400 - stats.capacity)
      expect(tileCache.has(generators[1], 1)).toBe(false)
    } finally { tileCache.clear() }
  })

  it('separates skipped submissions and first-window data without retaining the whole run', () => {
    expect(distribution([]).p99).toBeNull()
    const g = { renderer: { info: { render: { calls: 7, triangles: 14 }, memory: {} } },
      cm: { queue: [{}], lightGrid: { pending: 2 } }, deferred: {} }
    const p = new PerformanceReport(g, false)
    for (let i = 0; i < 2400; i++) {
      g.cm.lastStream = { ms: 4, built: i % 3 === 0 ? 1 : 0 }
      p.frame(g, i * 10, 10, i % 2 === 0)
    }
    const r = p.finish(g)
    expect(r.all.cpuMs.count).toBe(1200)
    expect(r.all.calls.count).toBe(600)
    expect(r.building.cpuMs.count).toBe(400)
    expect(r.firstFiveSeconds.cpuMs.count).toBe(500)
    expect(r.all.oldestMs.max).toBe(23990)
    expect(r.gpu).toBeNull()
  })
})
