// Isolated production check. No persistent user profile, remote requests or screenshot comparisons in timed loops.
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'

const output = resolve(process.env.YR_RESULTS || 'reports/browser-check')
const outDir = resolve(process.env.YR_DIST || 'dist')
const full = process.argv.includes('--full')
const hardware = process.argv.includes('--vulkan')
const errors = []
const report = { chrome: null, errors, entries: [], preview: {}, checks: [] }
await mkdir(output, { recursive: true })
const network = { host: '127.0.0.1', port: 0 }
const server = process.argv.includes('--dev')
  ? await (await createServer({ server: network })).listen()
  : await preview({ build: { outDir }, preview: network })
const origin = new URL(server.resolvedUrls.local[0]).origin
let browser
let page
const check = (ok, label) => {
  assert.ok(ok, label)
  report.checks.push(label)
  console.log('OK', label)
}
async function open(route, width, height, touch = false, deviceScaleFactor = 1) {
  await page?.context().close()
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: touch, deviceScaleFactor, reducedMotion: 'reduce' })
  await ctx.route('**/*', route => {
    const url = new URL(route.request().url())
    return url.origin === origin || ['blob:', 'data:'].includes(url.protocol) ? route.continue() : route.abort()
  })
  await ctx.addInitScript(() => {
    localStorage.setItem('yellowrooms.settings', JSON.stringify({
      experimentalMaps: location.search.includes('family=babel'), preset: 'high', flashShadowQuality: 'high', noise: 'off',
    }))
  })
  page = await ctx.newPage()
  page.setDefaultTimeout(60000)
  page.on('pageerror', err => { errors.push(err.message); console.error(err.message) })
  page.on('console', msg => {
    if (msg.type() === 'error') { errors.push(msg.text().slice(0, 500)); console.error(errors.at(-1)) }
  })
  await page.goto(origin + route)
  if (route.startsWith('/editor')) await page.waitForFunction(() => !!window.__editor)
  else {
    await page.waitForFunction(() => window.__game && !document.querySelector('#boot'))
    await page.evaluate(async () => {
      const g = window.__game
      await g.whenAssetsSettled()
      await g.deferred.whenLightingReady()
    })
  }
}
const shot = (name) => page.screenshot({ path: resolve(output, name + '.png') })
async function assertResume() {
  const box = await page.locator('#btn-resume').boundingBox()
  const { width, height } = page.viewportSize()
  check(box && box.x >= 0 && box.y >= 0 && box.y + box.height <= height && box.x + box.width <= width &&
    await page.evaluate(() => document.activeElement.id === 'btn-resume'), `Resume visible and focused at ${width}x${height}`)
}
async function play(family) {
  await page.evaluate(f => window.__game.ui.onStart('perf1', f), family)
  await page.waitForFunction(() => !window.__game._loading)
  const entry = await page.evaluate(() => {
    const g = window.__game
    return { ...g.lastEntry, phase: g.state.phase, chunks: g.cm.chunks.size, pending: g.cm.lightGrid.pending }
  })
  report.entries.push(entry)
  check(entry.outcome === 'ready' && entry.phase === 'PLAYING' && entry.chunks > 0, family + ' entry')
}
async function measure(family) {
  const perf = await page.evaluate(async () => {
    const g = window.__game
    const raf = () => new Promise(resolve => requestAnimationFrame(resolve))
    const frames = async n => { for (let i = 0; i < n; i++) await raf() }
    await frames(12)
    g.startMeasurements({ gpu: true })
    await frames(40)
    g.controller.toggleFlashlight()
    for (let i = 0; i < 120; i++) {
      g.controller.yaw += i < 60 ? 0.024 : -0.024
      await raf()
    }
    g.controller.toggleFlashlight()
    return g.stopMeasurements()
  })
  report.performance ??= {}
  report.performance[family] = perf
  check(perf.totalCallbacks >= 150 && perf.memory.targetBytes > 0, family + ' measured moving flashlight')
}
async function strictStills() {
  report.stills = await page.evaluate(async () => {
    const g = window.__game
    const r = g.renderer
    const gl = r.getContext()
    const original = g.settings.get('look')
    const results = {}
    const read = () => {
      g.deferred.render(g._time)
      const bytes = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
      return bytes
    }
    try {
      for (const look of ['camcorder', 'classic', 'neutral', 'liminalPhoto', 'semiRealistic']) {
        g._applySetting('look', look)
        await g.deferred.whenLightingReady()
        const capture = g.capture({ strict: true, frame: 23 })
        const stored = localStorage.getItem('yellowrooms.settings')
        g.applyCapture(JSON.parse(JSON.stringify(capture)))
        g.deferred.render(g._time)
        const a = read()
        const b = read()
        let changed = 0
        let range = 0
        for (let i = 0; i < a.length; i += 4) {
          if (a[i] !== b[i] || a[i+1] !== b[i+1] || a[i+2] !== b[i+2]) changed++
          range = Math.max(range, a[i])
        }
        g.resumeFromCapture()
        results[look] = { changed, range, persisted: stored !== localStorage.getItem('yellowrooms.settings') }
      }
    } finally {
      g.resumeFromCapture()
      g._applySetting('look', original)
      await g.deferred.whenLightingReady()
    }
    return results
  })
  console.log('Strict redraws', report.stills)
  check(Object.values(report.stills).every(s => s.range > 10 && s.changed === 0 && !s.persisted), 'five stable strict stills')
}

async function loss(phase = 'PAUSED') {
  await page.evaluate(() => {
    const g = window.__game
    window.lossExtension = g.renderer.getContext().getExtension('WEBGL_lose_context')
    window.lossExtension.loseContext()
  })
  await page.waitForSelector('#graphics-recovery')
  const state = () => page.evaluate(() => {
    const g = window.__game
    return [g.state.phase, g._time, g.state.level, g.state.battery, g.state.stamina, g.controller.pos.toArray(),
      g.enemies.map(e => e.pos?.toArray()), g._transT]
  })
  const before = await state()
  await page.keyboard.press('Escape')
  await page.keyboard.press('f')
  await page.waitForTimeout(350)
  assert.deepEqual(await state(), before)
  await page.evaluate(() => window.lossExtension.restoreContext())
  await page.waitForFunction(() => !window.__game._graphicsState)
  check((await state())[0] === phase, 'context recovery preserves ' + phase)
}
async function routes() {
  const development = process.argv.includes('--dev')
  const loaded = () => page.evaluate(() => performance.getEntriesByType('resource')
    .filter(e => /generatorTable-|hookTable-|plannerTable-/.test(e.name)).length)
  if (!development) check(await loaded() === 0, 'optional tables absent on Office startup')
  await open('/?family=poolrooms&seed=perf1&touch=0', 1024, 600)
  check(await page.evaluate(() => window.__game.state.mapFamily === 'office'), 'disabled optional deep link keeps Office')
  if (!development) {
    const first = errors.length
    await page.route('**/generatorTable-*.js', route => route.abort())
    await page.evaluate(() => {
      const g = window.__game
      g.controller.lock = () => {}
      g._applySetting('experimentalMaps', true)
      g.ui.onStart('perf1', 'poolrooms')
    })
    await page.waitForFunction(() => !window.__game._loading)
    check(await page.evaluate(() => window.__game.state.phase === 'TITLE' &&
      window.__game.ui.el.familyNote.textContent.includes('download failed')), 'failed module fetch blocks activation and shows retry advice')
    report.expectedFailure = errors.splice(first)
    check(report.expectedFailure.every(e => /Failed to load resource|level build failed|dynamically imported/.test(e)), 'only injected failure occurred')
    await page.unroute('**/generatorTable-*.js')
    await page.reload()
    await page.waitForFunction(() => window.__game && !document.querySelector('#boot'))
  }
  await page.evaluate(() => {
    window.__game.controller.lock = () => {}
    window.__game._applySetting('experimentalMaps', true)
  })
  await play('poolrooms')
  check(await page.evaluate(() => window.__game.state.mapFamily === 'poolrooms'), 'optional toggle activates the selected family')
  await page.evaluate(() => {
    const g = window.__game
    g._applySetting('experimentalMaps', false)
    g.pause()
    g.ui.onRestart()
  })
  await page.waitForFunction(() => !window.__game._loading)
  check(await page.evaluate(() => window.__game.state.mapFamily === 'poolrooms' &&
    window.__game.state.phase === 'PLAYING'), 'optional opt-out preserves current restart')
  await page.keyboard.press('F2')
  await page.waitForFunction(() => window.__game.debugMode.active)
  await page.keyboard.press('F2')
  check(await page.evaluate(() => !window.__game.debugMode.active), 'debug loads on demand')
  await open('/?family=babel&seed=perf1&touch=0', 1280, 720)
  check(await page.evaluate(() => window.__game.state.mapFamily === 'babel'), 'opted-in title deep link')
  if (!development) check(await loaded() === 3, 'three optional entry tables loaded once')
  await open('/editor', 1366, 768)
  check(await page.evaluate(() => !!window.__editor), 'editor startup')
}

async function tracing() {
  await page.evaluate(() => { window.__game.controller.lock = () => {} })
  await play('office')
  check(await page.evaluate(() => !performance.getEntriesByType('resource').some(r => /tracerWorker|PathTraceRealtime|three-webgpu/.test(r.name))),
    'no tracing worker or WebGPU imports when off')
  report.tracing = await page.evaluate(async () => {
    const g = window.__game
    const path = g.pathTrace
    const wait = async predicate => {
      const start = performance.now()
      while (!predicate() && !path.error && performance.now() - start < 15000) {
        await new Promise(resolve => setTimeout(resolve, 100))
      }
    }
    const out = { available: path.availability.ok }
    if (out.available) {
      g._applySetting('pathTracer', 'realtime')
      await wait(() => path.realtime?.stats.frames > 0)
      out.realtime = { frames: path.realtime?.stats.frames ?? 0, backend: path.realtime?.backend, error: path.error }
      g._applySetting('pathTracer', 'viewer')
      path.toggle()
      await wait(() => path.live)
      out.viewer = { live: path.live, error: path.error }
    }
    g._applySetting('pathTracer', 'off')
    return { ...out, raster: !path.active && !path.live && !g.deferred.pathTraceHook }
  })
  console.log(report.tracing)
  check(report.tracing.raster, 'switching off returns to deferred raster')
  if (report.tracing.available) check(report.tracing.realtime.frames && report.tracing.viewer.live, 'real tracing worker and viewer')
}
async function lifecycle() {
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    // Pause one real slice so that browser automation cannot miss the
    // cancellation window on a fast machine.
    const gate = Promise.withResolvers()
    window.releaseSlice = gate.resolve
    const prepare = g.cm.prewarmSliced.bind(g.cm)
    g.cm.prewarmSliced = (x, z, cy, opts) => {
      delete g.cm.prewarmSliced
      return prepare(x, z, cy, { ...opts, yieldTask: () => gate.promise })
    }
    g.ui.onStart('cancelled', 'office')
  })
  await page.waitForFunction(() => window.__game._entry?.slices > 0)
  await page.locator('#btn-cancel-load').click({ timeout: 5000 })
  await page.evaluate(() => window.releaseSlice())
  await page.waitForFunction(() => !window.__game._loading)
  check(await page.evaluate(() => window.__game.state.phase === 'TITLE'), 'cancel during generation')
  await play('office')
  await page.evaluate(() => {
    const g = window.__game
    g._levelComplete()
    g._transT = 0
  })
  await page.waitForFunction(() => window.__game.state.level === 2 && !window.__game._loading)
  check(await page.evaluate(() => window.__game.state.phase === 'PLAYING'), 'transition entry')
  await page.evaluate(() => {
    const g = window.__game
    g.die('void')
    g.ui.onRestart()
  })
  await page.waitForFunction(() => !window.__game._loading)
  check(await page.evaluate(() => window.__game.state.phase === 'PLAYING' && window.__game.state.level === 2),
    'void retry preserves level')
  const stopped = await page.evaluate(async () => {
    const g = window.__game
    const before = g.capture()
    try {
      await g.withRecording({ width: 640, height: 360 }, ({ frame }) => { frame(); throw new Error('interrupt') })
    } catch (e) {
      if (e.message !== 'interrupt') throw e
    }
    const after = g.capture()
    return !g._recording && !g.ui.root.style.visibility && JSON.stringify(before.render) === JSON.stringify(after.render)
  })
  check(stopped, 'recording cleanup after failure')
  report.sizes = {}
  for (const [width, height] of [[1280,720],[1920,1080],[3840,2160]]) {
    await page.setViewportSize({ width, height })
    report.sizes[width] = await page.evaluate(async () => {
      const g = window.__game
      await new Promise(resolve => requestAnimationFrame(resolve))
      g.startMeasurements()
      const { memory } = g.stopMeasurements()
      return { width: g.deferred.gBuffer.width, height: g.deferred.gBuffer.height, ...memory }
    })
  }
  check(report.sizes[3840].targetBytes > report.sizes[1920].targetBytes, 'logical allocation grows with backing size')
}

async function inputChecks() {
  await loss('TITLE')
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    const prepare = g.cm.prewarmSliced.bind(g.cm)
    const gate = Promise.withResolvers()
    window.releaseSlice = gate.resolve
    g.cm.prewarmSliced = (x, z, cy, opts) => {
      delete g.cm.prewarmSliced
      const yieldTask = async () => { await gate.promise; await opts.yieldTask() }
      return prepare(x, z, cy, { ...opts, yieldTask })
    }
    g.ui.onStart('perf1', 'office')
  })
  await page.waitForFunction(() => window.__game._entry?.slices > 0)
  await loss('TITLE')
  await page.evaluate(() => window.releaseSlice())
  await page.waitForFunction(() => !window.__game._loading)
  await assertResume()
  await loss()
  await page.locator('#btn-resume').click()
  await page.evaluate(() => window.__game._levelComplete())
  await loss()
  check(await page.evaluate(() => window.__game._pausedFrom === 'TRANSITION'), 'transition intent survived graphics loss')
  await open('/editor', 1024, 720, false, 3)
  const tabs = page.getByRole('tab')
  await tabs.first().focus()
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('ArrowRight')
    assert.ok(await tabs.nth((i + 1) % 6).evaluate(t => {
      const box = t.getBoundingClientRect()
      const parent = t.parentElement.getBoundingClientRect()
      return t === document.activeElement && t.getAttribute('aria-selected') === 'true' &&
        box.left >= parent.left - 1 && box.right <= parent.right + 1
    }), 'tab must be visible and selected')
  }
  check(true, 'six keyboard-reachable tabs at 1024 CSS pixels')
  const field = page.getByRole('textbox', { name: 'Document name' })
  await field.fill('Browser restore')
  await field.press('Enter')
  await page.waitForFunction(() => document.querySelector('.edt-save')?.dataset.state === 'saved')
  const pending = page.waitForEvent('download')
  await page.keyboard.press('Control+s')
  const download = await pending
  check(download.suggestedFilename() === 'Browser_restore.yrmap', 'keyboard rename, save announcement and matching export')
  await page.evaluate(() => {
    const a = window.__editor
    a.bake({ seedText: 'perf1', family: 'office', radius: 1, center: { cx: 0, cz: 0 }, floors: [0] })
    a.setPreview(true)
  })
  await page.setViewportSize({ width: 2400, height: 1400 })
  const measurement = await page.evaluate(() => {
    const p = window.__editor.preview
    p.resize()
    p.render()
    const before = p.renderer.info.render.frame
    p.setClip('floor')
    p.render()
    const el = p.renderer.domElement
    return { refreshed: p.renderer.info.render.frame > before, pixels: el.width * el.height,
      dpr: devicePixelRatio, cssWidth: el.clientWidth, cssHeight: el.clientHeight }
  })
  report.highDpr = measurement
  check(measurement.refreshed && measurement.dpr === 3 && measurement.pixels <= 3840 * 2160 &&
    measurement.cssWidth * measurement.cssHeight * 4 > 3840 * 2160, 'high DPR preview caps backing pixels and invalidates on clipping')
}

async function editor() {
  await open('/editor', 1366, 768)
  await page.evaluate(async () => {
    const app = window.__editor
    app.bake({ seedText: 'perf1', family: 'office', radius: 1, center: { cx: 0, cz: 0 }, floors: [0] })
    app.renameDocument('Recovery fixture')
    await app._autosave()
  })
  await page.reload()
  await page.waitForFunction(() => window.__editor?.map.meta.name === 'Recovery fixture')
  check(await page.evaluate(() => window.__editor.map.chunks.size > 0), 'editor saved map and restored name and chunks')
  await shot('editor')
  const editorChecks = await page.evaluate(() => {
    const a = window.__editor
    const tabs = [...document.querySelectorAll('.edt-tab')]
    const names = tabs.map(t => t.innerText)
    const full = tabs.every(t => t.scrollWidth <= t.clientWidth + 1)
    a.runLight()
    const office = a.sim.light?.cy === 0
    a.newMap()
    const cleared = a.sim.light === null
    a.bake({ seedText: 'perf1', family: 'sewer', radius: 1, center: { cx: 0, cz: 0 }, floors: [0] })
    const stale = !!a.sim.light
    a.runLight()
    return { office, cleared, stale, sewer: a.sim.light?.cy === 0, full, names }
  })
  report.editorChecks = editorChecks
  check(editorChecks.office && editorChecks.cleared && !editorChecks.stale && editorChecks.sewer, 'Office → New → Sewer retires the old light field')
  check(editorChecks.names.length === 6 && editorChecks.full, 'editor tabs retain their visible names')
  await page.evaluate(() => window.__editor.setPreview(true))
  await page.waitForTimeout(1500)
  const frames = () => page.evaluate(() => window.__editor.preview.renderer.info.render.frame)
  const frame = await frames()
  await page.waitForTimeout(5000)
  check(frame > 0 && frame === await frames(), 'no idle Geometry submissions in five seconds')
  report.preview = await page.evaluate(full => {
    const a = window.__editor
    const counts = []
    const swaps = full ? 50 : 6
    for (let i = 0; i < swaps; i++) {
      a.map.meta.palette = i % 2 ? 'office' : 'hotel'
      a.preview.sync(null)
      a.preview.render()
      counts.push(a.preview.renderer.info.memory.textures)
    }
    const reopen = []
    for (let i = 0; i < (full ? 10 : 2); i++) {
      a.setPreview(false)
      a.setPreview(true)
      a.preview.render()
      reopen.push(a.preview.renderer.info.memory.textures)
    }
    a.setPreviewMode('semiRealistic')
    a.preview.render()
    return { counts, reopen, zones: [...a.preview.built.values()].filter(b => b.zoneMap).length }
  }, full)
  check(report.preview.zones > 0 && [report.preview.counts, report.preview.reopen].every(
    a => Math.max(...a) - Math.min(...a) <= 1), 'stable texture counts after palette swaps and preview reopen')
  await shot('preview')
}

try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', chromiumSandbox: true,
    headless: !process.argv.includes('--visible'),
    args: ['--mute-audio', '--disable-dev-shm-usage', ...(process.argv.includes('--wayland') ?
      ['--ozone-platform=wayland'] : []), ...(hardware ?
      ['--enable-gpu', '--use-angle=vulkan', '--enable-features=Vulkan', '--enable-webgl-developer-extensions'] : [])],
  })
  report.chrome = browser.version()
  await open('/?seed=perf1&touch=0', 1280, 720)
  report.renderer = await page.evaluate(() => {
    const gl = window.__game.renderer.getContext()
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'unavailable'
  })
  console.log(report.renderer)
  if (process.argv.includes('--walk')) {
    const { controllerTrial } = await import('./controller-trial.mjs')
    report.walk = await controllerTrial(page, check)
  } else if (process.argv.includes('--resilience')) {
    const { resilience } = await import('./resilience.mjs')
    report.resilience = await resilience({ page, check, errors, play, shot })
  } else if (process.argv.includes('--threat')) {
    const { threat } = await import('./threat-trial.mjs')
    report.threat = await threat(page, check)
  } else if (process.argv.includes('--warm')) {
    const { warm } = await import('./warm-trial.mjs')
    report.warm = await warm(page, check)
  } else if (process.argv.includes('--faults')) {
    const { faults } = await import('./entry-faults.mjs')
    report.probes = await faults({ page, check, errors, play, loss })
  } else if (process.argv.includes('--startup')) {
    const { startup } = await import('./startup.mjs')
    report.startup = await startup({ browser, origin, check })
  } else if (process.argv.includes('--rollback')) {
    const { rollback } = await import('./rollback.mjs')
    report.rollback = await rollback({ browser, origin, check })
  } else if (process.argv.includes('--sustain')) {
    const { sustain } = await import('./sustain.mjs')
    report.sustained = await sustain(page, output)
  } else if (process.argv.includes('--render-trials')) {
    const { renderTrials } = await import('./render-trials.mjs')
    report.trials = await renderTrials(page, output)
  } else if (process.argv.includes('--landmarks')) {
    const { landmarks } = await import('./landmark-trial.mjs')
    report.landmarks = await landmarks(page, output)
  } else if (process.argv.includes('--acceptance')) {
    const { acceptance } = await import('./acceptance.mjs')
    report.acceptance = await acceptance({ open, current: () => page, check, output, errors, shot })
  } else if (process.argv.includes('--presentation')) {
    const { presentation } = await import('./presentation.mjs')
    report.presentation = await presentation(page, output)
  } else if (process.argv.includes('--soak')) {
    const { soak } = await import('./soak.mjs')
    report.soak = await soak(page, output)
  } else if (process.argv.includes('--input')) {
    await inputChecks()
  } else if (process.argv.includes('--lighting')) {
    const { lightingTrial } = await import('./lighting-trial.mjs')
    await open('/?family=poolrooms&seed=perf1&touch=0', 768, 768)
    report.lighting = await lightingTrial(page, check)
  } else if (process.argv.includes('--gallery')) {
    const { gallery } = await import('./world-gallery.mjs')
    report.worlds = await gallery(page, output)
  } else if (process.argv.includes('--routes')) {
    await routes()
  } else if (process.argv.includes('--trace')) {
    await tracing()
  } else if (process.argv.includes('--lifecycle')) {
    await lifecycle()
  } else if (process.argv.includes('--entries')) {
    const { entryTrial } = await import('./entry-trial.mjs')
    report.trials = await entryTrial(page, output)
  } else if (process.argv.includes('--video')) {
    const { videoTrial } = await import('./video-trial.mjs')
    const { colorCheck } = await import('./color-check.mjs')
    report.chart = colorCheck(output)
    report.video = await videoTrial(page, output)
  } else {
    await page.locator('#btn-settings').click()
    await page.keyboard.press('Shift+Tab')
    check(await page.evaluate(() => !!document.activeElement.closest('#title-settings')), 'backwards focus wrap')
    await page.keyboard.press('Tab')
    check(await page.evaluate(() => document.activeElement.id === 'btn-settings-close'), 'forward focus wrap')
    await page.setViewportSize({ width: 320, height: 640 })
    await page.locator('#title-settings [data-k="advToggle"]').click()
    await shot('settings-narrow')
    check(await page.locator('#title-settings').evaluate(e => e.scrollWidth <= e.clientWidth + 1), '320px settings reflow')
    await page.keyboard.press('Escape')
    check(await page.evaluate(() => document.activeElement.id === 'btn-settings'), 'Escape restores focus')
    await page.setViewportSize({ width: 1280, height: 720 })
    await page.evaluate(() => { window.__game.controller.lock = () => {} })
    await play('office')
    await shot('office')
    if (full) {
      await measure('office')
      await strictStills()
    }
    await loss()
    await assertResume()
    if (full) {
      for (const family of ['hotel', 'sewer', 'tower', 'lattice']) {
        await play(family)
        await shot(family)
        await measure(family)
        await page.evaluate(() => window.__game.pause())
      }
    }
    await open('/?seed=perf1&touch=1', 844, 390, true)
    await play('office')
    const light = page.locator('.tc-btn-light')
    await light.press('Enter')
    check(await page.evaluate(() => window.__game.state.flashlightOn), 'native Enter flashlight activation')
    await light.press('Space')
    check(await page.evaluate(() => !window.__game.state.flashlightOn), 'native Space flashlight activation')
    await page.locator('.tc-btn-pause').tap()
    await assertResume()
    await shot('pause')
    await page.setViewportSize({ width: 640, height: 360 })
    await assertResume()
    if (full) {
      await open('/?family=babel&seed=perf1&touch=0&heading=clear', 1280, 720)
      await page.evaluate(() => { window.__game.controller.lock = () => {} })
      await play('babel')
      check(await page.evaluate(() => window.__game.state.mapFamily === 'babel'), 'optional deep link')
      await shot('babel')
    }
    await editor()
  }
  assert.deepEqual(errors, [])
} finally {
  if (page && !page.isClosed()) await shot('last').catch(() => {})
  await writeFile(resolve(output, 'checks.json'), JSON.stringify(report, null, 2) + '\n')
  await browser?.close()
  await server.close()
}
