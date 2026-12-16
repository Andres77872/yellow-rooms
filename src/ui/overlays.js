import { Phase } from '../core/GameState.js'
import { IS_TOUCH } from '../core/device.js'
import { UI_CSS } from './theme.js'
import { SETTINGS_HTML, SettingsBlock } from './settingsPanel.js'
import { CONTROL_CHIPS, HUD_HTML, exitDistText, starePrompt } from './hud.js'
import { TITLE_HTML, familyNote, stepMenuIndex } from './titleMenu.js'
import { displayNameOf } from '../world/families/registry.js'

// The transition / loading card fades off the new level's first frames
// (theme.js panel-out) before it is hidden.
const LEAVE_MS = 600

// Menu + HUD shell. Presentation lives in four sibling modules — theme.js
// (design tokens + all CSS), hud.js (HUD markup + the control legend),
// settingsPanel.js (the simple + advanced settings block), titleMenu.js (the
// main-menu title screen markup + its pure helpers) — while this class
// owns the panel lifecycle: title / pause / death / transition / rotate, plus
// per-frame HUD updates. Public API (el shape, show*, updateHud,
// refreshSettings) is pinned by src/ui/__tests__ and the engine tests.

export class UI {
  constructor(settings) {
    this.settings = settings
    this.onStart = null
    this.onResume = null
    this.onRestart = null
    this.onQuit = null
    this.onSetting = null
    this.onResetSettings = null
    this.onHudHide = null // engine: phase exits clear its _awaitingRelock flag
    this._hudCache = {} // last-written HUD values; skips redundant DOM writes
    this._phase = null // the phase whose panel is showing (_showOnly)
    this._leaveT = null // pending hide of the fading transition card

    const style = document.createElement('style')
    style.textContent = UI_CSS
    document.head.appendChild(style)
    this.style = style

    const root = document.createElement('div')
    root.id = 'ui'
    root.classList.toggle('touch', IS_TOUCH)
    root.innerHTML = `
      ${HUD_HTML}

      ${TITLE_HTML}

      <div class="panel hidden" id="p-pause">
        <div class="card">
          <div class="jp-accent" aria-hidden="true">「小休止」</div>
          <h1 class="h-sm">PAUSED</h1>
          <button id="btn-resume" class="primary">RESUME</button>
          <details class="pause-settings">
            <summary>SETTINGS</summary>
            <div class="settings">${SETTINGS_HTML}</div>
          </details>
          <div class="row">
            <button class="ghost" id="btn-restart-p">RESTART</button>
            <button class="ghost" id="btn-quit">QUIT TO TITLE</button>
          </div>
          <div class="chip dead-run hidden" id="pause-run"></div>
          <div class="chips">${CONTROL_CHIPS}</div>
        </div>
      </div>

      <div class="panel hidden" id="p-dead">
        <div class="card">
          <div class="jp-accent" id="dead-jp" aria-hidden="true">「捕獲」</div>
          <h1 id="dead-title">TAKEN</h1>
          <div class="keys" id="dead-sub"></div>
          <div class="chip dead-run" id="dead-run"></div>
          <button id="btn-restart" class="primary">TRY AGAIN</button>
        </div>
      </div>

      <div class="panel hidden" id="p-trans" role="status" aria-live="polite">
        <div class="card">
          <div class="jp-accent" aria-hidden="true">「現実剥離」</div>
          <div class="kicker glitch">NO-CLIP DETECTED</div>
          <h1 id="trans-level">LEVEL 1</h1>
          <div class="tube" aria-hidden="true"><span class="run"><i></i></span></div>
          <div class="keys" id="trans-sub" aria-live="off">descending deeper…</div>
          <button class="ghost hidden" id="btn-cancel-load">BACK TO TITLE</button>
        </div>
      </div>

      <div class="panel hidden" id="p-rotate">
        <div class="glyph" aria-hidden="true">📱</div>
        <h1 class="h-sm">ROTATE YOUR DEVICE</h1>
        <div class="keys">the yellow rooms need landscape.</div>
      </div>
    `
    document.body.appendChild(root)
    this.root = root
    this._cache()
    this._wire()
    this.refreshSettings()
  }

  graphicsRecovery(message) {
    if (!message) {
      this.recovery?.remove()
      this.recovery = null
      this._focusPrimary(this._phase)
      return
    }
    if (!this.recovery) {
      this.recovery = document.createElement('dialog')
      this.recovery.id = 'graphics-recovery'
      this.recovery.innerHTML = '<p role="alert"></p><button>Reload game</button>'
      this.recovery.addEventListener('cancel', (e) => e.preventDefault())
      this.recovery.querySelector('button').onclick = () => location.reload()
      document.body.append(this.recovery)
      this.recovery.showModal()
    }
    this.recovery.querySelector('p').textContent = message
  }

  dispose() {
    this.recovery?.remove()
    clearTimeout(this._captionTimer)
    clearTimeout(this._leaveT)
    this.root.remove()
    this.style.remove()
    this.onStart = this.onResume = this.onRestart = this.onQuit = this.onCancelLoad = null
    this.onSetting = this.onResetSettings = this.onHudHide = null
  }

  _cache() {
    const $ = (id) => this.root.querySelector(id)
    this.el = {
      hud: $('#hud'),
      level: $('#hud-level'),
      seed: $('#hud-seed'),
      fam: $('#hud-fam'),
      stam: $('#hud-stam'),
      batt: $('#hud-batt'),
      san: $('#hud-san'),
      expo: $('#hud-expo'),
      expoBar: this.root.querySelector('#hud-expo').closest('.bar'),
      fl: $('#hud-fl'),
      compass: this.root.querySelector('#hud-compass .ring'),
      stare: $('#hud-stare'),
      caption: $('#hud-caption'),
      compassArrow: this.root.querySelector('#hud-compass .arrow'),
      dist: $('#hud-dist'),
      title: $('#p-title'),
      pause: $('#p-pause'),
      dead: $('#p-dead'),
      deadTitle: $('#dead-title'),
      deadJp: $('#dead-jp'),
      deadSub: $('#dead-sub'),
      deadRun: $('#dead-run'),
      trans: $('#p-trans'),
      transLevel: $('#trans-level'),
      transSub: $('#trans-sub'),
      cancelLoad: $('#btn-cancel-load'),
      rotate: $('#p-rotate'),
      seedInput: $('#seed-input'),
      familySelect: $('#family-select'),
      pauseRun: $('#pause-run'),
      titleSettings: $('#title-settings'),
      titleMenu: $('#title-menu'),
      familyNote: $('#family-note'),
      btnSettingsClose: $('#btn-settings-close'),
      relock: $('#hud-relock'),
      btnStart: $('#btn-start'),
      btnSettings: $('#btn-settings'),
      btnResume: $('#btn-resume'),
      btnRetry: $('#btn-restart'),
      minimap: $('#minimap'),
      mapwrap: $('#hud-mapwrap'),
    }
    // One wired block per .settings card (title + pause share SETTINGS_HTML).
    // Every edit round-trips through the Settings store, then BOTH cards are
    // re-synced from the (clamped) truth so they can never show stale values.
    this.settingsBlocks = [...this.root.querySelectorAll('.settings')].map(
      (rootEl) =>
        new SettingsBlock(rootEl, {
          onSetting: (k, v) => {
            this.onSetting?.(k, v)
            this.refreshSettings()
          },
          onReset: () => this.onResetSettings?.(),
        })
    )
  }

  _wire() {
    const start = () =>
      this.onStart?.(this.el.seedInput.value.trim(), this.el.familySelect.value)
    this.el.btnStart.addEventListener('click', start)
    this.el.seedInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') start()
    })
    this.el.btnSettings.addEventListener('click', () => {
      this._setTitleSettingsOpen(this.el.titleSettings.classList.contains('hidden'))
    })
    this.el.btnSettingsClose.addEventListener('click', () =>
      this._setTitleSettingsOpen(false, { restoreFocus: true })
    )
    // Esc closes the settings sheet. The engine's Esc handler only acts while
    // PAUSED, so the title is free to claim it.
    this.el.title.addEventListener('keydown', (e) => {
      const sheet = this.el.titleSettings
      if (sheet.classList.contains('hidden')) return
      if (e.key === 'Tab') {
        const nodes = [...sheet.querySelectorAll('button,input,select')].filter(
          (el) => !el.disabled && el.getClientRects().length
        )
        if (e.target === (e.shiftKey ? nodes[0] : nodes.at(-1))) {
          e.preventDefault()
          const next = e.shiftKey ? nodes.at(-1) : nodes[0]
          next.focus()
        }
        return
      }
      if (e.key !== 'Escape') return
      e.preventDefault()
      this._setTitleSettingsOpen(false, { restoreFocus: true })
    })
    // Arrow keys walk the menu buttons like a console menu. Text/select fields
    // keep their native arrow behaviour (caret / option cycling) — Tab reaches them.
    this.el.titleMenu.addEventListener('keydown', (e) => {
      const items = [...this.el.titleMenu.querySelectorAll('[data-nav]')]
      const i = items.indexOf(e.target)
      const next = stepMenuIndex(i, items.length, e.key)
      if (i < 0 || next === i) return
      e.preventDefault()
      items[next].focus()
    })
    this.el.familySelect.addEventListener('change', () => {
      this._syncFamilyNote()
      // Engine prefetches the picked family's prop packs before ENTER (§9.1).
      this.onFamilyChange?.(this.el.familySelect.value)
    })
    this.el.cancelLoad.addEventListener('click', () => this.onCancelLoad?.())
    this.el.btnResume.addEventListener('click', () => this.onResume?.())
    this.el.btnRetry.addEventListener('click', () => this.onRestart?.())
    this.root.querySelector('#btn-restart-p').addEventListener('click', () => this.onRestart?.())
    this.root.querySelector('#btn-quit').addEventListener('click', () => this.onQuit?.())
    // The map editor lives at its own entry (/editor, see vite.config.ts).
    this.root.querySelector('#btn-editor').addEventListener('click', () => {
      location.href = '/editor'
    })
  }

  // Pull every control back from the store. Also the way anything that changes a
  // setting outside the panels (the M key, RESET DEFAULTS) re-syncs the widgets.
  refreshSettings() {
    for (const b of this.settingsBlocks) {
      b.refresh(this.settings, { autoPreset: this.autoPreset, pathTracer: this.pathTracerSupport })
    }
    // Photosensitivity: the title wordmark's failing-tube flicker (theme.js)
    // stops with the in-world strobe.
    if (!this.settings.get('pursuitCaptions') && this.el?.caption) {
      clearTimeout(this._captionTimer)
      this.el.caption.textContent = ''
    }
    this.root.classList.toggle('contrast', this.settings.get('highContrastHud'))
    this.root.classList.toggle('reduce-flicker', this.settings.get('reduceFlicker') !== false)
  }

  // The concrete preset 'auto' resolved to on this device (shown as AUTO (X)).
  setAutoPreset(name) {
    this.autoPreset = name
    this.refreshSettings()
  }

  // Whether the experimental WebGPU path tracer can run here ({ ok, reason }).
  setPathTracerSupport(report) {
    this.pathTracerSupport = report
    this.refreshSettings()
  }

  setSeedInput(v) {
    this.el.seedInput.value = v
  }

  setFamilyInput(v) {
    this.el.familySelect.value = v
    // Unknown value: a <select> silently blanks — land on the office default.
    if (this.el.familySelect.value !== v) this.el.familySelect.value = 'office'
    this._syncFamilyNote()
  }

  _syncFamilyNote() {
    if (this.el.familyNote) this.el.familyNote.textContent = familyNote(this.el.familySelect.value)
  }

  // DEV forced family (§8.4): a MAP option the shipped list does not carry,
  // added under `group` so setFamilyInput keeps it. A plain legacy list first
  // moves its options into a BUILDINGS group, the layout
  // titleMenu.familyOptionsHtml gives a mixed list. No-op if already listed.
  addFamilyOption(value, label, group = null) {
    const select = this.el.familySelect
    if (!select || [...select.options].some((o) => o.value === value)) return
    const doc = select.ownerDocument ?? globalThis.document
    const option = doc.createElement('option')
    option.value = value
    option.textContent = label
    if (!group) {
      select.appendChild(option)
      return
    }
    const groups = () => [...select.querySelectorAll('optgroup')]
    if (!groups().length) {
      const keep = select.value
      const buildings = doc.createElement('optgroup')
      buildings.label = 'BUILDINGS'
      buildings.append(...select.querySelectorAll('option'))
      select.appendChild(buildings)
      // Moving options can reset a <select>'s pick: restate it.
      select.value = keep
    }
    let target = groups().find((g) => g.label === group)
    if (!target) {
      target = doc.createElement('optgroup')
      target.label = group
      select.appendChild(target)
    }
    target.appendChild(option)
  }

  // Undo addFamilyOption: drop `value` only if it sits under `group` (a
  // shipped option of the same value is never touched), drop the group once
  // empty, and unwrap a BUILDINGS group left alone so the list is plain again.
  // A removed selection lands on office, like an unknown setFamilyInput.
  removeFamilyOption(value, group) {
    const select = this.el.familySelect
    const option = select && [...select.options].find((o) => o.value === value)
    const parent = option?.parentNode
    if (!option || parent?.tagName !== 'OPTGROUP' || parent.label !== group) return
    const keep = select.value === value ? 'office' : select.value
    option.remove()
    if (!parent.querySelector('option')) parent.remove()
    const groups = [...select.querySelectorAll('optgroup')]
    if (groups.length === 1 && groups[0].label === 'BUILDINGS') {
      select.append(...groups[0].querySelectorAll('option'))
      groups[0].remove()
    }
    // Moving options can reset a <select>'s pick: restate it.
    this.setFamilyInput(keep)
  }

  // Title settings side sheet. Opening moves focus into the sheet; closing
  // from inside it hands focus back to SETTINGS so keyboard users don't land
  // on <body>. The `sheet-open` class dims the menu column behind it.
  _setTitleSettingsOpen(open, { restoreFocus = false } = {}) {
    this.el.titleSettings.classList.toggle('hidden', !open)
    this.el.title.classList.toggle('sheet-open', open)
    for (const el of this.el.title.children ?? []) {
      if (el !== this.el.titleSettings) el.inert = open
    }
    this.el.btnSettings.setAttribute('aria-expanded', String(open))
    if (open) this.el.btnSettingsClose.focus({ preventScroll: true })
    else if (restoreFocus) this.el.btnSettings.focus({ preventScroll: true })
  }

  // Pointer-lock recovery hint (desktop only): shown when the browser refused
  // a re-lock after an Esc-resume — the player must click to re-capture the
  // mouse. Driven by the Engine, not by phase.
  setRelockVisible(v) {
    this.el.relock.classList.toggle('hidden', !v)
  }

  // `LEVEL n · SEED s[ · FAMILY]` — the shareable run identity, used by the
  // death card and the pause card. Office is implicit and adds no suffix.
  _runSummary(state) {
    if (!state) return ''
    const fam = state.mapFamily && state.mapFamily !== 'office'
      ? ` · ${displayNameOf(state.mapFamily)}`
      : ''
    return `LEVEL ${state.level}${state.seedText ? ` · SEED ${state.seedText}` : ''}${fam}`
  }

  _showOnly(phase) {
    // Into play from the transition / loading card: the card fades over the
    // new level's first frames (still uploading and linking) instead of
    // cutting to them. Any other change hides it at once.
    const leaving = phase === Phase.PLAYING && this._phase === Phase.TRANSITION
    this._phase = phase
    if (phase !== Phase.TRANSITION) this.el.cancelLoad?.classList.add('hidden')
    if (phase !== Phase.PLAYING && this.el.caption) {
      clearTimeout(this._captionTimer)
      this.el.caption.textContent = this.el.stare.textContent = ''
    }
    this.el.title.classList.toggle('hidden', phase !== Phase.TITLE)
    this.el.pause.classList.toggle('hidden', phase !== Phase.PAUSED)
    this.el.dead.classList.toggle('hidden', phase !== Phase.DEAD)
    this.el.trans.classList.toggle('hidden', phase !== Phase.TRANSITION && !leaving)
    this._setTransLeaving(leaving)
    this.el.hud.classList.toggle('hidden', phase !== Phase.PLAYING)
    // The relock hint only makes sense over live gameplay (pointer unlocked,
    // phase PLAYING, hint visible). Any other phase exit drops it, and the
    // engine's _awaitingRelock flag must follow or a later error no-ops.
    if (phase !== Phase.PLAYING) {
      this.setRelockVisible(false)
      this.onHudHide?.()
    }
    this._focusPrimary(phase)
  }

  // Move focus to the panel's primary action so Enter works without a mouse
  // (and drop it when the HUD takes over, else Space would re-click a button).
  _focusPrimary(phase) {
    const primary =
      phase === Phase.TITLE
        ? this.el.btnStart
        : phase === Phase.PAUSED
          ? this.el.btnResume
          : phase === Phase.DEAD
            ? this.el.btnRetry
            : null
    if (primary) primary.focus({ preventScroll: true })
    else if (document.activeElement?.closest?.('#ui')) document.activeElement.blur()
  }

  _setTransLeaving(on) {
    clearTimeout(this._leaveT)
    this._leaveT = null
    this.el.trans.classList.toggle('leaving', on)
    if (!on) return
    this._leaveT = setTimeout(() => {
      this._leaveT = null
      this.el.trans.classList.remove('leaving')
      this.el.trans.classList.add('hidden')
    }, LEAVE_MS)
  }

  // Held while the boot screen (index.html, ui/bootLoader.js) covers the
  // page: the whole UI stays out of layout, so the title's arrival animations
  // start when the screen lifts instead of finishing unseen behind it.
  setBooting(on) {
    this.root.classList.toggle('booting', on)
    if (!on && this._phase) this._focusPrimary(this._phase)
  }

  // Portrait blocker sits above the phase panels and is driven by orientation,
  // not phase, so it's toggled independently of _showOnly.
  setRotateVisible(v) {
    this.el.rotate.classList.toggle('hidden', !v)
  }

  // Every arrival (boot or QUIT TO TITLE) lands on the bare menu with the
  // settings sheet closed and ENTER focused.
  showTitle() {
    this._setTitleSettingsOpen(false)
    this._syncFamilyNote()
    this._showOnly(Phase.TITLE)
  }
  pursuitCue(above) {
    if (!this.settings.get('pursuitCaptions') || this._phase !== Phase.PLAYING) return
    const text = above ? 'Footsteps above' : 'Footsteps below'
    if (this.el.caption.textContent !== text) this.el.caption.textContent = text
    clearTimeout(this._captionTimer)
    this._captionTimer = setTimeout(() => { this.el.caption.textContent = '' }, 1200)
  }

  showHud() {
    this._showOnly(Phase.PLAYING)
  }
  showPause(state) {
    const summary = this._runSummary(state)
    this.el.pauseRun.textContent = summary
    this.el.pauseRun.classList.toggle('hidden', !summary)
    const details = this.el.pause?.querySelector?.('details')
    if (details) {
      details.open = false
      details.parentElement.scrollTop = 0
    }
    this._showOnly(Phase.PAUSED)
  }
  showDeath(reason, state) {
    const lost = reason === 'lost'
    const voided = reason === 'void'
    this.el.deadTitle.textContent = voided ? 'FALLEN' : lost ? 'CONSUMED' : 'TAKEN'
    this.el.deadJp.textContent = voided ? '「虚無」' : lost ? '「崩壊」' : '「捕獲」'
    this.el.deadSub.textContent = voided
      ? 'the void swallowed you whole.'
      : lost
        ? 'your mind dissolved into the hum.'
        : 'it found you in the yellow.'
    // Run summary: how deep + which seed/family (shareable / reproducible).
    this.el.deadRun.textContent = this._runSummary(state)
    this._showOnly(Phase.DEAD)
  }
  showTransition(level, sub = 'descending deeper…') {
    this.el.cancelLoad?.classList.add('hidden')
    this.el.trans.classList.remove('cut')
    this._showTransitionCard(level, sub)
  }
  // The same card as a loading screen for a level about to be built on the
  // main thread: it cuts in (the no-clip) rather than fading, because the
  // build starts as soon as it has been presented.
  showLoading(level, sub) {
    this.el.cancelLoad?.classList.remove('hidden')
    this.el.trans.classList.add('cut')
    this._showTransitionCard(level, sub)
  }
  _showTransitionCard(level, sub) {
    this.el.transLevel.textContent = `LEVEL ${level}`
    if (this.el.transSub) this.el.transSub.textContent = sub
    this._showOnly(Phase.TRANSITION)
  }

  updateHud(state, exit) {
    const c = this._hudCache
    // Dedupe DOM writes: text/aria/width/style only change when the VALUE
    // changes. (classList.toggle with an unchanged force is already a no-op.)
    const setText = (key, el, text) => {
      if (c[key] === text) return
      c[key] = text
      el.textContent = text
    }
    // 0.1% granularity — sub-pixel on the ~190px tracks, so still smooth.
    const setBar = (key, el, frac) => {
      const pct = Math.round(Math.max(0, frac) * 1000) / 10
      if (c[key] === pct) return
      c[key] = pct
      el.style.width = `${pct}%`
      el.setAttribute('aria-valuenow', Math.round(pct))
    }
    const setStyle = (key, el, prop, value) => {
      if (c[key] === value) return
      c[key] = value
      el.style[prop] = value
    }

    setText('level', this.el.level, exit?.levelLabel ?? `LEVEL ${state.level}`)
    const seedText = state.seedText ? `SEED ${state.seedText}` : ''
    if (c.seed !== seedText) {
      c.seed = seedText
      this.el.seed.textContent = seedText
      this.el.seed.classList.toggle('hidden', !seedText)
    }
    // Family chip only for non-office runs — the default world stays clean.
    const famText = state.mapFamily && state.mapFamily !== 'office'
      ? `FAMILY ${displayNameOf(state.mapFamily)}`
      : ''
    if (c.fam !== famText) {
      c.fam = famText
      this.el.fam.textContent = famText
      this.el.fam.classList.toggle('hidden', !famText)
    }

    setBar('stam', this.el.stam, state.stamina)
    this.el.stam.classList.toggle('low', state.stamina < 0.2)
    setBar('batt', this.el.batt, state.battery)
    this.el.batt.classList.toggle('low', state.battery < 0.2)
    setBar('san', this.el.san, state.sanity)
    this.el.san.classList.toggle('low', state.sanity < 0.25)

    // Exposure only matters while staring; reveal the bar as it charges, redden
    // toward the freeze-failure limit.
    const expo = Math.max(0, Math.min(1, state.stareCharge || 0))
    if (this.el.stare) {
      const prompt = starePrompt(expo, state.flashlightOn, state.battery)
      if (this.el.stare.textContent !== prompt) this.el.stare.textContent = prompt
    }
    const expoOp = expo > 0.01 ? '1' : '0.18'
    if (c.expoOp !== expoOp) {
      c.expoOp = expoOp
      this.el.expoBar.style.opacity = expoOp
    }
    setBar('expo', this.el.expo, expo)
    this.el.expo.classList.toggle('hot', expo > 0.75)

    this.el.fl.classList.toggle('on', state.flashlightOn)
    if (exit) {
      // When the exit is on another floor, say so — "2m" at an unreachable
      // spot a slab away reads as a bug. Keep the distance opaque and dim
      // only the arrow, since the route still requires finding stairs.
      const df = exit.floorDelta ?? 0
      setStyle('compassOp', this.el.compass, 'opacity', df === 0 ? '0.85' : '0.45')
      // relAngle is CCW-positive in world space (left of the view is +), but
      // CSS rotate() is clockwise-positive — negate or left/right come out
      // mirrored. Millirad precision keeps a still player from rewriting it.
      setStyle(
        'compassRot',
        this.el.compassArrow,
        'transform',
        `rotate(${(-exit.relAngle).toFixed(3)}rad)`
      )
      setText('dist', this.el.dist, exit.distanceLabel ?? exitDistText(exit.dist, df, state.mapFamily))
    } else {
      setStyle('compassOp', this.el.compass, 'opacity', '0.25')
      setText('dist', this.el.dist, '—')
    }
  }
}
