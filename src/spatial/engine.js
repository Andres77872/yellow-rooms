import { PerspectiveCamera, Vector3, WebGLRenderer } from 'three'
import { GameState, Phase } from '../core/GameState.js'
import { Settings } from '../core/Settings.js'
import { computeEffectivePixelRatio, IS_TOUCH, MAX_DPR } from '../core/device.js'
import { UI } from '../ui/overlays.js'
import { TouchControls } from '../ui/TouchControls.js'
import { AudioBus } from '../audio/AudioBus.js'
import { hashStr } from '../world/core/hash.js'
import { Explorer } from './explorer.js'
import { objective, walkSummary, worldId, worlds, randomSeed } from './catalog.js'
import { Space } from './space.js'
import { Cycle } from './cycle.js'
import { View } from './render/view.js'
import { controlAt, guidance, setupMenu } from './hud.js'
import { forget, readSave, restore, save } from './checkpoint.js'
import { DebugOverlay } from '../core/DebugOverlay.js'
import { Hunter } from './hunter.js'
import { applyVisuals, configure, fieldTier, writeSetting } from './preferences.js'
import { SpatialSound } from './sound.js'
import { Inspector } from './inspector.js'
import { physicalData } from './qualification.js'

const point = new Vector3()
const levelChoices = 12

// The same URL reconstructs the selected expedition in the menu and in play.
function reflectWorld(id, seed, level) {
  const url = new URL(location.href)
  url.searchParams.set('world', id)
  url.searchParams.set('seed', seed)
  url.searchParams.set('level', String(level))
  history.replaceState(null, '', url)
}
function submit(worker, payload, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      worker.terminate()
      resolve(null)
    }
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel, { once: true })
    function done(data, error) {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
      if (error) reject(Error(error))
      else resolve(data)
    }
    worker.onmessage = ({ data }) => done(data.data, data.error)
    worker.onerror = (e) => done(null, e.message || 'Generator failed')
    try {
      worker.postMessage(payload)
    } catch (error) {
      done(null, error.message)
    }
  })
}

async function validate(data, signal, tier) {
  // Both states are independent. Split the longer multi-level walks on
  // workstations, retaining one short-lived query worker on modest devices.
  const split = navigator.hardwareConcurrency >= 6 && tier !== 'low'
  const jobs = split ? [[0], [1]] : [[0, 1]]
  const world = physicalData(data)
  const result = await Promise.all(
    jobs.map((phases) => {
      const worker = new Worker(new URL('./certifyWorker.js', import.meta.url), { type: 'module' })
      return submit(worker, { world, phases }, signal)
    }),
  )
  return result.every(Boolean) ? result.flat() : null
}

// The cluster index and reflected-light volume depend on this seed alone.
// Keep their typed arrays with the current Space across a WebGL restore.
// The existing request controller tears down this worker on rapid swaps.
function illuminate(data, signal, quality, renderer) {
  const worker = new Worker(new URL('./render/lighting/fieldWorker.js', import.meta.url), { type: 'module' })
  const { lights, motions, finishes, bodies, climate, family } = data
  const gl = renderer.getContext()
  return submit(
    worker,
    {
      world: { lights, motions, finishes, bodies, climate, family },
      quality,
      maxTextureSize: renderer.capabilities.maxTextureSize,
      maxVolumeSize: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
    },
    signal,
  )
}

// The page owns one session, renderer and input stack. A level owns all
// geometry, actors, shadow caches, models and textures, including in previews.
export class SpatialEngine {
  constructor(app, params) {
    this.params = params
    this.settings = new Settings()
    this.state = new GameState()
    this.renderer = new WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false,
      alpha: false,
    })
    this.renderer.info.autoReset = false
    const canvas = this.renderer.domElement
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
    app.append(canvas)
    this.camera = new PerspectiveCamera(73, 1, 0.043, 225)
    this.ui = new UI(this.settings)
    this.tier = configure(this.ui, this.settings, this.renderer)
    this.monitor = new DebugOverlay(this.renderer, { touch: IS_TOUCH })
    this.player = new Explorer(this.camera, canvas, this.state)
    this.audio = new AudioBus(this.camera)
    this.events = new AbortController()
    this.firstFrame = new Promise((resolve) => {
      this.reportFrame = resolve
    })
    this.status = setupMenu(this.ui, this.player, () => this.interact())
    this.wire()
    this.applySettings()
  }
  wire() {
    const { ui, player, state, renderer } = this
    const listen = (target, event, fn) => target.addEventListener(event, fn, { signal: this.events.signal })
    ui.onStart = (seed, id) => this.startRun(id, seed.slice(0, 128) || randomSeed(), this.previewLevel)
    ui.el.seedInput.maxLength = 128
    this.summary = document.createElement('div')
    this.summary.className = 'walk-summary'
    listen(ui.el.seedInput, 'input', () => {
      this.summary.hidden = ui.el.seedInput.value.trim() !== state.seedText
    })
    this.continueButton = document.createElement('button')
    this.continueButton.className = 'mi hidden'
    this.continueButton.dataset.nav = ''
    this.continueButton.addEventListener('click', () => {
      const s = readSave(this.ui.el.familySelect.value)
      if (s) this.startRun(s.family, s.seed, s.level, true, s)
    })
    ui.el.btnStart.after(this.continueButton)
    const tools = document.createElement('div')
    tools.className = 'spatial-tools'
    tools.innerHTML = `<label>LEVEL <select id="world-level" aria-label="Starting level"></select></label>
      <button type="button" id="random-world">NEW SEED</button>
      <button type="button" id="explore-world" title="Walk without a hunter or changing your save">EXPLORE</button>
      <button type="button" id="inspect-world">INSPECT · I</button>`
    tools.querySelector('#explore-world').onclick = () => {
      this.exploring = true
      ui.onStart(ui.el.seedInput.value.trim(), ui.el.familySelect.value)
    }
    this.levelInput = tools.querySelector('#world-level')
    for (let level = 1; level <= levelChoices; level++)
      this.levelInput.add(new Option(String(level).padStart(2, '0'), level))
    this.levelInput.onchange = () => {
      this.preview(
        ui.el.familySelect.value,
        ui.el.seedInput.value.trim() || randomSeed(),
        Number(this.levelInput.value),
      )
      this.levelInput.focus({ preventScroll: true })
    }
    ui.el.familyNote.after(tools)
    ui.el.title.querySelector('#btn-editor').firstChild.textContent = 'CLASSIC EDITOR'
    this.inspectButton = tools.querySelector('#inspect-world')
    this.inspectButton.onclick = () => this.inspect()
    tools.querySelector('#random-world').onclick = () =>
      this.preview(ui.el.familySelect.value, randomSeed(), this.previewLevel)
    const study = this.inspectButton.cloneNode(true)
    study.id = 'inspect-run'
    study.className = 'ghost'
    study.onclick = () => this.inspect()
    ui.el.pauseRun.after(study)
    ui.onRestart = () => this.startRun(state.mapFamily, state.seedText, state.level, true)
    ui.onResume = () => this.resume()
    ui.onCancelLoad = ui.onQuit = () => this.preview(state.mapFamily, state.seedText, state.level)
    ui.onFamilyChange = (id) =>
      this.preview(id, ui.el.seedInput.value.trim() || randomSeed(), this.previewLevel)
    ui.onSetting = (key, value) => {
      writeSetting(this.settings, this.tier, key, value)
      this.applySettings()
    }
    ui.onResetSettings = () => {
      this.settings.reset()
      this.tier = configure(this.ui, this.settings, this.renderer)
      this.applySettings()
      ui.refreshSettings()
    }
    player.acceptInput = () => state.phase === Phase.PLAYING
    player.onStep = (speed) => {
      if (!player.grounded) return
      this.sound?.step(speed, player.pos)
      this.view?.footprints.disturb(this.space, player.pos, this.cycle.time)
    }
    player.onLand = (v) => this.audio.land(v, this.space?.data.surface)
    player.onToggleFlashlight = (on) => this.audio.flashlightClick(on)
    player.onLockChange = (locked) => {
      ui.setRelockVisible(false)
      if (!locked && !IS_TOUCH && state.phase === Phase.PLAYING) this.pause()
    }
    player.onLockError = () => {
      if (state.phase === Phase.PLAYING) ui.setRelockVisible(true)
    }
    if (IS_TOUCH)
      this.touch = new TouchControls(ui.el.hud, {
        onMove: (x, z, s) => player.setMove(x, z, s),
        onLook: (x, y) => player.lookDelta(x, y),
        onFlashlight: () => player.toggleFlashlight(),
        onPause: () => this.pause(),
      })
    listen(document, 'keydown', (e) => {
      if (e.repeat || e.defaultPrevented) return
      if (this.inspector) {
        if (e.code === 'KeyI') this.inspector.close()
        return
      }
      if (
        e.code === 'KeyI' &&
        !e.target.matches?.('input,select,textarea') &&
        ui.el.titleSettings.classList.contains('hidden')
      ) {
        this.inspect()
        return
      }
      if (e.code === 'Backquote' && state.phase === Phase.PLAYING) {
        ui.onSetting('fpsMonitor', { off: 'fps', fps: 'stats', stats: 'off' }[this.monitor.mode])
      }
      if (state.phase === Phase.PAUSED && e.code === 'Escape') this.resume()
      else if (state.phase === Phase.PLAYING) {
        if (e.code === 'Escape') this.pause()
        if (e.code === 'KeyE') this.interact()
        if (e.code === 'KeyM') ui.onSetting('minimap', !this.settings.get('minimap'))
      }
    })
    listen(document, 'pointerdown', (e) => {
      if (!IS_TOUCH && e.button === 0 && !player.isLocked && state.phase === Phase.PLAYING) player.lock()
    })
    listen(window, 'resize', () => this.resize())
    listen(window, 'pagehide', () => {
      if (state.phase === Phase.PLAYING) save(this)
    })
    listen(window, 'blur', () => this.pause())
    listen(document, 'visibilitychange', () => {
      if (document.hidden) this.pause()
    })
    listen(renderer.domElement, 'webglcontextlost', (e) => {
      e.preventDefault()
      this.inspector?.close()
      this.pause()
      this.lost = true
    })
    listen(renderer.domElement, 'webglcontextrestored', () => {
      this.lost = false
      this.replaceView()
      const view = this.view
      if (view)
        view.ready.then(() => {
          if (view === this.view) {
            view.animate(this.hunter, 0, this.player.pos)
            this.dirty = true
          }
        })
    })
  }
  inspect() {
    const { state, ui } = this
    if (
      this.inspector ||
      !this.ready ||
      !this.space ||
      this.lost ||
      ![Phase.TITLE, Phase.PAUSED, Phase.PLAYING].includes(state.phase)
    )
      return
    if (state.phase === Phase.TITLE && ui.el.seedInput.value.trim() !== state.seedText) {
      this.preview(state.mapFamily, ui.el.seedInput.value.trim() || randomSeed(), this.previewLevel).then(
        (active) => {
          if (active && state.phase === Phase.TITLE) this.inspect()
        },
      )
      return
    }
    this.pause()
    ui.root.style.visibility = 'hidden'
    this.inspector = new Inspector(this, () => {
      this.inspector = null
      ui.root.style.visibility = ''
      this.last = 0
      this.dirty = true
    })
  }
  resize() {
    const scale = this.settings.get('renderScale')
    const ratio = computeEffectivePixelRatio(innerWidth, innerHeight, devicePixelRatio, MAX_DPR, scale)
    this.renderer.setSize(
      Math.max(1, Math.round(innerWidth * ratio)),
      Math.max(1, Math.round(innerHeight * ratio)),
      false,
    )
    this.camera.aspect = innerWidth / Math.max(1, innerHeight)
    this.camera.updateProjectionMatrix()
    this.view?.resize()
    this.dirty = true
    if (this.inspector) this.inspector.dirty = true
  }
  applySettings() {
    const {
      settings: { data: s },
      player,
      view,
    } = this
    player.sensitivity = s.sensitivity
    player.invertX = s.invertX
    player.invertY = s.invertY
    player.setBobEnabled(s.bob)
    player.setCameraFxEnabled(s.cameraFx)
    this.audio.setVolume(s.volume)
    this.audio.setMusicVolume(s.music)
    this.monitor.setMode(s.fpsMonitor)
    this.resize()
    applyVisuals(view, s)
    if (this.ready) this.updateField()
  }
  // Keep the previous baked data active until every new texture is ready.
  // A second settings change, or leaving the level, cancels the old worker.
  updateField() {
    const space = this.space
    if (!space) return
    const tier = fieldTier(this.settings.data, this.tier)
    if (this.relighting?.tier === tier) return
    this.relighting?.request.abort()
    this.relighting = null
    if (space.fieldTier === tier) return
    const request = new AbortController()
    this.relighting = { tier, request }
    this.fieldUpdate = illuminate(space.data, request.signal, tier, this.renderer)
      .then((field) => {
        if (!field || space !== this.space || request.signal.aborted) return
        space.lighting = Promise.resolve(field)
        space.fieldTier = tier
        this.view?.lamps.bind(field)
        this.view?.finish.temporal.reset()
        this.view?.finish.bounce.reset()
        this.dirty = true
      })
      .catch((error) => {
        if (!request.signal.aborted) console.warn('Using the previous lighting field', error)
      })
      .finally(() => {
        if (this.relighting?.request === request) this.relighting = null
      })
  }
  start() {
    const requested = Number(this.params.get('level'))
    const depth = Number.isInteger(requested) && requested > 0 && requested <= 1e6 ? requested : 1
    this.preview(
      worldId(this.params.get('world')),
      this.params.get('seed')?.trim().slice(0, 128) || randomSeed(),
      depth,
    )
    this.renderer.setAnimationLoop((now) => this.frame(now))
  }
  whenFirstFrame() {
    return this.firstFrame
  }
  async whenAssetsSettled() {
    await this.preparing
    await this.view?.ready
    await this.fieldUpdate
  }
  release() {
    this.ready = false
    this.inspector?.close()
    this.crossing = null
    this.loading?.abort()
    this.relighting?.request.abort()
    this.relighting = this.fieldUpdate = null
    this.hunter?.dispose()
    this.hunter = null
    this.sound?.dispose()
    this.sound = null
    this.view?.dispose()
    this.view = null
    this.space?.dispose()
    this.space = null
    this.cycle = null
    this.renderer.renderLists.dispose()
  }
  replaceView() {
    if (!this.space) return
    this.view?.dispose()
    const quality = fieldTier(this.settings.data, this.tier)
    this.view = new View(this.renderer, this.camera, this.space, quality)
    this.applySettings()
  }
  load(id, seed, level) {
    this.preparing = this.prepare(id, seed, level)
    return this.preparing
  }
  async prepare(id, seed, level) {
    this.release()
    this.inspectButton.disabled = true
    this.ui.el.familyNote.setAttribute('aria-busy', 'true')
    if (this.state.phase === Phase.TITLE)
      this.ui.el.familyNote.textContent = 'Building ' + worlds[id][0] + '…'
    const request = (this.loading = new AbortController())
    Object.assign(this.state, { mapFamily: id, seedText: seed, seed: hashStr(seed), level })
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const builder = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
        const data = await submit(builder, { family: id, seed, level, attempt }, request.signal)
        if (!data || request.signal.aborted) return false
        const paths = validate(data, request.signal, this.tier)
        const quality = fieldTier(this.settings.data, this.tier)
        const lighting = illuminate(data, request.signal, quality, this.renderer)
        this.space = new Space(data)
        this.space.lighting = lighting
        this.space.fieldTier = quality
        this.cycle = new Cycle(this.space)
        if (this.state.phase === Phase.TITLE)
          this.ui.el.familyNote.textContent = 'Checking paths and headroom…'
        this.player.place(data.spawn)
        this.replaceView()
        const [routes] = await Promise.all([paths, this.view.ready])
        if (request.signal.aborted) return false
        if (routes) {
          data.routes = routes
          break
        }
        this.view.dispose()
        this.space.dispose()
        this.space = this.view = this.cycle = null
      }
      if (!this.space) throw Error('No two-way route through the requested world')
      this.ready = true
      this.updateField()
      this.inspectButton.disabled = false
      this.ui.el.familyNote.setAttribute('aria-busy', 'false')
      if (this.state.phase === Phase.TITLE) {
        reflectWorld(id, seed, level)
        this.ui.el.familyNote.textContent = this.view.surfaces.missing.length
          ? 'Some local assets are missing. Reload to try again.'
          : objective(this.space.data)
        if (!this.view.surfaces.missing.length) {
          this.summary.textContent = walkSummary(this.space.data)
          this.summary.hidden = this.ui.el.seedInput.value.trim() !== seed
          this.ui.el.familyNote.append(this.summary)
        }
      }
      this.last = 0
      return true
    } catch (e) {
      if (!request.signal.aborted) {
        console.error('Could not load world', e)
        this.reportFrame()
        this.release()
        this.state.phase = Phase.TITLE
        this.player.unlock()
        this.audio.silence()
        this.ui.showTitle()
        this.ui.el.familyNote.setAttribute('aria-busy', 'false')
        this.ui.el.familyNote.textContent = 'Failed to load. Pick another map or try again.'
      }
      return false
    }
  }
  preview(id, seed, level = 1) {
    this.exploring = false
    this.previewLevel = level
    if (this.levelInput.length > levelChoices) this.levelInput.remove(levelChoices)
    if (level > levelChoices) this.levelInput.add(new Option(String(level), level))
    this.levelInput.value = String(level)
    this.state.phase = Phase.TITLE
    this.state.resetLevel()
    this.player.unlock()
    this.audio.silence()
    this.ui.showTitle()
    this.ui.setSeedInput(seed)
    this.ui.setFamilyInput(id)
    this.ui.el.familyNote.textContent = worlds[id][1]
    const saved = readSave(id)
    this.continueButton.classList.toggle('hidden', !saved)
    this.continueButton.toggleAttribute('data-nav', !!saved)
    if (saved)
      this.continueButton.textContent =
        'CONTINUE  ·  LEVEL ' + saved.level + '  /  ' + saved.seed.slice(0, 12)
    this.ready = false
    return this.load(id, seed, level)
  }
  async startRun(id, seed, level, restart = false, saved = null) {
    const { ui, state, player } = this
    const reuse =
      !restart &&
      this.ready &&
      state.phase === Phase.TITLE &&
      state.mapFamily === id &&
      state.seedText === seed &&
      state.level === level
    state.phase = Phase.TRANSITION
    state.resetLevel()
    if (!IS_TOUCH && !player.isLocked) player.lock()
    this.audio.start()
    if (!reuse) {
      const building =
        !restart &&
        this.loading &&
        !this.loading.signal.aborted &&
        !this.ready &&
        state.mapFamily === id &&
        state.seedText === seed &&
        state.level === level
      ui.showLoading(level, 'Tracing the passage…')
      this.ready = false
      if (!(await (building ? this.preparing : this.load(id, seed, level)))) return
    }
    const restored = saved && restore(this, saved)
    this.track = restored && saved.track ? saved.track : []
    if (!restored) player.place(this.space.data.spawn)
    this.view.resetHistory()
    for (const element of [ui.el.san, ui.el.expo])
      element.closest('.bar').classList.toggle('hidden', !!this.exploring)
    if (this.view.figure && !this.exploring)
      this.hunter = new Hunter(this.space, player, this.view.enemyKind, restored ? saved.hunter : null)
    this.sound = new SpatialSound(this.audio, this.space)
    reflectWorld(id, seed, level)
    this.nextSave = this.cycle.time + 4
    this.nextHud = 0
    this.audio.resetLevel(state.seed, id)
    ui.setSeedInput(seed)
    this.resume(false)
  }
  pause() {
    if (this.state.phase !== Phase.PLAYING) return
    save(this)
    this.state.phase = Phase.PAUSED
    this.dirty = true
    this.audio.silence()
    this.player.resetInput()
    this.player.unlock()
    this.touch?.reset()
    this.ui.showPause(this.state)
  }
  resume(lock = true) {
    if (!this.space || this.lost) return
    this.state.phase = Phase.PLAYING
    this.audio.start()
    this.last = 0
    this.ui.showHud()
    if (!IS_TOUCH && !this.player.isLocked) {
      if (lock) this.player.lock()
      else this.ui.setRelockVisible(true)
    }
    guidance(this)
  }
  interact() {
    if (this.state.phase !== Phase.PLAYING || this.crossing || this.cycle.moving) return
    const control = controlAt(this.space, this.player)
    if (!control) return
    if (control.destinations) {
      const to = control.destinations[this.cycle.target]
      if (this.space.valid(to.p)) this.crossing = { to, elapsed: 0 }
    } else this.cycle.request()
    this.audio.flickerDrop()
  }
  die(reason) {
    this.state.phase = Phase.DEAD
    this.dirty = true
    if (!this.exploring) forget(this.state.mapFamily)
    this.player.unlock()
    this.player.resetInput()
    this.audio.deathStinger(reason)
    this.ui.showDeath(reason, this.state)
  }
  step(dt) {
    const { space, player, cycle, state } = this
    const warning = cycle.warning
    cycle.tick(dt, this.hunter?.pos && !this.hunter.delayed ? [player, this.hunter] : [player])
    if (!warning && cycle.warning) this.audio.flickerDrop()
    player.speedMul = 1 - Math.min(0.55, space.depth(player.pos) * 0.83)
    if (this.crossing) {
      const c = this.crossing
      c.elapsed += dt
      if (c.elapsed >= 0.28 && !c.arrived) {
        player.place(c.to)
        this.view.resetHistory()
        c.arrived = true
      }
      this.view.finish.uniforms.fade.value = Math.min(1, Math.abs(c.elapsed - 0.28) / 0.22)
      if (c.elapsed >= 0.56) this.crossing = null
    } else player.step(dt, space)
    if (player.pos.y < space.data.drop) {
      this.die('void')
      return
    }
    if (this.hunter?.tick(dt, this)) {
      this.die('caught')
      return
    }
    if (state.sanity <= 0) {
      this.die('lost')
      return
    }
    if (point.fromArray(space.data.exit.p).distanceTo(player.pos) < 0.86) {
      this.audio.exitStinger()
      this.startRun(state.mapFamily, state.seedText, state.level + 1)
    }
  }
  frame(now) {
    if (this.inspector) {
      this.inspector.draw()
      return
    }
    if (!this.view || !this.ready || this.lost) return
    const { state, settings, player } = this
    const active = state.phase === Phase.PLAYING
    const limit = active ? settings.get('frameLimit') : 24
    if (!active && state.phase !== Phase.TITLE && !this.dirty) return
    const interval = typeof limit === 'number' ? 1000 / limit : 0
    if (!this.last || this.limit !== limit || this.dirty) {
      this.limit = limit
      this.due = now
      this.skip = false
    }
    if (limit === 'half') {
      this.skip = !this.skip
      if (!this.skip) {
        this.monitor.update(now, false)
        return
      }
    }
    if (interval && now < this.due - 0.65) {
      this.monitor.update(now, false)
      return
    }
    if (interval) this.due += interval * Math.max(1, Math.floor((now - this.due) / interval) + 1)
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0
    this.last = now
    if (active) {
      for (let left = dt; left > 0; left -= 1 / 90) {
        this.step(Math.min(left, 1 / 90))
        if (state.phase !== Phase.PLAYING) return
      }
      player.applyFrame(dt)
      this.view.animate(this.hunter, dt, player.pos)
      this.audio.setTension(this.hunter?.tension ?? 0)
      this.sound?.update(player, this.cycle)
      this.audio.update(dt)
      if (this.cycle.time >= this.nextSave) {
        save(this)
        this.nextSave = this.cycle.time + 4
      }
      if (!this.nextHud || this.nextHud < now) {
        guidance(this)
        this.nextHud = now + 90
      }
    }
    const t = state.phase === Phase.TITLE ? now * 0.001 : this.cycle.time
    if (settings.get('noise') === 'danger')
      this.view.finish.uniforms.grain.value = 0.061 * (this.hunter?.tension ?? 0)
    this.view.draw(t, state.flashlightOn ? 39 : 0, 1 - state.sanity, settings.get('reduceFlicker'))
    this.dirty = false
    this.monitor.update(now, true)
    this.reportFrame()
  }
  dispose() {
    this.events.abort()
    this.renderer.setAnimationLoop(null)
    this.release()
    this.player.dispose()
    this.audio.dispose()
    this.monitor.dispose()
    this.touch?.dispose()
    this.ui.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
