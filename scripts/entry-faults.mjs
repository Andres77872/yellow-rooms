// All injections are confined to a disposable page. They are deliberately
// outside the production loader and do not make other tests depend on timing.
export async function faults({ page, check, errors, play, loss }) {
  const probes = {}
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    const prepare = g.cm.prewarmSliced.bind(g.cm)
    const gate = Promise.withResolvers()
    window.release = gate.resolve
    g.cm.prewarmSliced = (...args) => {
      delete g.cm.prewarmSliced
      const opts = args.at(-1)
      opts.yieldTask = () => { window.started = true; return gate.promise }
      return prepare(...args)
    }
    g.ui.onStart('obsolete', 'sewer')
  })
  await page.waitForFunction(() => window.started)
  await page.evaluate(async () => {
    const g = window.__game
    await g.startRun('replacement','office')
    window.release()
  })
  await page.waitForTimeout(150)
  check(await page.evaluate(() => {
    const g = window.__game
    return !g._loading && g.lastEntry.outcome === 'cancelled' && g.state.seedText === 'replacement' &&
      g.state.phase === 'PLAYING' && [...g.cm.chunks.values()].every(c => c.data.mapFamily === 'office')
  }), 'late sliced completion cannot replace direct start')
  for (const mode of ['rejected', 'missing', 'stalled']) {
    await page.evaluate(mode => {
      const g = window.__game
      g.pause()
      const r = g.renderer
      window.oldCompile = r.compile
      window.oldAsync = r.compileAsync
      if (mode === 'rejected') r.compile = () => { throw new Error('injected compiler rejection') }
      if (mode === 'missing') r.compile = r.compileAsync = undefined
      if (mode === 'stalled') g._precompile = () => new Promise(() => {})
      window.paintCount = 0
      window.inputCount = 0
      const step = () => {
        if (!g._loading) return
        window.paintCount++
        requestAnimationFrame(step)
      }
      g.ui.onStart('perf1', 'office')
      step()
      window.addEventListener('keydown', () => { if (g._loading) window.inputCount++ }, { once: true })
    }, mode)
    await page.keyboard.press('Shift')
    await page.setViewportSize({ width: mode === 'missing' ? 1024 : 1280, height: 720 })
    await page.waitForFunction(() => !window.__game._loading)
    probes[mode] = await page.evaluate(() => {
      const g = window.__game
      g.renderer.compile = window.oldCompile
      g.renderer.compileAsync = window.oldAsync
      delete g._precompile
      return { ...g.lastEntry, state: g.state.phase, paint: window.paintCount, input: window.inputCount }
    })
    const p = probes[mode]
    check(p.compileFallback && p.state === 'PLAYING' && p.workMs.draw > 0 && p.paint >= 2 && p.input,
      mode + ' compile falls back after paints and input')
  }
  await page.evaluate(() => {
    const g = window.__game
    g.die('lost')
    g.ui.onRestart()
  })
  await page.waitForFunction(() => !window.__game._loading)
  check(await page.evaluate(() => window.__game.state.level === 1 && window.__game.state.phase === 'PLAYING'),
    'ordinary death restarts at level one')
  await page.evaluate(() => {
    const g = window.__game
    g.pause()
    const gate = Promise.withResolvers()
    window.release = gate.resolve
    g._precompile = () => { delete g._precompile; return gate.promise }
    g.ui.onStart('late upload', 'sewer')
  })
  await page.waitForFunction(() => !!window.__game._entry?.phases.uploads)
  await page.evaluate(() => { window.__game.cancelEntry(); window.release(true) })
  await play('office')
  check(await page.evaluate(() => window.__game.lastEntry.seedText === 'perf1' && !window.__game.controller.suspended),
    'cancel after upload and retry without stale completion')
  await loss()
  await loss()
  await page.evaluate(() => {
    const g = window.__game
    window.lossExtension = g.renderer.getContext().getExtension('WEBGL_lose_context')
    window.lossExtension.loseContext()
  })
  await page.waitForFunction(() => window.__game._graphicsState === 'lost')
  await page.waitForTimeout(150)
  const prior = errors.length
  await page.evaluate(() => {
    // Do not fault an ordinary paused frame while the loss event is queued.
    window.__game.deferred.render = () => { throw Error('injected invalid frame') }
    window.lossExtension.restoreContext()
  })
  await page.waitForFunction(() => window.__game._graphicsState === 'failed')
  check(await page.evaluate(() => {
    const g = window.__game
    g.resume()
    return g.controller.suspended && g.state.phase === 'PAUSED' &&
      document.querySelector('#graphics-recovery button')?.textContent.includes('Reload')
  }), 'failed recovery keeps simulation suspended and exposes reload')
  const expected = errors.splice(prior)
  check(expected.length === 1 && /graphics recovery failed/.test(expected[0]), 'only injected recovery error')
  await page.locator('#graphics-recovery button').click()
  await page.waitForFunction(() => window.__game && !document.querySelector('#boot'))
  check(await page.evaluate(() => window.__game.state.phase === 'TITLE'), 'reload from failed recovery reaches title')
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    const gate = Promise.withResolvers()
    window.release = gate.resolve
    const prepare = g.cm.prewarmSliced.bind(g.cm)
    g.cm.prewarmSliced = (...args) => {
      args.at(-1).yieldTask = () => { window.disposing = true; return gate.promise }
      return prepare(...args)
    }
    g.ui.onStart('dispose-me','office')
  })
  await page.waitForFunction(() => window.disposing)
  await page.evaluate(() => { window.__game.dispose(); window.release() })
  await page.waitForTimeout(200)
  check(await page.evaluate(() => {
    const g = window.__game
    return g._disposed && !g._running && !g._loading && !g._entry && g.lastEntry.outcome === 'cancelled'
  }), 'disposing a loading scene cancels its callbacks')
  return probes
}
