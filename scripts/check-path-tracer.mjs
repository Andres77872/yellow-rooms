// Run against a fresh production build. --software exercises the entire
// WebGPU/WebGL bridge on SwiftShader, never as a performance benchmark.
// --vulkan selects the same Linux hardware path as check-browser.mjs.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'

const software = process.argv.includes('--software')
const vulkan = process.argv.includes('--vulkan')
const server = await preview({ preview: { host: '127.0.0.1', port: 0 } })
const origin = new URL(server.resolvedUrls.local[0]).origin
let browser
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
    args: software ? ['--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--use-angle=swiftshader']
      : vulkan ? ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan'] : [],
  })
  const page = await browser.newPage({ viewport: software ? { width: 640, height: 360 } : { width: 1280, height: 720 } })
  const errors = []
  page.setDefaultTimeout(90_000)
  page.on('pageerror', error => { errors.push(error.message); console.error(error.message) })
  page.on('console', msg => {
    if (msg.type() === 'error') {
      errors.push(msg.text())
      if (!msg.text().includes('simulated worker exit')) console.error(msg.text().slice(0, 1000))
    }
    if (msg.type() === 'warning') console.warn(msg.text().slice(0, 300))
  })
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort()
  })
  await page.addInitScript(() => {
    localStorage.setItem('yellowrooms.settings', JSON.stringify({
      preset: 'low', noise: 'off', volume: 0, music: 0,
    }))
  })
  await page.goto(origin + '/?touch=0&seed=trace')
  await page.waitForFunction(() => window.__game && !document.querySelector('#boot'))
  const shot = async name => {
    if (process.env.YR_RESULTS) await page.screenshot({ path: process.env.YR_RESULTS + '/' + name + '.png' })
  }
  const menu = page.locator('#title-settings')
  await page.locator('#btn-settings').click()
  await menu.locator('[data-k="advToggle"]').click()
  const mode = menu.locator('[data-k="pathTracer"]')
  const quality = menu.locator('[data-k="traceQuality"]')
  assert.equal(await mode.inputValue(), 'off')
  assert(await quality.isHidden())
  assert(await mode.isEnabled(), 'A WebGPU-capable desktop browser is required')
  await mode.selectOption('viewer')
  assert(await quality.isVisible())
  await quality.selectOption('performance')
  await menu.locator('[data-k="traceHelp"]').scrollIntoViewIfNeeded()
  await shot('settings')
  assert.equal(await page.locator('#p-pause [data-k="traceQuality"]').inputValue(), 'performance')
  await quality.selectOption('balanced')
  await mode.selectOption('off')
  await page.locator('#btn-settings-close').click()
  await page.evaluate(async () => {
    const g = window.__game
    g.controller.lock = () => {}
    await g.whenAssetsSettled()
    await g.ui.onStart('trace', 'office')
  })
  await page.waitForFunction(() => window.__game.state.phase === 'PLAYING' && !window.__game._loading)
  const state = () => page.evaluate(() => {
    const g = window.__game
    const p = g.pathTrace
    return { mode: p.mode, active: p.active, live: p.live, hook: !!g.deferred.pathTraceHook?.enabled,
      phase: g.state.phase, error: p.error, available: p.availability.ok, samples: p.session?.stats.samples,
      frames: p.session?.stats.frames, size: [p.session?.stats.traceWidth, p.session?.stats.traceHeight],
      backend: p.session?.backend, adapter: p.session?.adapterInfo, notice: document.querySelector('[data-path-tracer-label]')?.textContent }
  })
  const off = await state()
  console.log('Default', off)
  assert.equal(off.mode, 'off')
  assert(!off.hook && off.available, 'A WebGPU-capable desktop browser is required')
  assert(await page.evaluate(() => !performance.getEntriesByType('resource')
    .some(r => /tracerWorker|PathTraceRealtime|three-webgpu/.test(r.name))))
  const waitForLight = async () => {
    await page.waitForFunction(() => {
      const p = window.__game.pathTrace
      return p.error || (p.session?.stats.frames >= 3 && p.session.blend.hasFrame && window.__game.deferred.lightUniforms.uPathMode.value > 0)
    })
    const result = await state()
    console.log('Traced', result)
    assert(!result.error && result.hook && result.frames >= 3)
    assert(await page.evaluate(() => {
      const b = window.__game.pathTrace.session.blend
      return b.traceTex.image.data.some((v, i) => i % 4 !== 3 && v > 0 && v < 0x7c00)
    }), 'expected finite non-black RGB readback')
  }
  await page.waitForTimeout(700)
  await shot('raster')
  await page.evaluate(() => window.__game._applySetting('pathTracer', 'realtime'))
  await waitForLight()
  await shot('realtime')
  await page.keyboard.press('p')
  assert(!(await state()).hook)
  await page.keyboard.press('p')
  assert((await state()).hook)
  // Exercise the alternate lighting variant, moving beam and a resize.
  await page.evaluate(async () => {
    const g = window.__game
    g.controller.toggleFlashlight()
    g._applySetting('look', 'classic')
    await g.deferred.whenLightingReady()
  })
  await page.setViewportSize(software ? { width: 544, height: 306 } : { width: 1024, height: 576 })
  await waitForLight()
  await page.waitForFunction(() => {
    const g = window.__game
    return g.state.flashlightOn && g.deferred.variant.pathTrace && !g.deferred.variant.pbr &&
      g.deferred.lightUniforms.uPathMode.value === 1 && g.pathTrace.realtime.blend.hasFrame
  })
  await shot('classic')
  await page.evaluate(() => window.__game._applySetting('pathTracer', 'viewer'))
  assert(!(await state()).active)
  await page.keyboard.press('p')
  await waitForLight()
  assert((await state()).live)
  await shot('viewer')
  // Sample the central 10% of this fixed pose. The lit wall should have
  // a beam, even with Classic's lower, nonphysical raster intensities.
  const beam = await page.evaluate(() => {
    const { data, width, height } = window.__game.pathTrace.session.blend.traceTex.image
    let bright = 0
    let n = 0
    for (let y = Math.floor(height * 0.45); y < height * 0.55; y++) {
      for (let x = Math.floor(width * 0.45); x < width * 0.55; x++) {
        const index = (y * width + x) * 4
        // Positive IEEE-754 half values sort in the same order as uint16.
        const red = data[index]
        if (red > 0x2800 && red < 0x7c00) bright++
        n++
      }
    }
    return bright / n
  })
  console.log('Bright pixels under the beam', beam)
  assert(beam > 0.1)

  const before = await page.evaluate(() => {
    const g = window.__game
    const pose = [g._time, g.camera.rotation.y]
    g.controller.yaw += 0.3
    return pose
  })
  await page.waitForFunction(y => Math.abs(window.__game.camera.rotation.y - y) > 0.2, before[1])
  assert.equal(await page.evaluate(() => window.__game._time), before[0])
  await page.keyboard.press('p')
  assert(!(await state()).active)
  assert.deepEqual(errors, [])

  // Inject a worker failure during startup. Verify the UI is released
  // immediately and that late callbacks cannot attach the old shader.
  await page.evaluate(async () => {
    const path = window.__game.pathTrace
    path.open()
    while (!path.session?.worker && !path.error) await new Promise(resolve => setTimeout(resolve, 10))
    path.session.worker.dispatchEvent(new ErrorEvent('error', { message: 'simulated worker exit', cancelable: true }))
  })
  await page.waitForFunction(() => !!window.__game.pathTrace.error)
  const failed = await state()
  assert.match(failed.error, /simulated worker exit/)
  assert(!failed.active && !failed.hook && failed.notice.includes('retry'))
  await page.waitForFunction(() => !window.__game.deferred.lightingPending)
  assert.equal(errors.length, 1)
  assert.match(errors.pop(), /Experimental WebGPU path tracer failed/)
  await page.keyboard.press('p')
  assert((await state()).active)
  await page.evaluate(() => window.__game._applySetting('pathTracer', 'off'))
  const end = await state()
  assert(!end.hook && !end.active && !end.notice && end.phase === 'PLAYING')
  assert.deepEqual(errors, [])
  console.log('PASS · settings, default off, realtime, comparison, resize, Classic, viewer, frozen look, failure and cleanup')
} finally {
  await browser?.close()
  await server.close()
}
