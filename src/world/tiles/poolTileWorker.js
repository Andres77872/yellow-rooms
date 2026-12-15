import { loadPlanners } from '../families/planners.js'
import poolrooms from '../families/poolrooms/generator.js'
import { resolveMapFamily } from '../mapFamily.js'
import { bakeTile } from './familyChunk.js'

// A private, uncached bake. Only its own chunk rasters are transferred.
// Shared planner descriptors remain structured-cloned and never detached.
self.onmessage = async ({ data: { id, seed, config, k } }) => {
  try {
    await loadPlanners()
    const profile = resolveMapFamily(config)
    const bake = bakeTile(poolrooms, profile, seed, config, k)
    const buffers = new Set()
    for (const d of bake.chunks.values()) {
      for (const value of Object.values(d)) {
        if (ArrayBuffer.isView(value)) buffers.add(value.buffer)
      }
    }
    self.postMessage({ id, bake }, [...buffers])
  } catch {
    self.postMessage({ id, bake: null })
  }
}
