// Capture only the isolated benchmark browser. No screenshot trace category.
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { distribution } from '../src/debug/performanceReport.js'

function timeline(stamps) {
  const sorted = [...new Set(stamps)].sort((a,b) => a-b)
  const intervals = sorted.slice(1).map((s,i) => (s - sorted[i]) / 1000)
  return { ...distribution(intervals), over20: intervals.filter(n => n > 20).length }
}

export async function presentation(page, output) {
  const client = await page.context().newCDPSession(page)
  const frames = Number(process.env.YR_FRAMES || 180)
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.evaluate(async () => {
    const g = window.__game
    g._running = false
    cancelAnimationFrame(g._raf)
    g.controller.lock = () => {}
    g.startRun('perf1', 'office')
    await g.deferred.whenLightingReady()
  })
  let signals
  client.on('Tracing.dataCollected', ({ value }) => {
    for (const { name, ts, ph, args, pid } of value) {
      if (!/present|displayed|swapbuffers|drawandswap|drawframe|benchmark-start|benchmark-end/i.test(name)) continue
      const key = name + '/' + ph + '/' + pid
      const entry = signals[key] ??= { times: [], fields: Object.keys(args ?? {}) }
      if (entry.times.length < 4000) entry.times.push(ts)
    }
  })
  const rows = []
  for (const ratio of [1, 2, 1.5]) {
    for (const [mode, gpu] of [['scene', false], ['scene', true], ['clear', false], ['offscreen', true]]) {
      await page.evaluate(async ({ ratio, gpu }) => {
        const g = window.__game
        g.renderer.setPixelRatio(ratio)
        g.deferred.setSize()
        g.deferred.setTiming(gpu)
        for (let i = 0; i < 12; i++) {
          await new Promise(r => requestAnimationFrame(r))
          g.deferred.render(1)
        }
        g.deferred.timer?.resetSamples()
      }, { ratio, gpu })
      signals = {}
      await client.send('Tracing.start', {
        categories: 'benchmark,cc,viz,gpu,blink.user_timing,disabled-by-default-devtools.timeline.frame',
        transferMode: 'ReportEvents',
      })
      const result = await page.evaluate(async ({ mode, frames }) => {
        const g = window.__game
        const r = g.renderer
        const d = g.deferred
        const target = mode === 'offscreen' ? d.gradeRT.clone() : null
        const bind = r.setRenderTarget
        const intervals = []
        const work = []
        const baseYaw = g.controller.yaw
        let previous
        let hidden = false
        let active = 0
        if (target) r.setRenderTarget = (rt, ...args) => bind.call(r, rt ?? target, ...args)
        try {
          performance.mark('benchmark-start')
          for (let i = 0; i < frames; i++) {
            const stamp = await new Promise(resolve => requestAnimationFrame(resolve))
            const before = performance.now()
            if (previous != null) intervals.push(stamp - previous)
            previous = stamp
            hidden ||= document.hidden
            if (document.hasFocus()) active++
            if (mode === 'clear') r.clear()
            else {
              g.camera.rotation.y = baseYaw + 0.5 * Math.sin(2 * Math.PI * i / frames)
              g._updateCameraMatrices()
              d.render(1 + i / 60)
            }
            work.push(performance.now() - before)
          }
          performance.mark('benchmark-end')
          return { intervals, work, hidden, active, backing: [r.domElement.width, r.domElement.height],
            css: [innerWidth, innerHeight], screen: [screen.width, screen.height], gl: d.timer?.export() ?? null }
        } finally {
          if (target) {
            r.setRenderTarget = bind
            r.setRenderTarget(null)
            target.dispose()
          }
        }
      }, { mode, frames })
      const done = new Promise(resolve => client.once('Tracing.tracingComplete', resolve))
      await client.send('Tracing.end')
      await done
      const mark = prefix => Object.keys(signals).find(k => k.startsWith(prefix + '/'))
      const start = signals[mark('benchmark-start')]?.times.at(0) ?? 0
      const end = signals[mark('benchmark-end')]?.times.at(-1) ?? Infinity
      const trace = {}
      for (const [k, e] of Object.entries(signals)) {
        const stamps = e.times.filter(t => t >= start && t <= end)
        if (stamps.length > 2) trace[k] = { ...timeline(stamps), sampleFields: e.fields }
      }
      const { work, intervals, ...env } = result
      const row = { mode, ratio, gpu, ...env, cpu: distribution(work), raf: distribution(intervals), trace }
      await appendFile(resolve(output, 'presentation.jsonl'), JSON.stringify(row) + '\n')
      console.log(mode, gpu, ratio, row.raf.p95, row.cpu.p95, Object.keys(trace).length)
      rows.push(row)
    }
  }
  return rows
}
