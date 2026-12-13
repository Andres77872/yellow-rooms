import { execFileSync } from 'node:child_process'
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'

// The board sensors include all desktop activity. No extrapolation to battery life.
function sensors() {
  try {
    const values = execFileSync('nvidia-smi', [
      '--query-gpu=temperature.gpu,power.draw,utilization.gpu,memory.used,pstate', '--format=csv,noheader,nounits',
    ], { timeout: 3000, encoding: 'utf8' }).trim().split(', ')
    return { temperatureC: +values[0], boardW: +values[1], gpuPercent: +values[2], gpuMiB: +values[3], powerState: values[4] }
  } catch { return null }
}

export async function sustain(page, output) {
  const rows = []
  page.setDefaultTimeout(90000)
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    g._applySetting('volume', 0)
  })
  for (const cap of [60, 30, 'off']) {
    const initial = sensors()
    await page.evaluate(cap => {
      const g = window.__game
      g._applySetting('frameLimit', cap)
      g.ui.onStart('perf1', 'office')
    }, cap)
    await page.waitForFunction(() => !window.__game._loading)
    const start = performance.now()
    for (let segment = 0; segment < 6; segment++) {
      const measurement = await page.evaluate(async segment => {
        const g = window.__game
        g.startMeasurements({ gpu: segment % 2 === 0 })
        const start = performance.now()
        let step = 0
        let retries = 0
        const pose = g.controller.pos.clone()
        while (performance.now() - start < 10000) {
          await new Promise(resolve => requestAnimationFrame(resolve))
          const elapsed = performance.now() - start
          if (g._loading) continue
          if (g.state.phase === 'DEAD') { retries++; g.ui.onRestart(); continue }
          if (g.state.phase === 'PAUSED') g.resume()
          const c = g.controller
          c.yaw = 1.2 + 1.05 * Math.sin(0.001 * elapsed)
          c.setMove(Math.sin(elapsed / 1200), elapsed < 5000 ? 0.8 : -0.8, elapsed < 3000)
          if (elapsed >= step * 2000) { c.toggleFlashlight(); step++ }
        }
        g.controller.resetInput()
        const report = g.stopMeasurements()
        return { retries, distance: pose.distanceTo(g.controller.pos), phase: g.state.phase,
          callbacks: report.totalCallbacks, main: report.all.cpuMs, gaps: report.all.submissionIntervalMs,
          queue: report.all.oldestMs, gpu: report.gpu?.passes?.frame ?? null, disjoint: report.gpu?.disjointFrames,
          dropped: report.gpu?.droppedFrames, peak: report.sampledPeakBytes, geometry: report.buffers.bytes,
          draws: report.all.calls, firstFive: segment ? undefined : report.firstFiveSeconds }
      }, segment)
      const row = { cap, segment, elapsed: performance.now() - start, initial, end: sensors(), ...measurement }
      await appendFile(resolve(output, 'runtime.jsonl'), JSON.stringify(row) + '\n')
      console.log(cap, segment, row.main.p95, row.gaps.p95, row.phase)
      rows.push(row)
    }
  }
  return rows
}
