// Short real collision and AI route alongside the separate eight-width
// streaming-origin benchmark. Time steps are simulated, not display intervals.
export async function controllerTrial(page, check) {
  await page.setViewportSize({ width: 960, height: 540 })
  await page.evaluate(() => {
    const g = window.__game
    g._running = false
    cancelAnimationFrame(g._raf)
    g.controller.lock = () => {}
    g._applySetting('volume', 0)
    g._applySetting('experimentalMaps', true)
  })
  const trials = []
  for (const family of ['poolrooms','babel','terminal','house','funhouse','tower']) {
    const row = await page.evaluate(async family => {
      const g = window.__game
      await g.ensureFamilyAssets(family)
      await g.startRun('perf2', family)
      await g.deferred.whenLightingReady()
      const c = g.controller
      const yaw = c.yaw
      const dt = 1/60
      const p = c.pos.clone()
      let traveled = 0, turns = 0
      const floors = new Set()
      const distances = []
      let i = 0
      g.startMeasurements({ gpu: true })
      for (; i<480 && g.state.phase === 'PLAYING'; i++) {
        if (i % 60 === 0) c.toggleFlashlight()
        if (i === 240) c.yaw += Math.PI
        c.setMove(0,1, i<180 || i>=240)
        const start = performance.now()
        g._time += dt
        g._tick(dt)
        const elapsed = performance.now() - start
        const moved = p.distanceTo(c.pos)
        p.copy(c.pos)
        traveled += moved
        floors.add(c.floor)
        if (i > 10 && moved < 0.003 && i%10 === 0) {
          c.yaw += Math.PI/2
          turns++
        }
        if (i%60 === 59) distances.push(traveled)
        const draw = i%4===0
        if (draw) {
          g.renderer.info.reset()
          g.deferred.render(g._time)
        }
        g._measurements.frame(g, start, undefined, draw, elapsed, draw ? performance.now()-start-elapsed : null)
        if (draw) await new Promise(resolve => requestAnimationFrame(resolve))
      }
      c.resetInput()
      const r = g.stopMeasurements()
      return { family:g.state.mapFamily, seed:g.state.seedText, yaw, traveled, distances, turns,
        floors:[...floors], phase:g.state.phase, reason:g.state.deathReason, ticks:i, peak:r.sampledPeakBytes,
        cpu:r.all.simulationMs, building:r.building.simulationMs, cold:r.coldBakeMs, age:r.all.oldestMs,
        queue:r.all.queue, gpu:r.gpu?.passes.frame, tiles:r.tiles }
    }, family)
    trials.push(row)
    console.log(family, row.traveled, row.phase, row.cpu.p99, row.building.count)
    check(row.family===family && row.ticks > 0 && row.traveled > 0 && row.tiles.entries<=row.tiles.capacity,
      family+' controller and camera traversal')
  }
  return trials
}
