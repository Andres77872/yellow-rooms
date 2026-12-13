// Wall-clock streaming and cache endurance. This is a synthetic traversal,
// so neither collision behavior nor display cadence can be inferred from it.
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
import { LIMINAL_FAMILY_IDS } from '../src/world/families/ids.js'

export async function soak(page, output) {
  const order = ['office', 'sewer', 'hotel', 'tower', 'lattice', ...LIMINAL_FAMILY_IDS, 'office']
  const seconds = Number(process.env.YR_SOAK_SECONDS ?? 1800)
  assert.ok(Number.isFinite(seconds) && seconds > 0)
  const client = await page.context().newCDPSession(page)
  await page.evaluate(() => {
    const g = window.__game
    g._running = false
    cancelAnimationFrame(g._raf)
    g.controller.lock = () => {}
    g._applySetting('experimentalMaps', true)
  })
  const started = performance.now()
  const checkpoints = []
  for (let i = 0; i < order.length * 2; i++) {
    const family = order[i % order.length]
    const end = (i + 1) * seconds * 1000 / (order.length * 2)
    const viewport = i % 3 === 1 ? { width: 1280, height: 720 } : { width: 960, height: 540 }
    await page.setViewportSize(viewport)
    const result = await page.evaluate(async ({ family, duration, index }) => {
      const g = window.__game
      const cm = g.cm
      const start = performance.now()
      const deadline = start + duration
      g._applySetting('preset', index % 3 === 1 ? 'low' : 'high')
      await g.ensureFamilyAssets(family)
      await g.startRun('perf2', family)
      if (g.state.mapFamily !== family) throw new Error('Wrong family')
      const readyMs = performance.now() - start
      const { x, z } = g._spawn
      const height = g.camera.position.y
      let t = 0
      let peakQueue = 0
      let worstUpdate = 0
      let draws = 0
      let nextDraw = 0
      g.startMeasurements()
      while (performance.now() < deadline) {
        const now = performance.now()
        const delta = Math.max(0, (now - start - readyMs) / 1000)
        const distance = Math.min(delta, Math.max(0, (deadline - now) / 1000)) * 8.6
        const px = x + distance * 0.94
        const pz = z + distance * 0.34
        cm.setSightEye(px, pz)
        cm.update(px, pz, 0)
        peakQueue = Math.max(peakQueue, cm.queue.length)
        worstUpdate = Math.max(worstUpdate, performance.now() - now)
        const render = now >= nextDraw
        if (render) {
          nextDraw = now + 1000
          g.camera.position.set(px, height, pz)
          g.camera.rotation.y += 0.18
          g._updateCameraMatrices()
          g.lightField.update(1 / 60, px, pz, 0, cm)
          g.renderer.info.reset()
          g.deferred.render(delta)
          draws++
        }
        g._measurements.frame(g, now, t ? now - t : 0, render)
        t = now
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 1000 / 60 - performance.now() + now)))
      }
      cm.prewarm(x, z, 0)
      const p = g.stopMeasurements()
      return { family, readyMs, peakQueue, worstUpdate, draws, updates: p.totalCallbacks,
        estimate: p.memory.estimatedBytes, peak: p.sampledPeakBytes, counts: p.rendererCounts,
        bakes: p.coldBakeCount, cold: p.coldBakeMs, tiles: p.tiles, residents: cm.chunks.size }
    }, { family, duration: Math.max(0, end - (performance.now() - started)), index: i })
    await client.send('HeapProfiler.collectGarbage')
    const heap = await client.send('Runtime.getHeapUsage')
    const row = { visit: i, elapsed: performance.now() - started, ...result, heap }
    assert.ok(row.tiles.entries <= row.tiles.capacity)
    checkpoints.push(row)
    await appendFile(resolve(output, 'soak.jsonl'), JSON.stringify(row) + '\n')
    console.log(i, family, row.updates, row.tiles.entries, Math.round(row.elapsed / 1000))
  }
  return checkpoints
}
