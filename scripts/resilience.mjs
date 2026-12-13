// Dedicated ephemeral browser only. Boot loss, non-visible restore and
// experimental worker, device and adapter failures leave the raster game usable.
export async function resilience({ page, check, errors, play, shot }) {
  const data = {}
  await page.addInitScript(() => {
    Object.defineProperty(window, '__game', {
      configurable: true, set(g) {
        Object.defineProperty(window, '__game', { value:g, writable:true, configurable:true })
        window.lostAtBoot = !!document.querySelector('#boot')
        window.ext = g.renderer.getContext().getExtension('WEBGL_lose_context')
        window.ext.loseContext()
      },
    })
  })
  await page.reload()
  await page.waitForFunction(() => window.__game?._graphicsState === 'lost')
  check(await page.evaluate(() => window.lostAtBoot && window.__game.controller.suspended),
    'context lost during boot suspends input')
  await page.waitForTimeout(250)
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value:true })
    window.ext.restoreContext()
  })
  await page.waitForFunction(() => window.__game._graphicsState === 'redraw')
  await page.waitForTimeout(200)
  check(await page.evaluate(() => window.__game.controller.suspended && window.__game._graphicsState === 'redraw'),
    'a hidden document does not reenable controls on context restoration')
  await page.evaluate(() => { delete document.hidden; window.__game.controller.lock = () => {} })
  await page.waitForFunction(() => !window.__game._graphicsState && !document.querySelector('#boot'))
  await play('office')
  const available = await page.evaluate(() => window.__game.pathTrace.availability.ok)
  if (!available) return { available:false }
  data.available = true
  await page.evaluate(() => {
    const g = window.__game
    g._applySetting('volume',0)
    g._applySetting('pathTracer','realtime')
  })
  await page.waitForFunction(() => window.__game.pathTrace.realtime?.stats.frames >= 3)
  const pose = async (label) => {
    const row = await page.evaluate(async () => {
      const g = window.__game
      const rt = g.pathTrace.realtime
      const count = rt.stats.frames
      const start = performance.now()
      const latencies = []
      let previous = count
      while (performance.now()-start < 5000 && rt.stats.frames < count+20) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        if (rt.stats.frames !== previous) {
          previous = rt.stats.frames
          latencies.push(rt.stats.latencyMs)
        }
      }
      return { info:rt.adapterInfo, backend:rt.backend, stats:{ ...rt.stats },
        ms:performance.now()-start, elapsedFrames:rt.stats.frames-count, latencies }
    })
    data[label] = row
    check(row.elapsedFrames > 0, 'hardware trace advances after '+label)
    console.log(label, row.info, row.elapsedFrames, row.stats.latencyMs)
  }
  await pose('entry')
  await page.setViewportSize({ width:960,height:540 })
  await page.evaluate(() => {
    const g = window.__game
    g.controller.yaw += Math.PI
    g.controller.toggleFlashlight()
    g.stalker.active = true
    g.stalker.mesh.visible = true
    g.stalker.pos.copy(g.controller.pos)
    g.stalker.pos.z += 3.2
    g.stalker.frozen = true
  })
  await pose('cut')
  await shot('trace')
  await page.evaluate(() => window.__game.pathTrace.toggle())
  await page.waitForTimeout(150)
  await shot('raster')
  await page.evaluate(() => {
    const g = window.__game
    g.pathTrace.toggle()
    g.stalker.frozen = false
    g.pause()
    g.ui.onRestart()
  })
  await page.waitForFunction(() => !window.__game._loading)
  // Starting a run releases the previous world's tracing worker.
  await page.waitForFunction(() => window.__game.pathTrace.realtime?.stats.frames > 0)
  await pose('restart')
  const expectFailure = async (pattern, label) => {
    await page.waitForFunction(() => !!window.__game.pathTrace.error)
    await page.waitForTimeout(200)
    const state = await page.evaluate(() => {
      const g = window.__game
      return { error:g.pathTrace.error, active:g.pathTrace.active, driver:!!g.pathTrace.session,
        live:g.pathTrace.live, hook:!!g.deferred.pathTraceHook, playing:g.state.phase === 'PLAYING',
        canvas:!!document.querySelector('canvas[data-path-tracer]') }
    })
    data[label] = state
    console.log(label, state.error)
    check(pattern.test(state.error) && !state.active && !state.driver && !state.live &&
      !state.hook && state.playing && !state.canvas, label+' falls back to raster and releases resources')
    const injected = errors.splice(0)
    check(injected.length > 0 && injected.every(e => /Experimental (realtime|WebGPU) path tracer failed/.test(e)),
      'only expected diagnostics for '+label)
  }
  check(!errors.length, 'no errors before fault injections')
  await page.evaluate(() => {
    const worker = window.__game.pathTrace.realtime.worker
    worker.terminate()
    worker.dispatchEvent(new ErrorEvent('error', { message:'injected worker exit', cancelable:true }))
  })
  await expectFailure(/worker exit/, 'worker')
  await page.evaluate(() => {
    const g = window.__game
    g._applySetting('pathTracer','viewer')
    g.pathTrace.toggle()
  })
  await page.waitForFunction(() => window.__game.pathTrace.live)
  await page.evaluate(() => {
    // Device loss reaches the page through the same worker as realtime.
    window.__game.pathTrace.session.worker.dispatchEvent(new MessageEvent('message', {
      data: { type:'error', message:'injected device loss' },
    }))
  })
  await expectFailure(/device loss/, 'device')
  // Adapter discovery now happens inside the worker. Simulate a missing
  // adapter only for the next local worker script in this test profile.
  await page.route('**/tracerWorker*.js*', async route => {
    const response = await route.fetch()
    const body = 'Object.defineProperty(navigator.gpu, "requestAdapter", { value:async () => null });\n' + await response.text()
    await route.fulfill({ response, body })
  }, { times: 1 })
  await page.evaluate(() => {
    const g = window.__game
    g._applySetting('pathTracer','off')
    g._applySetting('pathTracer','viewer')
    g.pathTrace.toggle()
  })
  await expectFailure(/No WebGPU adapter/, 'adapter')
  await page.evaluate(() => {
    const g = window.__game
    g._applySetting('pathTracer','off')
    g.pause()
    g.quitToTitle()
  })
  check(await page.evaluate(() => window.__game.state.phase === 'TITLE'), 'title after sequential tracing failures')
  return data
}
