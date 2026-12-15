// Compare full one-shot and full cooperative readiness, including the
// complete lighting arrays. Uses real generation and real headless meshes.
import * as THREE from 'three'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { ChunkManager } from '../src/world/ChunkManager.js'
import { hashStr } from '../src/world/core/hash.js'
import { createExitPlacement } from '../src/core/exitPlacement.js'
import { forcedFamilyConfig } from '../src/world/families/forced.js'
import { familySpawn } from '../src/world/families/hooks.js'
import { LEGACY_FAMILIES } from '../src/world/families/registry.js'
import { createGeometries, disposeGeometries } from '../src/render/geometries.js'
import { digestChunk } from '../src/world/__tests__/support/chunkDigest.js'

const text = process.argv[2] || 'perf1'
const seed = hashStr(text + '#1')
const hash = data => createHash('sha256').update(data).digest('hex')
const material = new THREE.MeshBasicMaterial()
const geometry = createGeometries()
async function measure(family, budget) {
  const cm = new ChunkManager(new THREE.Scene(), seed, new Proxy({}, { get: () => material }), geometry)
  cm.config = forcedFamilyConfig(family)
  const sp = familySpawn(cm.config, seed)
  const end = createExitPlacement(text, 1, seed, cm.config)
  cm.setSpawn(sp)
  cm.setExit(end.cx, end.cy, end.cz, end.lx, end.lz)
  cm.reset()
  cm.updateVisibility(0, null)
  if (!budget) cm.prewarm(sp.x, sp.z)
  else await cm.prewarmSliced(sp.x, sp.z, 0, {
    active: () => true, yieldTask: () => new Promise(resolve => setImmediate(resolve)),
    onSlice() {}, budget,
  })
  const ids = [...cm.chunks].map(([key, c]) => {
    const batches = []
    c.group.traverse(o => {
      if (o.isMesh) batches.push([o.geometry.attributes.position.count, o.count ?? 1,
        o.instanceMatrix ? hash(o.instanceMatrix.array) : null])
    })
    return [key, digestChunk(c.data), c.zoneBytes && hash(c.zoneBytes), c.apertures, batches]
  })
  const result = { residents: ids.length, chunks: hash(JSON.stringify(ids)) }
  // Window descriptors are coalesced until the first texture upload.
  cm.lightGrid.takeDirty()
  for (const name of ['list', 'edge', 'lamp', 'windows', 'gi', 'occ']) result[name] = hash(cm.lightGrid[name])
  cm.reset()
  return result
}

const rows = []
for (const family of process.argv.length > 3 ? process.argv.slice(3) : LEGACY_FAMILIES) {
  const control = await measure(family, 0)
  for (const budget of [3, 12]) {
    const result = await measure(family, budget)
    const differences = Object.keys(control).filter(key => control[key] !== result[key])
    rows.push({ family, text, budget, differences, ...result })
    console.log(JSON.stringify(rows.at(-1)))
  }
}
material.dispose()
disposeGeometries(geometry)
assert.ok(rows.every(r => !r.differences.length), 'Full entry parity')
