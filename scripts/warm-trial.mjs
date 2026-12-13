export async function warm(page, check) {
  const out = []
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    g._applySetting('volume', 0)
  })
  for (const width of [1920,3840]) {
    await page.setViewportSize({ width, height: width*9/16 })
    for (const family of ['office','office','sewer','hotel','tower','lattice','office']) {
      const row = await page.evaluate(async ({ family,width }) => {
        const g = window.__game
        const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
        g.ui.onStart('perf1', family)
        while (g._loading) await frame()
        if (g.state.phase !== 'PLAYING') throw Error('Entry failed')
        const gl = g.renderer.getContext()
        const ext = !!gl.getExtension('KHR_parallel_shader_compile')
        const d = g.deferred
        const draw = () => {
          const t = performance.now()
          d.render(g._time)
          return performance.now() - t
        }
        g.startMeasurements()
        const first = draw()
        await frame()
        g.controller.toggleFlashlight()
        g._tick(1/60)
        const torch = draw()
        await frame()
        g.controller.yaw += 1.6
        g._tick(1/60)
        const turn = draw()
        const look = g.settings.get('look')
        const start = performance.now()
        g._applySetting('look','classic')
        await d.whenLightingReady()
        const styleMs = performance.now() - start
        const style = draw()
        g._applySetting('look',look)
        await d.whenLightingReady()
        for (let i=0;i<6;i++) await frame()
        const report = g.stopMeasurements()
        const entry = g.lastEntry
        const observations = { width, family, entry, ext, first, torch, turn, style, styleMs,
          backing:[d.gBuffer.width,d.gBuffer.height], targets:report.memory.targetBytes,
          cache: report.art, art: report.memory.artBytes, peak:report.sampledPeakBytes,
          programs: g.renderer.info.programs?.length, models: g.furnitureModels.geometries.size }
        g.pause()
        g.quitToTitle()
        await frame()
        observations.title = g.state.phase
        return observations
      }, { family, width })
      out.push(row)
      console.log(family, width, row.ext, row.entry.compiled, row.entry.elapsedMs, row.cache.hits, row.cache.misses)
      check(row.title === 'TITLE' && row.entry.outcome === 'ready' && row.cache.surfaces <= 2 &&
        row.cache.decals <= 2 && row.backing[0] === width, 'bounded art and full backing '+width+' '+family)
    }
  }
  return out
}
