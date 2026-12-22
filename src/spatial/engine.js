import { PerspectiveCamera, Vector3, WebGLRenderer } from 'three'
import { dangerGrain, waterSpeed } from '../core/survival.js'
import { isEditableFocused } from '../core/input.js'
import { prelink, submit, uploadSurfaces } from '../render/prelink.js'
import { GameState, Phase } from '../core/GameState.js'
import { Settings } from '../core/Settings.js'
import { IS_TOUCH, enterImmersive } from '../core/device.js'
import { UI } from '../ui/overlays.js'
import { TouchControls } from '../ui/TouchControls.js'
import { AudioBus } from '../audio/AudioBus.js'
import { hashStr } from '../core/hash.js'
import { Explorer } from './explorer.js'
import { objective, walkSummary, requestedWorld, solidWorlds, worlds, randomSeed } from './catalog.js'
import { Space } from './space.js'
import { Cycle } from './cycle.js'
import { View } from './render/view.js'
import { worldPrograms } from './render/surface.js'
import { controlAt, guidance, setupMenu } from './hud.js'
import { forget, readSave, restore, save } from './checkpoint.js'
import { DebugOverlay } from '../core/DebugOverlay.js'
import { Encounter } from './hunter.js'
import { applyVisuals, fieldTier, writeSetting } from './preferences.js'
import { SpatialSound, stepSurface } from './sound.js'
import { Inspector } from './inspector.js'
import { buildWorld, illuminate, MAX_ATTEMPTS, validate, warmTracer } from './jobs.js'
import { PerformanceLog, EntryTimings, diagnostics, captureFrame, replayFrame } from './diagnostics.js'
import { FrameBudget } from './frameBudget.js'
import { SectorStream } from './stream.js'
import { dimensions, footprint, MIN_LEVELS, MAX_LEVELS, SIZES } from './dimensions.js'

const point = new Vector3()
const levelChoices = 12

// The same URL reconstructs the selected expedition in the menu and in play.
function reflectWorld(id, seed, level, layout) {
  const url = new URL(location.href)
  url.searchParams.delete('family')
  url.searchParams.delete('forceFamily')
  url.searchParams.set('world', id)
  url.searchParams.set('seed', seed)
  url.searchParams.set('level', String(level))
  if (id === 'lattice' && !layout) url.searchParams.set('plan', 'original')
  else if (url.searchParams.get('plan') === 'original') url.searchParams.delete('plan')
  if (layout) {
    url.searchParams.set('size', layout.size)
    url.searchParams.set('levels', String(layout.levels))
  } else {
    url.searchParams.delete('size')
    url.searchParams.delete('levels')
  }
  history.replaceState(null, '', url)
}
// The page owns one session, renderer and input stack. A level owns all
// geometry, actors, shadow caches, models and textures, including in previews.
export class SpatialEngine {
  constructor(app, params) {
    this.params = params
    // Ahead of the programs of the game, which keep the driver busy for longer.
    this.warming = warmTracer()
    // Shared Lattice camera comparisons depend on the original entrance
    // and route. An explicit size change returns to the normal menu flow.
    this.layout = requestedWorld(params) === 'lattice' && params.get('plan') === 'original'
      ? null
      : dimensions({ size: params.get('size'), levels: params.get('levels') })
    this.autoLevels = !this.layout?.levels
    this.settings = new Settings()
    this.state = new GameState()
    this.renderer = new WebGLRenderer({
      powerPreference: 'high-performance',
      antialias: false,
      alpha: false,
    })
    this.renderer.info.autoReset = false
    // Ask the driver now for what a level will want to know. Three remembers
    // the answer. Later the driver is busy with programs, and the question
    // would stop the page for up to a second.
    this.renderer.capabilities.getMaxAnisotropy()
    // The same goes for the first 2D canvas, which paints the signs.
    document.createElement('canvas').getContext('2d').save()
    const canvas = this.renderer.domElement
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none'
    app.append(canvas)
    this.camera = new PerspectiveCamera(73, 1, 0.043, 225)
    this.programs = worldPrograms()
    this.ui = new UI(this.settings)
    this.budget = new FrameBudget(this.renderer)
    this.metrics = new PerformanceLog()
    this.ui.hdr = this.renderer.extensions.has('EXT_color_buffer_float')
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
      const changed = ui.el.seedInput.value.trim() !== state.seedText
      this.summary.hidden = changed
      if (this.layout) this.area.textContent = footprint(this.layout, changed ? null : this.space?.data.area)
    })
    this.continueButton = document.createElement('button')
    this.continueButton.className = 'mi hidden'
    this.continueButton.dataset.nav = ''
    this.continueButton.addEventListener('click', () => {
      const id = this.ui.el.familySelect.value
      const s = readSave(id) ?? readSave(id, true)
      if (s) this.startRun(s.family, s.seed, s.level, true, s)
    })
    ui.el.btnStart.after(this.continueButton)
    const tools = document.createElement('div')
    tools.className = 'spatial-tools'
    tools.innerHTML = `<div class="plan-fields">
      <label>FLOOR SIZE<select id="world-size" aria-label="Floor size"></select></label>
      <label>FLOORS<select id="world-levels" aria-label="Number of floors"></select></label>
      <label>RUN<select id="world-level" aria-label="Starting expedition"></select></label>
      </div>
      <div class="plan-area" aria-live="polite"></div>
      <button type="button" id="random-world">NEW SEED</button>
      <button type="button" id="explore-world" title="Explore without creatures or changes to your save">EXPLORE</button>
      <button type="button" id="inspect-world">INSPECT · I</button>`
    tools.querySelector('#explore-world').onclick = () => {
      this.exploring = true
      ui.onStart(ui.el.seedInput.value.trim(), ui.el.familySelect.value)
    }
    this.sizeInput = tools.querySelector('#world-size')
    this.floorsInput = tools.querySelector('#world-levels')
    this.area = tools.querySelector('.plan-area')
    for (const [key, spec] of Object.entries(SIZES))
      this.sizeInput.add(new Option(spec.title, key))
    for (let n = MIN_LEVELS; n <= MAX_LEVELS; n++)
      this.floorsInput.add(new Option(n, n))
    this.levelInput = tools.querySelector('#world-level')
    for (let level = 1; level <= levelChoices; level++)
      this.levelInput.add(new Option(String(level).padStart(2, '0'), level))
    for (const picker of [this.sizeInput, this.floorsInput, this.levelInput]) {
      picker.onchange = () => {
        if (picker === this.floorsInput) this.autoLevels = false
        if (picker !== this.levelInput) {
          this.layout = dimensions({ size: this.sizeInput.value, levels: this.floorsInput.value })
        }
        this.preview(
          ui.el.familySelect.value,
          ui.el.seedInput.value.trim() || randomSeed(),
          Number(this.levelInput.value),
        )
        picker.focus({ preventScroll: true })
      }
    }
    ui.el.familyNote.before(tools)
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
    ui.onFamilyChange = (id) => {
      if (this.autoLevels) this.layout = dimensions({ size: this.layout?.size })
      this.preview(id, ui.el.seedInput.value.trim() || randomSeed(), this.previewLevel)
    }
    ui.onSetting = (key, value) => {
      writeSetting(this.settings, this.tier, key, value)
      this.applySettings()
      ui.refreshSettings()
    }
    ui.onResetSettings = () => {
      this.settings.reset()
      this.budget.reset(true)
      this.applySettings()
      ui.refreshSettings()
    }
    player.acceptInput = () => state.phase === Phase.PLAYING
    player.onStep = (speed) => {
      if (!player.grounded) return
      this.sound?.step(speed, player.pos)
      this.view?.footprints.disturb(this.space, player.pos, this.cycle.time)
    }
    player.onLand = (v) => {
      player.camFx.notifyLand(v)
      this.audio.land(v, stepSurface(this.space, player.pos))
    }
    player.onToggleFlashlight = (on) => this.audio.flashlightClick(on)
    player.onLockChange = (locked) => {
      ui.setRelockVisible(false)
      if (!locked && !IS_TOUCH && state.phase === Phase.PLAYING) this.pause()
    }
    player.onLockError = () => {
      if (state.phase === Phase.PLAYING) ui.setRelockVisible(true)
    }
    if (IS_TOUCH) {
      this.portrait = matchMedia('(orientation: portrait)')
      listen(this.portrait, 'change', () => this.checkOrientation())
      this.checkOrientation()
      this.touch = new TouchControls(ui.el.hud, {
        onMove: (x, z, s) => player.setMove(x, z, s),
        onLook: (x, y) => player.lookDelta(x, y),
        onFlashlight: () => player.toggleFlashlight(),
        onPause: () => this.pause(),
      })
    }
    listen(document, 'keyup', (e) => {
      if (e.code !== 'Escape' || !this.resumeOnRelease) return
      this.resumeOnRelease = false
      if (state.phase === Phase.PAUSED && !this.inspector && !isEditableFocused() &&
          !e.defaultPrevented && performance.now() - this.pausedAt >= 400) this.resume()
    })
    listen(document, 'keydown', (e) => {
      if (e.repeat || e.defaultPrevented || this.lost || this.ui.saveDialog?.open) return
      if (e.code === 'Escape') this.resumeOnRelease = false
      if (e.code === 'F2' && !this.inspector && !isEditableFocused() &&
          ui.el.titleSettings.classList.contains('hidden')) {
        e.preventDefault()
        this.inspect()
        this.inspector?.dialog.querySelector('[data-stats]').click()
        return
      }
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
      if (state.phase === Phase.PAUSED && e.code === 'Escape') this.resumeOnRelease = !isEditableFocused()
      else if (state.phase === Phase.PLAYING) {
        if (e.code === 'Escape') this.pause()
        if (e.code === 'KeyE') this.interact()
        if (e.code === 'KeyM') ui.onSetting('minimap', !this.settings.get('minimap'))
      }
    })
    listen(document, 'pointerdown', (e) => {
      if (!IS_TOUCH && e.button === 0 && !player.isLocked && state.phase === Phase.PLAYING) player.lock()
    })
    listen(window, 'resize', () => this.applySettings())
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
      this.lossId = (this.lossId ?? 0) + 1
      this.displayWait ??= new Promise((resolve) => { this.wakeDisplay = resolve })
      this.player.resetInput()
      this.touch?.reset()
      this.audio.silence()
      this.ui.graphicsRecovery('Graphics interrupted. Waiting for the display to recover…')
      if (this.crossing?.passage) this.crossing = null
      this.stream?.cancelPending()
    })
    listen(renderer.domElement, 'webglcontextrestored', () => this.recoverDisplay())
  }
  checkOrientation() {
    if (!this.portrait) return
    this.ui.setRotateVisible(this.portrait.matches)
    if (this.portrait.matches) this.pause()
  }
  async recoverDisplay() {
    const loss = this.lossId
    const valid = () => !this.events.signal.aborted && loss === this.lossId &&
      !this.renderer.getContext().isContextLost()
    if (!this.lost || !valid()) return
    try {
      this.budget.timer.restore()
      this.submitWorld(this.state.mapFamily)
      this.replaceView()
      const view = this.view
      if (view) {
        await view.ready
        if (!valid()) return
        if (view === this.view) {
          view.animate(this.encounter, 0, this.player.pos)
          view.draw(this.cycle.time, this.state.flashlightOn ? 39 : 0,
            1 - this.state.sanity, this.settings.get('reduceFlicker'))
        }
      }
      if (!valid()) return
      this.lost = false
      this.last = 0
      this.dirty = true
      this.ui.graphicsRecovery(null)
      this.wakeDisplay?.()
      this.displayWait = this.wakeDisplay = null
    } catch (error) {
      if (valid()) {
        console.error('Display restoration failed', error)
        this.ui.graphicsRecovery('The display could not restart. Reload to return to the title.')
      }
    }
  }
  capture() {
    return captureFrame(this)
  }
  replay(frame, read) {
    return replayFrame(this, frame, read)
  }
  diagnostics() {
    return diagnostics(this)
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
    const ratio = this.budget.configure(this.settings, innerWidth, innerHeight, devicePixelRatio)
    if (this.tier !== this.budget.tier) {
      this.tier = this.budget.tier
      this.ui.setAutoPreset(this.tier)
    }
    const canvas = this.renderer.domElement
    const changed = canvas.width !== Math.round(innerWidth * ratio) || canvas.height !== Math.round(innerHeight * ratio)
    if (changed) this.renderer.setSize(
      Math.max(1, Math.round(innerWidth * ratio)),
      Math.max(1, Math.round(innerHeight * ratio)),
      false,
    )
    this.camera.aspect = innerWidth / Math.max(1, innerHeight)
    this.camera.updateProjectionMatrix()
    if (changed) this.view?.resize()
    if (changed) this.view?.resetHistory()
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
      requestedWorld(this.params),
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
    this.stream?.dispose()
    this.stream = null
    this.relighting?.request.abort()
    this.relighting = this.fieldUpdate = null
    this.encounter?.dispose()
    this.encounter = null
    this.sound?.dispose()
    this.sound = null
    this.view?.dispose()
    this.view = null
    this.space?.dispose()
    this.space = null
    this.cycle = null
    this.renderer.renderLists.dispose()
  }
  // The OpenGL driver takes about a second for each large program. Let it start
  // while the world is still being generated. Building one later would freeze
  // the title or the first encounter. Three drops a program with its last
  // material, so these are kept from one level to the next.
  submitWorld(id) {
    const { main, cutout, creature } = this.programs
    submit(this.renderer, this.camera, null, solidWorlds.has(id) ? [main, creature] : [main, cutout, creature])
  }
  submitView() {
    submit(this.renderer, this.camera, this.view.finish.buffer, this.view.programs())
  }
  replaceView() {
    if (!this.space) return
    this.view?.dispose()
    const quality = fieldTier(this.settings.data, this.tier)
    this.view = new View(this.renderer, this.camera, this.space, quality)
    this.applySettings()
  }
  load(id, seed, level, region) {
    this.preparing = this.prepare(id, seed, level, region)
    return this.preparing
  }
  async prepare(id, seed, level, region) {
    this.release()
    const entry = this.entry = new EntryTimings()
    this.metrics.reset()
    this.inspectButton.disabled = true
    this.ui.el.familyNote.setAttribute('aria-busy', 'true')
    if (this.state.phase === Phase.TITLE)
      this.ui.el.familyNote.textContent = 'Building ' + worlds[id][0] + '…'
    const request = (this.loading = new AbortController())
    Object.assign(this.state, { mapFamily: id, seedText: seed, seed: hashStr(seed), level })
    this.warming.then(() => this.submitWorld(id))
    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const layout = this.layout
        const payload = { family: id, seed, level, attempt, layout: layout && { ...layout, region } }
        const data = await entry.time('generate', buildWorld(payload, request.signal))
        if (!data || request.signal.aborted) return false
        // Resolve the native count once. A repaired layout must also be
        // reproducible from the explicit floor count in the URL or save.
        if (layout && !layout.levels) this.layout = data.dimensions
        const paths = entry.time('certify', validate(data, request.signal, this.tier))
        // In XL, place transfer marks on verified paths before uploading
        // the scene. Other sizes can still prepare graphics in parallel.
        if (data.region) {
          const verified = await paths
          if (request.signal.aborted) return false
          if (!verified) continue
        }
        while (this.lost && !request.signal.aborted) await this.displayWait
        if (request.signal.aborted) return false
        const quality = fieldTier(this.settings.data, this.tier)
        const lighting = entry.time('lighting', illuminate(data, request.signal, quality, this.renderer))
        const mount = performance.now()
        this.space = new Space(data)
        this.space.lighting = lighting
        this.space.fieldTier = quality
        this.cycle = new Cycle(this.space)
        if (this.state.phase === Phase.TITLE)
          this.ui.el.familyNote.textContent = 'Checking paths and headroom…'
        // The title retains the designed entrance shot. The actual run
        // always begins on the middle floor or at the saved position.
        this.player.place(this.state.phase === Phase.TITLE && data.entrance ? data.entrance : data.spawn)
        this.replaceView()
        this.submitView()
        entry.mark('mount', mount)
        const [routes] = await Promise.all([paths, entry.time('assets', this.view.ready)])
        while (this.lost && !request.signal.aborted) await this.displayWait
        if (request.signal.aborted) return false
        if (routes) {
          if (data.dimensions) {
            this.layout = data.dimensions
            this.floorsInput.value = String(this.layout.levels)
            const sameSeed = this.ui.el.seedInput.value.trim() === seed
            this.area.textContent = footprint(this.layout, sameSeed ? data.area : null)
          } else if (id === 'lattice') {
            this.floorsInput.value = String(data.storeys.length)
          }
          data.routes = routes
          if (data.region) this.stream = new SectorStream(this)
          break
        }
        this.view.dispose()
        this.space.dispose()
        this.space = this.view = this.cycle = null
      }
      if (!this.space) throw Error('No two-way route through the requested world')
      const view = this.view
      const active = () => !request.signal.aborted && !this.lost && this.view === view
      // The models that have arrived since cast shadows of their own.
      this.submitView()
      await Promise.all([
        entry.time('prelink', prelink(this.renderer, active)),
        entry.time('upload', uploadSurfaces(this.renderer, view, active)),
      ])
      while (this.lost && !request.signal.aborted) await this.displayWait
      if (request.signal.aborted) return false
      entry.mark('ready')
      this.ready = true
      this.updateField()
      this.inspectButton.disabled = false
      this.ui.el.familyNote.setAttribute('aria-busy', 'false')
      if (this.state.phase === Phase.TITLE) {
        reflectWorld(id, seed, level, this.layout)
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
    if (id !== 'lattice') this.layout ??= dimensions()
    this.previewLevel = level
    this.sizeInput.value = this.layout?.size ?? 'medium'
    this.floorsInput.value = this.layout?.levels ? String(this.layout.levels) : ''
    this.area.textContent = this.layout ? footprint(this.layout) : 'Original entrance'
    this.area.classList.toggle('infinite', this.layout?.size === 'extra-large')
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
    const saved = readSave(id) ?? readSave(id, true)
    this.continueButton.classList.toggle('hidden', !saved)
    this.continueButton.toggleAttribute('data-nav', !!saved)
    if (saved)
      this.continueButton.textContent =
        'CONTINUE  ·  RUN ' + saved.level + '  /  ' + saved.seed.slice(0, 12)
    this.ready = false
    return this.load(id, seed, level)
  }
  async startRun(id, seed, level, restart = false, saved = null) {
    const requestedAt = performance.now()
    const { ui, state, player } = this
    if (this.lost || this.events.signal.aborted) return
    if (IS_TOUCH) enterImmersive()
    this.interrupted = false
    this.saveBlocked = !!saved
    this.recoveringSave = false
    // A pre-dimensions checkpoint must be validated against its original
    // world. Keep its entrance when replaying the original Lattice map.
    if (saved) {
      this.layout = saved.dimensions ?? null
      this.autoLevels = !saved.dimensions
    } else if (id !== 'lattice') this.layout ??= dimensions()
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
      if (!(await (building ? this.preparing : this.load(id, seed, level, saved?.region)))) return
    }
    const restored = saved && restore(this, saved)
    if (saved && !restored) {
      const previous = readSave(id, true)
      this.preview(id, seed, level)
      const retry = (s) => this.startRun(id, s.seed, s.level, true, s)
      this.ui.saveRecovery({
        retry: () => retry(saved),
        previous: previous && JSON.stringify(previous) !== JSON.stringify(saved)
          ? () => retry(previous) : null,
        restart: () => this.startRun(id, seed, level, true),
      })
      return
    }
    this.saveBlocked = false
    this.recoveringSave = !!saved && JSON.stringify(readSave(id)) !== JSON.stringify(saved)
    this.track = restored && saved.track ? saved.track : []
    if (!restored) player.place(this.space.data.spawn)
    this.view.resetHistory()
    for (const element of [ui.el.san, ui.el.expo])
      element.closest('.bar').classList.toggle('hidden', !!this.exploring)
    this.encounter?.dispose()
    this.encounter = this.exploring ? null :
      new Encounter(this.space, player, restored ? saved : null)
    this.sound = new SpatialSound(this.audio, this.space)
    reflectWorld(id, seed, level, this.layout)
    this.nextSave = this.cycle.time + 4
    this.nextHud = 0
    this.audio.resetLevel(state.seed, id)
    ui.setSeedInput(seed)
    // Draw the actual spawn or restored pose before simulation or input.
    this.entry.requestedAt = requestedAt
    const draw = performance.now()
    this.view.animate(this.encounter, 0, player.pos)
    this.view.draw(this.cycle.time, state.flashlightOn ? 39 : 0,
      1 - state.sanity, this.settings.get('reduceFlicker'))
    this.entry.mark('spawnDraw', draw)
    this.entry.mark('spawnReady', requestedAt)
    if (this.interrupted || this.lost || document.hidden || this.portrait?.matches) {
      this.showPaused()
    } else this.resume(false)
  }
  pause() {
    if (this.state.phase === Phase.TRANSITION) this.interrupted = true
    if (this.state.phase !== Phase.PLAYING) return
    save(this)
    this.showPaused()
  }
  showPaused() {
    this.pausedAt = performance.now()
    this.resumeOnRelease = false
    this.state.phase = Phase.PAUSED
    this.dirty = true
    this.audio.silence()
    this.player.resetInput()
    this.player.unlock()
    this.touch?.reset()
    this.ui.showPause(this.state)
  }
  resume(lock = true) {
    if (!this.space || this.lost || this.portrait?.matches || this.inspector) return
    if (lock && IS_TOUCH) enterImmersive()
    this.budget.reset()
    this.metrics.last = null
    this.state.phase = Phase.PLAYING
    this.audio.start()
    if (this.entry.requestedAt != null) {
      this.entry.mark('firstControl', this.entry.requestedAt)
      this.entry.requestedAt = null
    }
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
    if (control.passage) this.stream.use(control.passage)
    else if (control.destinations) {
      const to = control.destinations[this.cycle.target]
      if (this.space.valid(to.p)) this.crossing = { to, elapsed: 0 }
    } else this.cycle.request()
    this.audio.flickerDrop()
  }
  die(reason) {
    this.state.phase = Phase.DEAD
    this.touch?.reset()
    this.audio.setTension(0)
    this.dirty = true
    if (!this.exploring && !this.saveBlocked) forget(this.state.mapFamily)
    this.player.unlock()
    this.player.resetInput()
    this.audio.deathStinger(reason)
    this.ui.showDeath(reason, this.state)
  }
  step(dt) {
    const { space, player, cycle, state } = this
    const warning = cycle.warning
    if (!this.crossing?.passage) cycle.tick(dt, this.encounter?.occupants(player) ?? [player])
    if (!warning && cycle.warning) this.audio.flickerDrop()
    player.speedMul = waterSpeed(space.depth(player.pos))
    if (this.crossing) {
      const c = this.crossing
      c.elapsed += dt
      if (c.elapsed >= 0.28 && !c.arrived) {
        if (c.passage) {
          this.stream.arrive(c.passage, c.departure)
          this.view.finish.uniforms.fade.value = 0
          c.arrived = true
          return
        }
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
    if (this.encounter?.tick(dt, this)) {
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
    if (!this.view || !this.ready || this.lost) {
      // Chrome starts to build a program only when the page next calls WebGL.
      // Without this call, the second one waits until the level has loaded.
      this.renderer.getContext().flush()
      return
    }
    const { state, settings, player } = this
    const active = state.phase === Phase.PLAYING
    if (active) this.budget.callback(now)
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
    const frameStart = performance.now()
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0
    this.last = now
    if (active) {
      for (let left = dt; left > 0; left -= 1 / 90) {
        this.step(Math.min(left, 1 / 90))
        if (state.phase !== Phase.PLAYING) return
      }
      this.stream?.update()
      player.applyFrame(dt)
      this.view.animate(this.encounter, dt, player.pos)
      this.audio.setTension(this.encounter?.tension ?? 0)
      this.sound?.update(player, this.cycle, this.view.lamps, this.encounter?.actors)
      this.audio.update(dt, this.sound?.context)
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
    this.view.finish.uniforms.grain.value = dangerGrain(
      this.encounter?.tension ?? 0, settings.get('noise'), settings.get('sensor'),
    )
    const timed = active && !this.budget.externalTimer
    const { timer } = this.budget
    if (timed) timer.begin()
    try {
      this.view.draw(t, state.flashlightOn ? 39 : 0, 1 - state.sanity, settings.get('reduceFlicker'))
    } finally {
      if (timed) timer.end()
    }
    this.dirty = false
    if (timed) {
      const { width, height } = this.renderer.domElement
      const busy = !!(this.crossing || this.relighting || this.stream?.pending)
      if (this.budget.sample(now, width * height, this.encounter?.tension ?? 0, busy)) {
        if (this.budget.auto && this.tier !== this.budget.choose()) this.applySettings()
        else this.resize()
      }
    }
    if (active) this.metrics.record(now, performance.now() - frameStart, timed ? this.budget.gpuMs : null)
    if (this.entry.phases.firstDraw == null) this.entry.mark('firstDraw')
    this.monitor.update(now, true, {
      lights: this.view.lamps.activeCount,
      scale: Math.round(100 * (this.budget.dynamic ? this.budget.drs.scale : this.settings.get('renderScale'))),
    })
    this.reportFrame()
  }
  dispose() {
    this.events.abort()
    this.wakeDisplay?.()
    this.renderer.setAnimationLoop(null)
    this.release()
    this.player.dispose()
    this.audio.dispose()
    this.budget.timer.dispose()
    this.monitor.dispose()
    this.touch?.dispose()
    this.ui.dispose()
    this.renderer.dispose()
    this.renderer.domElement.remove()
  }
}
