// Production-only GPU and interaction checks with an isolated user profile.
// All requests are satisfied from the local build. No HTTP service is needed.
import { strict as assert } from 'node:assert'
import { mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, sep } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { checkLightWorld, checkLightControls } from './spatial-lighting-checks.mjs'
import { worlds } from '../src/spatial/catalog.js'

const { values: opts } = parseArgs({
  options: {
    vulkan: { type: 'boolean' },
    lighting: { type: 'boolean' },
    ldr: { type: 'boolean' },
    benchmark: { type: 'boolean' },
    full: { type: 'boolean' },
    moving: { type: 'boolean' },
    interior: { type: 'boolean' },
    sweep: { type: 'boolean' },
    cinematic: { type: 'boolean' },
    pursuit: { type: 'boolean' },
    family: { type: 'string' },
    seed: { type: 'string', default: '0' },
    level: { type: 'string', default: '1' },
    frames: { type: 'string', default: '96' },
  },
})
const families = opts.family?.split(',') ?? Object.keys(worlds)
const level = Number(opts.level)
assert.ok(Number.isSafeInteger(level) && level >= 1 && level <= 1e6, 'Invalid starting level')
assert.ok(
  !opts.sweep || (opts.benchmark && !opts.moving),
  'A mechanical sweep needs a fixed benchmark camera',
)
const report = {
  errors: [],
  checks: [],
  worlds: [],
  seed: opts.seed,
  level,
  preset: opts.cinematic ? 'cinematic' : 'ultra',
  sweep: !!opts.sweep,
}
for (const id of families) assert.ok(Object.hasOwn(worlds, id), 'Unknown family ' + id)
const dist = resolve(process.env.YR_DIST || 'dist')
const out = resolve(process.env.YR_RESULTS || 'reports/spatial')
await mkdir(out, { recursive: true })
const origin = 'http://localhost:8713'
const flags = ['--mute-audio', '--disable-dev-shm-usage']
if (opts.vulkan)
  flags.push(
    '--enable-gpu',
    '--use-angle=vulkan',
    '--enable-features=Vulkan',
    '--enable-webgl-developer-extensions',
  )
const browser = await chromium.launch({
  executablePath: process.env.YR_BROWSER || '/usr/bin/google-chrome',
  headless: true,
  chromiumSandbox: true,
  args: flags,
})
report.chrome = browser.version()
function check(ok, label) {
  assert.ok(ok, label)
  report.checks.push(label)
}
async function newPage(width, height, touch = false) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: touch,
    reducedMotion: 'reduce',
  })
  await ctx.route('**/*', async (route) => {
    const u = new URL(route.request().url())
    if (['blob:', 'data:'].includes(u.protocol)) return route.continue()
    if (u.origin !== origin) return route.abort()
    const file = resolve(dist, '.' + (u.pathname === '/' ? '/index.html' : decodeURIComponent(u.pathname)))
    if (!file.startsWith(dist + sep)) return route.abort()
    try {
      await route.fulfill({ path: file })
    } catch {
      report.errors.push('missing ' + u.pathname)
      await route.abort()
    }
  })
  if (opts.ldr)
    await ctx.addInitScript(() => {
      const gl = WebGL2RenderingContext.prototype
      const original = gl.getExtension
      gl.getExtension = function (name) {
        return name === 'EXT_color_buffer_float' ? null : original.call(this, name)
      }
    })
  const page = await ctx.newPage()
  page.setDefaultTimeout(45000)
  page.on('pageerror', (e) => report.errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') report.errors.push(m.text().slice(0, 1200))
  })
  return page
}
async function open(page, id) {
  await page.goto(origin + '/?world=' + id + '&seed=' + encodeURIComponent(opts.seed) + '&level=' + level)
  await page.waitForFunction(() => window.__game?.ready && !document.querySelector('#boot'))
}
async function snapshot(page, id) {
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  )
  await page.screenshot({ path: join(out, id + '.png') })
}

// Timestamp the actual WebGL workload. The camera turns a full revolution
// and the beam is on for half the samples. No screenshots in timed loops.
async function measure({ frames, moving, interior, sweep }) {
  const refreshes = []
  const e = window.__game,
    gl = e.renderer.getContext()
  const timer = gl.getExtension('EXT_disjoint_timer_query_webgl2')
  const pending = [],
    gpu = [],
    cpu = []
  const original = e.camera.rotation.clone()
  const startPosition = e.player.pos.clone()
  let base = 0
  if (!moving && interior) {
    // Repeat the turn in the middle of a verified walk. Render the first
    // upload before timing and keep this separate from the live input run.
    const world = e.space.data
    const route = world.routes[world.cycle.initial]
    const i = Math.floor(route.length * 0.53)
    const point = route[i]
    e.player.place({ p: point.slice(0, 3), low: !!point[3], pitch: -0.09, yaw: 0 })
    e.view.draw(1.3)
    original.copy(e.camera.rotation)
    startPosition.copy(e.player.pos)
  }
  if (moving) {
    // Keep browser permissions out of the sample. Input and simulation
    // otherwise use the normal session code, including the pursuit worker.
    e.player.lock = () => {}
    await e.startRun(e.state.mapFamily, e.state.seedText, e.state.level)
    const limit = performance.now() + 6000
    while (!e.hunter?.pos && performance.now() < limit) await new Promise((r) => setTimeout(r, 10))
    e.settings.data.frameLimit = 'off'
    e.player.keys.add('KeyW')
    e.hunter.grace = 0
    e.cycle.request()
    base = performance.now()
  }
  const quantile = (arr, f) =>
    arr.length
      ? Number(
          arr
            .slice()
            .sort((a, b) => a - b)
            [Math.floor((arr.length - 1) * f)].toFixed(3),
        )
      : null
  const summary = (a) => ({
    n: a.length,
    p50: quantile(a, 0.5),
    p95: quantile(a, 0.95),
    p99: quantile(a, 0.99),
  })
  const settle = async () => {
    gl.flush()
    const until = performance.now() + 10000
    while (pending.length) {
      if (performance.now() > until) throw Error('GPU timer timeout')
      const query = pending[0]
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        await new Promise((resolve) => setTimeout(resolve, 3))
        continue
      }
      if (!gl.getParameter(timer.GPU_DISJOINT_EXT))
        gpu.push(gl.getQueryParameter(query, gl.QUERY_RESULT) / 1e6)
      gl.deleteQuery(query)
      pending.shift()
    }
  }
  const initial = e.space.amount
  for (let i = -10; i < frames; i++) {
    // Exercise both ends and every intermediate light/caster transform.
    if (sweep) e.space.set(i <= 0 ? 0 : i / (frames - 1))
    if (moving) {
      e.state.flashlightOn = i >= frames / 2
      e.player.yaw = original.y + Math.sin((i / frames) * 6.28) * 0.34
    } else e.camera.rotation.y = original.y + (2 * Math.PI * i) / frames
    let q
    if (timer && i >= 0) {
      q = gl.createQuery()
      gl.beginQuery(timer.TIME_ELAPSED_EXT, q)
    }
    const start = performance.now()
    if (moving) e.frame(base + (i + 10) * (1000 / 60))
    else e.view.draw(5 + i / 60, i % frames < frames / 2 ? 39 : 0)
    if (i >= 0) {
      cpu.push(performance.now() - start)
      if (sweep) refreshes.push(e.view.lamps.refreshed)
    }
    if (q) {
      gl.endQuery(timer.TIME_ELAPSED_EXT)
      pending.push(q)
    }
    if (pending.length >= 12) await settle()
  }
  await settle()
  e.camera.rotation.copy(original)
  if (sweep) e.space.set(initial)
  const live = moving
    ? {
        metres: e.player.pos.distanceTo(startPosition),
        cycle: e.space.amount,
        hunter: !!e.hunter?.pos,
        waitingAtEntry: !!e.hunter?.delayed,
        phase: e.state.phase,
        glError: gl.getError(),
      }
    : null
  if (moving) {
    e.player.resetInput()
    e.pause()
  }
  return {
    start: startPosition.toArray(),
    ...(sweep ? { shadowUpdates: summary(refreshes), sweepError: gl.getError() } : {}),
    gpuMs: summary(gpu),
    submitMs: summary(cpu),
    timer: !!timer,
    live,
  }
}

// Exercise the first encounter with the real planning worker and clock.
// Only the stick, the heading and crouch are driven. Wait for each worker
// response so an overloaded test machine cannot race the simulated time.
async function firstPursuit() {
  const e = window.__game
  e.player.lock = () => {}
  await e.startRun(e.state.mapFamily, e.state.seedText, e.state.level)
  const { player, hunter, space, cycle } = e
  const awaitPlan = async () => {
    const until = performance.now() + 15000
    while (hunter?.busy && performance.now() < until) await new Promise((resolve) => setTimeout(resolve, 8))
    if (!hunter?.pos || hunter.busy || hunter.failed) throw Error('No response from the pursuit worker')
  }
  await awaitPlan()
  const path = space.data.routes[space.data.cycle.initial]
  const start = player.pos.clone(),
    from = hunter.pos.clone(),
    previous = from.clone()
  const stats = {
    delayed: !!hunter.delayed,
    spawnDistance: start.distanceTo(from),
    concealed: !space.visible(player.camera.position, from.clone().setY(from.y + hunter.height * 0.8)),
    kind: hunter.kind,
    hunterMetres: 0,
    playerMetres: 0,
  }
  let i = 0
  const last = start.clone()
  for (let frame = 0; frame < 90 * 27; frame++) {
    if (hunter.busy) await awaitPlan()
    player.keys.clear()
    player.setMove(0, 0, false)
    if (i < path.length && (stats.playerMetres < 16 || hunter.delayed)) {
      const [x, , z, low] = path[i]
      const dx = x - player.pos.x,
        dz = z - player.pos.z,
        d = Math.hypot(dx, dz)
      if (d < 0.072) i++
      else {
        if (low || path[i + 1]?.[3]) player.keys.add('KeyC')
        player.yaw = Math.atan2(-dx, -dz)
        // Never ease off completely while a moving walkway pushes back.
        // A proportional throttle alone can stop just short of its target.
        player.setMove(0, Math.max(0.51, Math.min(1, d * 2.9)), false)
      }
    }
    e.step(1 / 90)
    stats.playerMetres += player.pos.distanceTo(last)
    stats.hunterMetres += hunter.pos.distanceTo(previous)
    last.copy(player.pos)
    previous.copy(hunter.pos)
    if (e.state.phase !== 'PLAYING') break
    if (frame % 3 === 2) {
      player.applyFrame(1 / 30)
      e.view.animate(hunter, 1 / 30, player.pos)
      if (hunter.delayed && e.view.figure.visible) throw Error('Early appearance')
      if (!hunter.delayed && stats.appearedAt === undefined) stats.appearedAt = cycle.time
    }
    if (stats.hunterMetres > 5 && stats.playerMetres > 14) break
  }
  stats.phase = e.state.phase
  stats.simulated = cycle.time
  stats.visible = e.view.figure.visible
  stats.distance = player.pos.distanceTo(hunter.pos)
  player.resetInput()
  if (stats.phase === 'PLAYING') e.pause()
  for (const key of Object.keys(stats))
    if (typeof stats[key] === 'number') stats[key] = +stats[key].toFixed(3)
  return stats
}

async function catalogue() {
  const [width, height] = opts.benchmark ? [3440, 1440] : [1440, 810]
  const page = await newPage(width, height)
  await open(page, families[0])
  report.adapter = await page.evaluate((preset) => {
    const e = window.__game
    e.renderer.setAnimationLoop(null)
    e.ui.onSetting('preset', preset)
    const gl = e.renderer.getContext(),
      info = gl.getExtension('WEBGL_debug_renderer_info')
    return {
      renderer: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'masked',
      hdr: e.view.finish.hdr,
      width: gl.drawingBufferWidth,
      height: gl.drawingBufferHeight,
    }
  }, report.preset)
  console.log(report.adapter)
  check(report.adapter.width === width && report.adapter.height === height, 'Full-size drawing buffer')
  await snapshot(page, 'title')
  for (const id of [...families, families[0]]) {
    const repeat = report.worlds.length === families.length
    const stats = await page.evaluate(
      async ({ id, seed, level }) => {
        const e = window.__game,
          t = performance.now()
        await e.preview(id, seed, level)
        const loaded = performance.now()
        e.view.draw(2)
        const gl = e.renderer.getContext()
        // Include the first texture uploads and all shadow faces in entry time.
        const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
        gl.flush()
        while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED) {
          if (performance.now() - t > 30000) throw Error('Render fence timeout')
          await new Promise((r) => setTimeout(r, 3))
        }
        gl.deleteSync(fence)
        const drawn = performance.now()
        e.view.draw(2.1)
        document.getElementById('ui').style.visibility = 'hidden'
        const info = e.renderer.info
        return {
          id: e.space.data.family,
          level: e.space.data.level,
          variant: e.space.data.variant,
          attempt: e.space.data.attempt,
          paths: e.space.data.routes?.length,
          loadMs: Math.round(loaded - t),
          firstFrameMs: Math.round(drawn - t),
          calls: info.render.calls,
          triangles: info.render.triangles,
          ...info.memory,
          programs: info.programs.length,
          missing: e.view.surfaces.missing,
          state: e.state.phase,
          error: gl.getError(),
          ready: e.ready,
        }
      },
      { id, seed: opts.seed, level },
    )
    check(
      stats.id === id && stats.level === level && stats.ready && stats.state === 'TITLE' && stats.paths === 2,
      id + ' is active and certified',
    )
    check(!stats.error && !stats.missing.length, id + ' rendered with all materials')
    if (repeat) {
      report.repeat = stats
      const first = report.worlds[0]
      for (const k of ['textures', 'geometries', 'programs'])
        check(first[k] === stats[k], 'Re-entry retains ' + k + ' budget')
      break
    }
    if (!opts.benchmark) await snapshot(page, id)
    if (opts.benchmark)
      stats.timing = await page.evaluate(measure, {
        frames: Number(opts.frames),
        moving: opts.moving,
        interior: opts.interior,
        sweep: opts.sweep,
      })
    if (opts.sweep) check(!stats.timing.sweepError, id + ' moving architecture and shadow updates')
    if (opts.benchmark && opts.moving) {
      const live = stats.timing.live
      check(
        live.phase === 'PLAYING' && live.hunter && live.metres > 0.1 && !live.glError,
        id + ' live movement and pursuit',
      )
    }
    if (opts.lighting && !opts.benchmark) await checkLightWorld(page, stats, check)
    if (opts.pursuit && !opts.benchmark) {
      stats.pursuit = await page.evaluate(firstPursuit)
      const p = stats.pursuit
      console.log(id, 'encounter', JSON.stringify(p))
      check(
        p.kind === (level % 3 === 0 ? 'pursuer' : 'stalker') &&
          (p.delayed || p.spawnDistance >= 18) &&
          p.visible &&
          p.appearedAt !== undefined &&
          p.phase === 'PLAYING' &&
          p.playerMetres >= 14 &&
          p.hunterMetres >= 5,
        id + ' first active encounter',
      )
    }
    if (opts.full) {
      await page.evaluate(() => {
        const e = window.__game
        e.space.set(1 - e.space.amount)
        e.view.draw(18)
      })
      if (!opts.benchmark) await snapshot(page, id + '-second')
      await page.evaluate(() => {
        const e = window.__game
        e.view.common.neutral.value = 1
        e.view.draw(18)
      })
      if (!opts.benchmark) await snapshot(page, id + '-neutral')
    }
    report.worlds.push(stats)
    console.log(
      id,
      stats.firstFrameMs + ' ms',
      stats.timing?.gpuMs?.p95 ?? '-',
      'GPU p95',
      stats.calls,
      'calls',
    )
  }
  if (opts.ldr) check(!report.adapter.hdr, 'Forced non-HDR path')
  if (opts.lighting && !opts.benchmark) await checkLightControls(page, report, check)
  await page.context().close()
}

async function controls() {
  const page = await newPage(1100, 620)
  await page.goto(origin + '/?seed=classic')
  await page.waitForFunction(() => window.__game && !document.getElementById('boot'))
  check(!(await page.evaluate(() => !!window.__game.space)), 'Classic remains the default')
  await page.locator('#family-select').selectOption('tower')
  await page.locator('#seed-input').fill('C 07 & test')
  const destination = new URL(await page.locator('#world-mode').getAttribute('href'), origin)
  check(
    destination.searchParams.get('world') === 'tower' &&
      destination.searchParams.get('seed') === 'C 07 & test',
    'New Worlds carries the chosen family and seed',
  )
  await page.locator('#world-mode').click()
  await page.waitForFunction(() => window.__game?.ready && !document.getElementById('boot'))
  check(
    await page.evaluate(
      () => window.__game.space.data.family === 'tower' && window.__game.space.data.seed === 'C 07 & test',
    ),
    'New Worlds opens the selected map from classic',
  )
  await page.evaluate(async (seed) => {
    await window.__game.preview('sewer', seed)
  }, opts.seed)
  check((await page.locator('#world-mode').getAttribute('href')) === '/', 'Classic navigation link')
  await page.waitForTimeout(1250)
  const summary = page.locator('#family-note .walk-summary')
  check(
    (await summary.isVisible()) && (await summary.textContent()).includes('m on foot'),
    'Menu reports a walking route',
  )
  const typed = page.locator('#seed-input')
  await typed.fill('A different address')
  check(!(await summary.isVisible()), 'Editing a seed hides the previous route length')
  await typed.fill(opts.seed)
  check(await summary.isVisible(), 'Returning to the current seed restores length')
  await snapshot(page, 'distance')
  const section = page.locator('#world-section')
  await page.locator('#inspect-world').click()
  await page.waitForFunction(() => window.__game.inspector?.status.textContent.includes(' m'))
  await section.locator('[data-phase]').selectOption('1')
  await section.locator('[data-who]').selectOption('upright')
  await section.locator('[data-top]').click()
  await page.waitForFunction(() => window.__game.inspector?.status.textContent.includes(' m'))
  await snapshot(page, 'section')
  await section.locator('[data-layer]').selectOption('0')
  check(
    await page.evaluate(() => {
      const m = window.__game.inspector
      const [s0, s1] = m.data.storeys
      return m.cut.value > s0.y && m.cut.value < s1.y && m.agent.value === 'upright'
    }),
    'Section isolates one physical storey',
  )
  await snapshot(page, 'layer')
  await section.locator('[data-who]').selectOption('compare')
  await page.waitForFunction(() => window.__game.inspector?.status.textContent.includes('of B ≥ 3 m from A'))
  check(
    await page.evaluate(() => {
      const i = window.__game.inspector
      return i.route.children.filter((c) => c.renderOrder < 6).length === 2 && Number.isFinite(i.cut.value)
    }),
    'Two independently swept routes in a single section',
  )
  await snapshot(page, 'detour')
  await section.locator('[data-layer]').selectOption('')
  check(
    await page.evaluate(() => {
      const i = window.__game.inspector
      return i.bottom.value < i.data.storeys[0].y && i.cut.value > i.data.storeys.at(-1).y
    }),
    'All elevations can be restored',
  )
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !window.__game.inspector)
  check(await page.evaluate(() => window.__game.space.amount === 0), 'Inspection is read-only')
  await page.selectOption('#world-level', '3')
  await page.waitForFunction(() => window.__game.ready && window.__game.space.data.level === 3)
  check(new URL(page.url()).searchParams.get('level') === '3', 'Level choice is shareable')
  await page.locator('#random-world').click()
  await page.waitForFunction(() => window.__game.ready && window.__game.space.data.level === 3)
  check(
    await page.evaluate(
      (seed) => window.__game.space.data.seed !== seed && window.__game.previewLevel === 3,
      opts.seed,
    ),
    'Randomising changes the seed at the chosen level',
  )
  await page.evaluate(async () => {
    const e = window.__game
    await Promise.all(
      ['tower', 'suburb', 'train', 'office', 'hotel', 'sewer'].map((id) => e.preview(id, '0')),
    )
  })
  check(
    await page.evaluate(
      () =>
        window.__game.ready &&
        window.__game.space?.data.family === 'sewer' &&
        !window.__game.view.surfaces.missing.length,
    ),
    'Rapid swaps keep the last request',
  )
  await page.locator('#btn-start').click()
  await page.waitForFunction(() => window.__game.state.phase === 'PLAYING' && window.__game.hunter?.pos)
  const before = await page.evaluate(() => window.__game.player.pos.toArray())
  await page.evaluate(() => {
    const e = window.__game
    e.ui.onSetting('minimap', true)
  })
  await page.waitForFunction(
    () =>
      window.__game.track.length > 0 && !document.getElementById('hud-mapwrap').classList.contains('hidden'),
  )
  check(
    await page.evaluate(() => {
      const c = window.__game.ui.el.minimap
      const { data } = c.getContext('2d').getImageData(0, 0, c.width, c.height)
      // Ignore the pointer in the centre. The floor at the entrance is
      // opaque, while the area beyond the survey radius stays translucent.
      const alpha = (x, y) => data[(y * c.width + x) * 4 + 3]
      let floor = 0
      for (let y = 0; y < c.height; y++) {
        for (let x = 0; x < c.width; x++) {
          if ((x - c.width / 2) ** 2 + (y - c.height / 2) ** 2 > 64 && alpha(x, y) === 255) floor++
        }
      }
      return floor > 12 && alpha(0, 0) < 255
    }),
    'Local survey fills projected floors inside the visibility mask',
  )
  check(
    (await page.locator('#hud-level').textContent()).includes('Interceptor'),
    'HUD distinguishes level and location',
  )
  check(
    (await page.locator('#hud-dist').textContent()).includes('m direct'),
    'Compass labels the direct distance',
  )
  await snapshot(page, 'player')
  await page.keyboard.down('w')
  await page.waitForTimeout(470)
  await page.keyboard.up('w')
  await page.keyboard.down('c')
  await page.keyboard.press('f')
  await page.waitForFunction(() => window.__game.player.low && window.__game.state.flashlightOn)
  const moved = await page.evaluate((p) => {
    const e = window.__game
    e.cycle.request()
    return e.player.pos.distanceTo(e.player.pos.clone().fromArray(p))
  }, before)
  check(moved > 0.24, 'Keyboard movement, crouch and light')
  await page.waitForFunction(() => window.__game.space.amount > 0.025)
  const saved = await page.evaluate(() => {
    const e = window.__game
    e.pause()
    return { p: e.player.pos.toArray(), time: e.cycle.time, amount: e.space.amount, track: e.track.slice() }
  })
  await page.keyboard.up('c')
  await page.reload()
  await page.waitForFunction(() => window.__game?.ready && !document.getElementById('boot'))
  await page.getByRole('button', { name: /CONTINUE/ }).click()
  await page.waitForFunction(() => window.__game.state.phase === 'PLAYING')
  check(
    await page.evaluate((s) => {
      const e = window.__game
      e.pause()
      return (
        e.player.pos.distanceTo(e.player.pos.clone().fromArray(s.p)) < 0.01 &&
        e.state.flashlightOn &&
        e.track.length >= s.track.length &&
        s.track.length >= 1 &&
        JSON.stringify(e.track[0]) === JSON.stringify(s.track[0]) &&
        e.cycle.time >= s.time &&
        e.cycle.time < s.time + 1 &&
        e.space.amount >= s.amount
      )
    }, saved),
    'Continue restores pose, light and in-flight cycle',
  )
  const lost = await page.evaluate(() => {
    const e = window.__game
    const ext = e.renderer.getContext().getExtension('WEBGL_lose_context')
    if (!ext) return false
    ext.loseContext()
    setTimeout(() => ext.restoreContext(), 450)
    return true
  })
  if (lost) {
    await page.waitForFunction(() => window.__game.lost === false)
    await page.evaluate(() => window.__game.whenAssetsSettled())
    check(
      await page.evaluate(
        () =>
          window.__game.state.phase === 'PAUSED' &&
          window.__game.view?.figure &&
          !window.__game.renderer.getContext().isContextLost() &&
          !window.__game.view.surfaces.missing.length,
      ),
      'WebGL loss keeps the paused session',
    )
  }
  await page.locator('#btn-quit').click()
  await page.waitForFunction(() => window.__game.ready)
  await page.selectOption('#family-select', 'house')
  await page.waitForFunction(() => window.__game.ready && window.__game.space?.data.family === 'house')
  await page.locator('#btn-start').click()
  await page.waitForFunction(() => window.__game.hunter?.pos)
  const floor = await page.evaluate(() => {
    const e = window.__game,
      m = e.space.data.mechanisms.find((x) => x.destinations)
    e.player.place({ p: m.arrival, yaw: 0 })
    return e.player.pos.y
  })
  await page.keyboard.press('e')
  await page.waitForFunction((y) => window.__game.player.pos.y > y + 1, floor)
  check(true, 'Wardrobe changes floor')
  await page.waitForFunction(() => !window.__game.crossing)
  await page.evaluate(() => {
    const e = window.__game
    e.player.place(e.space.data.exit)
  })
  await page.waitForFunction(() => window.__game.ready && window.__game.state.level === 2)
  check(await page.evaluate(() => window.__game.space.data.level === 2), 'Exit regenerates level two')
  await page.evaluate(() => window.__game.die('caught'))
  await page.locator('#btn-restart').click()
  await page.waitForFunction(() => window.__game.state.phase === 'PLAYING')
  check(await page.evaluate(() => window.__game.state.level === 2), 'Death and retry preserve level')
  await page.evaluate(() => {
    window.__game.pause()
    window.__game.ui.onQuit()
  })
  await page.waitForFunction(() => window.__game.ready && window.__game.state.phase === 'TITLE')
  check((await page.inputValue('#world-level')) === '2', 'Return to menu retains the active depth')
  const previousSave = await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith('.house') && k.includes('.spatial.'))
    return key && { key, value: localStorage.getItem(key) }
  })
  check(!!previousSave, 'Survival save exists')
  await page.locator('#explore-world').click()
  await page.waitForFunction(() => window.__game.exploring && window.__game.state.phase === 'PLAYING')
  await page.keyboard.down('w')
  await page.waitForTimeout(320)
  await page.keyboard.up('w')
  check(
    await page.evaluate((s) => {
      const e = window.__game
      e.pause()
      return !e.hunter && localStorage.getItem(s.key) === s.value
    }, previousSave),
    'Explore leaves the survival checkpoint intact',
  )
  const paused = await page.evaluate(() => window.__game.player.pos.toArray())
  await page.locator('#inspect-run').click()
  await page.waitForFunction(() => window.__game.inspector?.status.textContent.startsWith('From here'))
  check(
    await page.evaluate((p) => {
      const e = window.__game,
        i = e.inspector
      return (
        i.agent.value === 'here' &&
        i.here.distanceTo(i.here.clone().fromArray(p)) < 0.001 &&
        e.state.phase === 'PAUSED' &&
        i.route.children.some((c) => c.renderOrder === 5)
      )
    }, paused),
    'Inspector can route from the paused player',
  )
  await snapshot(page, 'from-here')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !window.__game.inspector)
  check(
    await page.evaluate((p) => window.__game.player.pos.toArray().every((x, i) => x === p[i]), paused),
    'Inspection leaves feet in place',
  )
  const budget = await page.evaluate(() => {
    const e = window.__game
    e.pause()
    e.release()
    return { ...e.renderer.info.memory, programs: e.renderer.info.programs.length }
  })
  report.afterRelease = budget
  check(
    budget.geometries === 0 && budget.textures === 0 && budget.programs === 0,
    'Release frees the world resources',
  )
  await page.context().close()
  const phone = await newPage(864, 405, true)
  await open(phone, 'sewer')
  await phone.locator('#btn-start').tap()
  await phone.getByRole('button', { name: 'Crouch' }).tap()
  await phone.waitForFunction(() => window.__game.player.low)
  check(true, 'Touch crouch in landscape')
  await phone.context().close()
}

try {
  await catalogue()
  if (opts.full && !opts.benchmark) await controls()
  check(!report.errors.length, 'No console or page errors')
} catch (error) {
  report.errors.push(String(error))
  console.error(error)
  process.exitCode = 1
} finally {
  await browser.close()
  await writeFile(join(out, 'spatial.json'), JSON.stringify(report, null, 2) + '\n')
  console.log(out, report.checks.length + ' checks', report.errors.length + ' errors')
}
