// Offline experiment. One outstanding request, one worker and no renderer.
// Only transfer the new chunk's raster arrays. Never transfer cached slices.
import { Worker, isMainThread, parentPort } from 'node:worker_threads'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { generateChunk } from '../src/world/generate.js'
import { forcedFamilyConfig } from '../src/world/families/forced.js'
import { hashStr } from '../src/world/core/hash.js'
import { tileCache, bakeStats } from '../src/world/tiles/familyChunk.js'
import { WORLD_GEN_VERSION } from '../src/world/constants.js'
import { ChunkData } from '../src/world/ChunkData.js'
import { digestChunk } from '../src/world/__tests__/support/chunkDigest.js'

const configs = new Map()
function generate({ seed, family, x, y, z, exit, clears }) {
  if (!configs.has(family)) configs.set(family, forcedFamilyConfig(family))
  const count = bakeStats.count
  const start = performance.now()
  const data = generateChunk(seed, x, y, z, configs.get(family), exit, clears)
  return { data, cold: bakeStats.count !== count, ms: performance.now() - start }
}

function receive(job, reply) {
  const d = reply?.data
  if (!job || job.cancelled || job.version !== WORLD_GEN_VERSION || job.id !== reply?.id ||
      job.version !== reply.version || job.seed !== reply.seed || job.family !== reply.family ||
      job.x !== d?.cx || job.y !== d.cy || job.z !== d.cz ||
      !d.wallV?.byteLength || !d.wallH?.byteLength || !d.cols?.byteLength) return null
  return Object.setPrototypeOf(d, ChunkData.prototype)
}

async function safeJob(worker, job) {
  if (worker) {
    try {
      worker.postMessage(job)
      const [reply] = await once(worker, 'message')
      const data = receive(job, reply)
      if (data || job.cancelled) return data
    } catch {
      // A failed experiment falls back to the same synchronous oracle.
    }
  }
  return job.cancelled ? null : generate(job).data
}

if (!isMainThread) {
  tileCache.setCapacityOverride(2)
  parentPort.on('message', job => {
    if (job.fail) throw new Error('injected generation failure')
    const { data, ms, cold } = generate(job)
    const buffers = [...new Set(Object.values(data).filter(ArrayBuffer.isView).map(v => v.buffer))]
    const bytes = buffers.reduce((n, b) => n + b.byteLength, 0)
    parentPort.postMessage({ data, ms, cold, bytes, id: job.id, family: job.family, seed: job.seed,
      version: WORLD_GEN_VERSION }, buffers)
  })
  parentPort.postMessage('ready')
} else {
  const started = performance.now()
  const worker = new Worker(new URL(import.meta.url))
  try {
    await once(worker, 'message')
    const startup = performance.now() - started
    const rows = []
    const seed = hashStr('perf2#1')
    let id = 0
    let previous = null
    tileCache.setCapacityOverride(2)
    for (const family of ['poolrooms', 'babel', 'terminal', 'house', 'funhouse', 'tower']) {
      for (let x = 0; x < 9; x++) {
        for (const y of [0, 1, -1]) {
          const job = { id: ++id, seed, version: WORLD_GEN_VERSION, family, x, y, z: Math.floor(x * 0.34 / 0.94),
            exit: x === 1 ? { lx: 1, lz: 1 } : null,
            clears: x === 3 ? [{ lx: 5, lz: 5, r: 1, family: true }] : null }
          const t = performance.now()
          worker.postMessage(job)
          const [response] = await once(worker, 'message')
          assert.equal(response.id, job.id)
          const chunk = receive(job, response)
          assert.ok(chunk)
          const elapsedMs = performance.now() - t
          if (previous) {
            assert.equal(receive(job, previous.reply), null)
            assert.equal(receive(previous.job, response), null)
            assert.equal(digestChunk(previous.chunk), previous.digest)
          }
          assert.equal(receive({ ...job, cancelled:true }, response), null)
          assert.equal(receive(job, { ...response, version: -1 }), null)
          assert.equal(receive(job, { ...response, seed: seed+1 }), null)
          previous = { job, reply:response, chunk, digest: digestChunk(chunk) }
          const local = generate(job)
          assert.equal(digestChunk(chunk), digestChunk(local.data))
          rows.push({ family, elapsed: elapsedMs, worker: response.ms, local: local.ms, cold: response.cold, bytes: response.bytes })
        }
      }
    }
    const fail = { ...previous.job, id:++id, fail:true }
    const oracle = digestChunk(generate(fail).data)
    const cancelled = { ...fail, id:++id, fail:false }
    const pending = safeJob(worker, cancelled)
    cancelled.cancelled = true
    assert.equal(await pending, null)
    assert.equal(digestChunk(await safeJob(null, fail)), oracle)
    assert.equal(digestChunk(await safeJob(worker, fail)), oracle)
    console.log(JSON.stringify({ startup, rows, checks: ['out-of-order', 'version', 'seed', 'cancel',
      'retained-live-data', 'missing-worker', 'crashed-worker'] }))
  } finally {
    await worker.terminate()
    tileCache.setCapacityOverride(null)
  }
}
