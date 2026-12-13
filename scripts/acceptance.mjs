// Readback and fault injection in a dedicated page, outside any timed pass.
async function strictReplay(page, records) {
  return page.evaluate(async records => {
    const g = window.__game
    g.controller.lock = () => {}
    g._running = false
    cancelAnimationFrame(g._raf)
    g.startRun('perf1', 'office')
    g._applySetting('noise', 'danger')
    const outputs = []
    const gl = g.renderer.getContext()
    for (const [i, look] of ['camcorder', 'classic', 'neutral', 'liminalPhoto', 'semiRealistic'].entries()) {
      g._applySetting('look', look)
      await g.deferred.whenLightingReady()
      g._time = 3.7
      const record = records?.[i]?.record ?? g.capture({ strict: true, frame: 37 })
      const storage = localStorage.getItem('yellowrooms.settings')
      g.controller.yaw += 0.6
      g.camera.rotation.y += 0.6
      g.applyCapture(record)
      g.deferred.render(g._time)
      g.deferred.render(g._time)
      const bytes = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
      gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
      const digest = [...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))]
        .map(n => n.toString(16).padStart(2, '0')).join('')
      g.resumeFromCapture()
      if (storage !== localStorage.getItem('yellowrooms.settings')) throw Error('Strict replay persisted a change')
      outputs.push({ look, digest, record })
    }
    g._applySetting('preset', 'low')
    await g.deferred.whenLightingReady()
    const stored = localStorage.getItem('yellowrooms.settings')
    let rejected = false
    try { g.applyCapture(outputs.at(-1).record) } catch (e) { rejected = /Incompatible/.test(e.message) }
    if (!rejected || g.captureFrozen || stored !== localStorage.getItem('yellowrooms.settings')) throw Error('Low mismatched replay')
    g._applySetting('preset', 'high')
    await g.deferred.whenLightingReady()
    const seed = g.cm.seed
    const zones = [...g.cm.chunks].filter(([,c]) => !c.cy && Math.abs(c.cx) < 2 && Math.abs(c.cz) < 2)
      .map(([key,c]) => [key, [...c.zoneBytes]])
    const maps = g.materials.carpet.uniforms
    const finish = maps.tMapArray.value.image
    return { outputs, seed, zones, finish: [finish.width, finish.depth],
      glass: g.materials.glass === g.deferred._glassMat, decal: g.materials.decal.uniforms.tDecal.value.image.width }
  }, records)
}

async function previewCheck(page, control) {
  return page.evaluate(async ({ seed, zones, finish, decal, glass }) => {
    const a = window.__editor
    a.bake({ seedText: '#' + seed, family: 'office', radius: 2, center: { cx: 0, cz: 0 }, floors: [0] })
    a.setPreview(true)
    a.setPreviewMode('semiRealistic')
    const p = a.preview
    await p.game.deferred.whenLightingReady()
    p.render()
    const tex = p.game.materials.carpet.uniforms.tMapArray.value.image
    const checks = {
      finish: tex.width === finish[0] && tex.depth === finish[1],
      glass: glass && p.game.deferred._glassMat === p.game.materials.glass,
      decal: p.game.materials.decal.uniforms.tDecal.value.image.width === decal,
      zones: zones.filter(([key, bytes]) => {
        const map = p.built.get(key)?.zoneMap?.image.data
        return map && bytes.every((b,i) => map[i] === b)
      }).length,
    }
    const key = zones[0][0]
    const d = a.map.chunks.get(key)
    const adjacent = [...p.built.values()].find(b => b.cz === d.cz && b.cx === d.cx + 1)
    const version = adjacent.zoneMap.version
    p.sync(new Set([key]))
    checks.halo = adjacent.zoneMap.version > version
    a.map.meta.seed++
    p.sync(new Set())
    checks.seedChanged = p.game.set.seed === a.map.meta.seed
    a.map.meta.palette = 'hotel'
    p.sync(new Set())
    checks.palette = p.game.set.family === 'hotel'
    a.setPreviewMode('geometry')
    checks.geometry = p.game === null
    a.setPreview(false)
    return checks
  }, control)
}

async function menuCheck(page, check) {
  await page.locator('#btn-settings').click()
  await page.locator('#title-settings [data-k=advToggle]').click()
  const controls = await page.evaluate(() => {
    const g = window.__game
    const original = g.settings.get('look')
    const results = []
    for (const look of ['classic','camcorder','neutral','semiRealistic','liminalPhoto']) {
      for (const cameraFx of [false, true]) {
        g._applySetting('cameraFx', cameraFx)
        g._applySetting('look', look)
        g.ui.refreshSettings()
        const rows = [...document.querySelectorAll('.settings')].map(panel => {
          const value = k => panel.querySelector('[data-k=' + k + ']')
          return ['mblur', 'out', 'fxaa', 'dynres', 'pathTracer'].map(k => {
            const input = value(k)
            const note = document.getElementById(input.getAttribute('aria-describedby'))
            return [input.disabled, input.checked ?? input.value, note?.textContent ?? '']
          })
        })
        if (JSON.stringify(rows[0]) !== JSON.stringify(rows[1])) throw Error('Settings disagree')
        if (rows[0].some(([disabled,,text]) => disabled && !text)) throw Error('Missing explanation')
        results.push({ look, cameraFx, disabled: rows[0].map(r => r[0]) })
      }
    }
    g._applySetting('look', original)
    return results
  })
  check(controls.length === 10, 'both settings panels agree across looks and camera effects')
  for (const [width,height] of [[320,568],[640,360],[844,390]]) {
    await page.setViewportSize({ width, height })
    const sheet = page.locator('#title-settings')
    const ok = await sheet.evaluate(e => {
      const b = e.getBoundingClientRect()
      return e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll('button,input,select,output')]
        .filter(x => x.offsetWidth).every(x => {
          const r = x.getBoundingClientRect()
          return r.left >= b.left && r.right <= b.right
        })
    })
    check(ok, 'complete settings controls at ' + width)
  }
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.evaluate(() => { document.documentElement.style.zoom = '2' })
  const accessible = await page.locator('#title-settings').evaluate(e => {
    const box = e.getBoundingClientRect()
    return e.scrollWidth <= e.clientWidth + 1 && [...e.querySelectorAll('button,input,select,output')]
      .filter(t => t.offsetWidth).every(t => {
        t.scrollIntoView({ block: 'center' })
        const r = t.getBoundingClientRect()
        return r.left >= Math.max(0, box.left) - 1 && r.right <= Math.min(innerWidth, box.right) + 1 &&
          r.top >= 0 && r.bottom <= innerHeight
      })
  })
  check(accessible, 'all visible title settings reachable at 200% CSS zoom')
  await page.evaluate(() => { document.documentElement.style.zoom = '' })
  await page.locator('#title-settings [data-k=reset]').focus()
  await page.keyboard.press('Tab')
  check(await page.evaluate(() => document.activeElement.id === 'btn-settings-close'), 'reset wraps focus to close')
  await page.keyboard.press('Escape')
  check(await page.evaluate(() => document.activeElement.id === 'btn-settings'), 'focus returns after Escape')
  return controls
}

async function touchCheck(page, check) {
  const client = await page.context().newCDPSession(page)
  await page.evaluate(async () => {
    const g = window.__game
    await g.startRun('a very long seed '.repeat(12), 'hotel')
    g._applySetting('highContrastHud', true)
    g._applySetting('pursuitCaptions', true)
    g._applySetting('volume', 0)
    g._applySetting('fpsMonitor', 'stats')
    g.ui.refreshSettings()
  })
  const send = (type, touchPoints) => client.send('Input.dispatchTouchEvent', { type, touchPoints })
  const pt = (x,y,id) => ({ x,y,id })
  const box = await page.locator('.tc-btn-light').boundingBox()
  const hit = pt(box.x + box.width / 2, box.y + box.height / 2, 1)
  await send('touchStart', [hit])
  await send('touchCancel', [])
  await send('touchStart', [hit])
  await send('touchMove', [pt(hit.x - 100,hit.y,1)])
  await send('touchEnd', [])
  check(!await page.evaluate(() => window.__game.state.flashlightOn), 'cancel and drag off leave flashlight unchanged')
  const yaw = await page.evaluate(() => window.__game.controller.yaw)
  await send('touchStart', [pt(210,230,1), pt(460,145,2)])
  await send('touchMove', [pt(210,170,1),pt(505,145,2)])
  check(await page.evaluate(yaw => {
    const c = window.__game.controller
    return c.yaw !== yaw && c.move.z !== 0
  }, yaw), 'simultaneous touch look and move')
  await send('touchCancel', [])
  const data = await page.evaluate(() => {
    const g = window.__game
    const ui = g.ui
    ui.pursuitCue(true)
    const above = ui.el.caption.textContent
    ui.pursuitCue(false)
    const below = ui.el.caption.textContent
    const distances = []
    for (const floorDelta of [-2,0,3]) {
      ui.updateHud(g.state, { floorDelta, dist: 15, relAngle: 0 })
      distances.push(ui.el.dist.textContent)
    }
    const rgb = value => value.match(/[\d.]+/g).map(Number)
    const luminance = cols => cols.slice(0,3).reduce((sum,code,i) => {
      const v = code / 255
      return sum + [0.2126,0.7152,0.0722][i] * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    }, 0)
    ui.updateHud({ ...g.state, stareCharge: 0.9, flashlightOn: true, battery: 1 }, { floorDelta: 0, dist: 15, relAngle: 0 })
    const ratios = []
    for (const contrast of [true,false]) {
      ui.root.classList.toggle('contrast', contrast)
      for (const el of [ui.el.dist, ui.el.caption, ui.el.level, ui.el.stare]) {
        const style = getComputedStyle(el)
        const bg = rgb(style.backgroundColor)
        for (const base of [0,255]) {
          const value = luminance(bg.map(c => c * (bg[3] ?? 1) + base * (1 - (bg[3] ?? 1))))
          ratios.push((luminance(rgb(style.color)) + 0.05) / (value + 0.05))
        }
      }
    }
    ui.refreshSettings()
    const rect = el => el.getBoundingClientRect()
    const overlap = (a,b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    const elements = [ui.el.dist,ui.el.mapwrap,ui.el.caption,g.touchControls.btnPause,g.touchControls.btnLight,
      g.debug.el,document.querySelector('#hud .bars'),ui.el.seed].filter(e => e?.offsetWidth)
    const collisions = []
    for (const a of elements) for (const b of elements.slice(elements.indexOf(a)+1)) {
      if (overlap(rect(a),rect(b))) collisions.push([a.id || a.className,b.id || b.className])
    }
    return { above, below, distances, minContrast: Math.min(...ratios), collisions }
  })
  console.log('HUD', JSON.stringify(data))
  check(data.above.includes('above') && data.below.includes('below') && data.minContrast >= 4.5, 'muted guidance and contrast on white and black')
  check(data.collisions.length === 0, 'touch HUD clear of controls, monitor and minimap')
  await page.locator('.tc-btn-pause').tap()
  check(await page.evaluate(() => {
    const g = window.__game
    return !g.ui.el.caption.textContent && !g.controller.move.z && g.touchControls.lookId == null
  }), 'pause clears input and captions')
  return data
}

export async function acceptance({ current, open, check }) {
  let page = current()
  const out = {}
  const one = await strictReplay(page, null)
  await open('/?seed=perf1&touch=0', 1280, 720)
  const two = await strictReplay(current(), one.outputs)
  out.redraw = two.outputs.map(({ look, digest }, i) => ({ look, digest, matched: digest === one.outputs[i].digest }))
  console.log('Cross-session', out.redraw.map(f => f.matched))
  check(out.redraw.every(f => f.matched), 'five strict look hashes match across fresh profiles')
  await open('/editor', 1366, 768)
  page = current()
  out.preview = await previewCheck(page, one)
  console.log('Preview', out.preview)
  check(Object.values(out.preview).every(Boolean) && out.preview.zones === 9, 'matched finish, glass, decals, nine seam maps and dirty halo')
  const names = await page.evaluate(() => {
    const els = [...document.querySelectorAll('.edt-rail-key,.edt-search-text')]
    return els.map(el => [el.textContent, el.closest('button').getAttribute('aria-label')])
  })
  check(names.length > 5 && names.every(([text, name]) => name.includes(text)), 'tool shortcut labels match accessible names')
  await open('/?seed=perf1&touch=0', 1280, 720)
  out.controls = await menuCheck(current(), check)
  await open('/?touch=1', 640, 360, true, 2)
  out.touch = await touchCheck(current(), check)
  return out
}
