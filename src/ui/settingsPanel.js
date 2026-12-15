import {
  FPS_MONITOR_MODES,
  FRAME_LIMITS,
  NOISE_MODES,
  PATH_TRACER_MODES,
  PATH_TRACE_QUALITY,
  SENS_DEFAULT,
  SENS_MAX,
  SENS_MIN,
  dynamicResEnabled,
} from '../core/Settings.js'
import { allowsInk, blurBlock, usesSignal } from '../render/lookAccess.js'
import { LOOK_ORDER, LOOK_PROFILES, SHADING_PBR } from '../render/lookProfile.js'
import {
  PRESET_CHOICES,
  REFLECTION_QUALITY,
  SHAFT_RESOLUTIONS,
  TIER_ORDER,
  WORLD_DETAIL_ORDER,
} from '../core/graphics.js'

// The settings block lives on BOTH the title and pause cards, so it hooks into
// each card via data-k attributes (ids must stay unique); the UI collects one
// SettingsBlock per card and refresh() keeps them in lockstep.

// The sensitivity slider works in multiples of the default (×0.25 … ×3.00);
// only the Settings store ever sees raw radians-per-pixel.
const SENS_MULT_MIN = +(SENS_MIN / SENS_DEFAULT).toFixed(2)
const SENS_MULT_MAX = +(SENS_MAX / SENS_DEFAULT).toFixed(2)

// Graphics preset + per-feature tier pickers (labels shown uppercase). The
// 'auto' option's label names the preset the device resolved to (AUTO
// (MEDIUM)); refresh() rewrites it.
const presetOpts = PRESET_CHOICES
  .map((p) => `<option value="${p}">${p.toUpperCase()}</option>`)
  .join('')
const tierOpts = TIER_ORDER.map((t) => `<option value="${t}">${t.toUpperCase()}</option>`).join('')
// World shadows never switch fully off: 'off' keeps baked wall visibility and
// one enemy capsule (removing them would leak light through walls), so the
// menu calls it MINIMAL.
const shadowTierOpts = TIER_ORDER
  .map((t) => `<option value="${t}">${t === 'off' ? 'MINIMAL' : t.toUpperCase()}</option>`)
  .join('')
const worldDetailOpts = WORLD_DETAIL_ORDER
  .map((t) => `<option value="${t}">${t.toUpperCase()}</option>`)
  .join('')
const lookOpts = LOOK_ORDER
  .map((id) => `<option value="${id}">${LOOK_PROFILES[id].label.toUpperCase()}</option>`)
  .join('')
const noiseOpts = NOISE_MODES.map((n) => `<option value="${n}">${n.toUpperCase()}</option>`).join('')
// Numbers are stored as numbers; the select reports strings (see WIRE).
const frameLimitLabel = (v) => (v === 'off' ? 'OFF' : v === 'half' ? '½ REFRESH' : `${v} FPS`)
const frameLimitOpts = FRAME_LIMITS.map((v) => `<option value="${v}">${frameLimitLabel(v)}</option>`).join('')
const FRAME_LIMIT_HINT =
  '60 FPS saves power on fast displays. ½ REFRESH draws on every second refresh. ' +
  'For even pacing, choose a rate that divides the display refresh rate.'
const FPS_MONITOR_LABELS = { off: 'OFF', fps: 'FPS', stats: 'FPS + STATS' }
const fpsMonitorOpts = FPS_MONITOR_MODES
  .map((m) => `<option value="${m}">${FPS_MONITOR_LABELS[m]}</option>`)
  .join('')
const FPS_MONITOR_HINT =
  'Shows the frame rate in the top-left corner. FPS: frames per second and average frame time. ' +
  'FPS + STATS: adds the slowest frame, draw calls, triangles and GPU resources. ' +
  'The backtick key (`) cycles it.'
const EXPERIMENTAL_MAPS_HINT =
  'Adds the liminal maps (Stairwell, Night Lot, Poolrooms and the rest) to the MAP list, ' +
  'under EXPERIMENTAL. They are still in development: layouts, lighting and props can change ' +
  'between versions, so a seed may not rebuild the same world after an update.'
const PATH_TRACER_LABELS = { off: 'OFF', viewer: 'VIEWER (P)', realtime: 'REALTIME' }
const traceQualityOpts = PATH_TRACE_QUALITY.map((q) => `<option value="${q}">${q.toUpperCase()}</option>`).join('')
const pathTracerOpts = PATH_TRACER_MODES
  .map((m) => `<option value="${m}">${PATH_TRACER_LABELS[m]}</option>`)
  .join('')

// Simple view: the knobs a player actually reaches for, plus the
// photosensitivity toggle, which must never hide behind a click, and the
// EXPERIMENTAL MAPS opt-in, which unlocks entries of the MAP picker. Every other
// prop lives in the collapsed ADVANCED section so both cards stay short —
// nothing is removed, just one click deeper.
export const SETTINGS_HTML = `
  <div class="group">LOOK</div>
  <label>SENSITIVITY <span class="ctl">
    <input type="range" data-k="sens" min="${SENS_MULT_MIN}" max="${SENS_MULT_MAX}" step="0.05">
    <output class="val" data-k="sensVal"></output>
  </span></label>
  <div class="group">AUDIO</div>
  <label>VOLUME <span class="ctl">
    <input type="range" data-k="vol" min="0" max="1" step="0.02">
    <output class="val" data-k="volVal"></output>
  </span></label>
  <label title="Public-domain pieces played over the building's PA">MUSIC <span class="ctl">
    <input type="range" data-k="music" min="0" max="1" step="0.02">
    <output class="val" data-k="musicVal"></output>
  </span></label>
  <div class="group">GRAPHICS</div>
  <label>VISUAL STYLE <select data-k="look">${lookOpts}</select></label>
  <label>QUALITY PRESET <select data-k="preset">${presetOpts}</select></label>
  <label title="${FRAME_LIMIT_HINT}">FRAME RATE LIMIT <select data-k="fps">${frameLimitOpts}</select></label>
  <label title="${FPS_MONITOR_HINT}">FPS MONITOR <select data-k="fpsMon">${fpsMonitorOpts}</select></label>
  <div class="group">ACCESSIBILITY</div>
  <label title="Reduces lamp flicker and replaces animated static during transitions and death with a steady fade">
    REDUCE FLICKER (PHOTOSENSITIVITY) <input type="checkbox" data-k="flicker"></label>
  <label>HIGH CONTRAST HUD <input type="checkbox" data-k="contrast"></label>
  <label>FOOTSTEP CAPTIONS <input type="checkbox" data-k="captions"></label>
  <div class="group">MAPS</div>
  <label title="${EXPERIMENTAL_MAPS_HINT}">EXPERIMENTAL MAPS <input type="checkbox" data-k="expMaps"></label>
  <button type="button" class="adv-toggle" data-k="advToggle" aria-expanded="false">
    ADVANCED SETTINGS <span class="caret" aria-hidden="true">▾</span>
  </button>
  <div class="adv hidden" data-k="adv">
    <div class="group">LOOK</div>
    <label>INVERT Y <input type="checkbox" data-k="invY"></label>
    <label>INVERT X <input type="checkbox" data-k="invX"></label>
    <div class="group">GRAPHICS TUNING</div>
    <label>RENDER SCALE <span class="ctl">
      <input type="range" data-k="rscale" min="0.5" max="1" step="0.05">
      <output class="val" data-k="rscaleVal"></output>
    </span></label>
    <label>WORLD DETAIL <select data-k="worldDetail">${worldDetailOpts}</select></label>
    <label>ROOM SURFACES <select data-k="surfaces">
      <option value="auto">AUTO</option><option value="low">256 PX</option><option value="high">512 PX</option>
    </select></label>
    <label>SIGNS &amp; DECALS <select data-k="decals">
      <option value="auto">AUTO</option><option value="low">1024 PX</option><option value="high">2048 PX</option>
    </select></label>
    <small class="reason">Surface and sign changes apply on the next level or restart.</small>
    <label>AMBIENT OCCLUSION <select data-k="ao">${tierOpts}</select></label>
    <label>LAMP SHADOWS <select data-k="shadow">${shadowTierOpts}</select></label>
    <label>FLASHLIGHT SHADOWS <select data-k="flashq">${tierOpts}</select></label>
    <label>LIGHT SHAFTS <select data-k="volq">${tierOpts}</select></label>
    <label title="Auto reduces the cost of filtered shafts on large displays without changing surface detail.">
      SHAFT RESOLUTION <select data-k="volRes">${SHAFT_RESOLUTIONS.map(t => `<option value="${t}">${t.toUpperCase()}</option>`).join('')}</select></label>
    <label title="Transmit light through nearby window frames and blinds.">
      WINDOW LIGHT <input type="checkbox" data-k="windowLight"></label>
    <label title="Local reflects light sources. High also reflects nearby geometry on glossy surfaces.">
      REFLECTIONS <select data-k="reflections">${REFLECTION_QUALITY.map(t => `<option value="${t}">${t.toUpperCase()}</option>`).join('')}</select></label>
    <label>BLOOM <input type="checkbox" data-k="bloom"></label>
    <label>ANTI-ALIASING (FXAA) <input type="checkbox" data-k="fxaa"></label>
    <label>DYNAMIC RESOLUTION <input type="checkbox" data-k="dynres"></label>
    <div class="group">DISPLAY</div>
    <label>HEAD BOB <input type="checkbox" data-k="bob"></label>
    <label title="Includes lens distortion and color fringing">CAMERA FX <input type="checkbox" data-k="camfx"></label>
    <label>MOTION BLUR <input type="checkbox" data-k="mblur"></label>
    <label>NOISE <select data-k="noise">${noiseOpts}</select></label>
    <label>CAMERA TEXTURE <select data-k="sensor">
      <option value="style">AS FILMED</option><option value="light">LIGHT</option>
      <option value="subtle">SUBTLE</option><option value="clean">CLEAN</option>
    </select></label>
    <label>INK OUTLINE <input type="checkbox" data-k="out"></label>
    <label>MINIMAP <input type="checkbox" data-k="map"></label>
    <div class="group">EXPERIMENTAL</div>
    <label data-k="pathTracerRow">WEBGPU PATH TRACER <select data-k="pathTracer">${pathTracerOpts}</select></label>
    <label data-k="traceQualityRow" hidden>TRACING QUALITY <select data-k="traceQuality">${traceQualityOpts}</select></label>
    <small class="trace-help" data-k="traceHelp"></small>
    <p class="effective" data-k="effective" role="status"></p>
    <button type="button" class="ghost adv-reset" data-k="reset">RESET DEFAULTS</button>
  </div>`

// Declarative wiring: [data-k, event, Settings key, read]. Every change
// round-trips through the Settings store (which clamps/coerces), then the UI
// re-syncs BOTH cards from the truth so they can never show stale values.
// The graphics preset/pinning dance (preset -> rewrites advanced keys, any
// advanced edit -> preset flips to 'custom') lives in the Engine; this block
// only reports raw edits.
const WIRE = [
  // The slider is in multiples of the default; the store keeps radians/px.
  ['sens', 'input', 'sensitivity', (el) => parseFloat(el.value) * SENS_DEFAULT],
  ['vol', 'input', 'volume', (el) => parseFloat(el.value)],
  ['music', 'input', 'music', (el) => parseFloat(el.value)],
  ['invY', 'change', 'invertY', (el) => el.checked],
  ['invX', 'change', 'invertX', (el) => el.checked],
  ['look', 'change', 'look', (el) => el.value],
  ['preset', 'change', 'preset', (el) => el.value],
  ['fps', 'change', 'frameLimit', (el) => (Number.isNaN(Number(el.value)) ? el.value : Number(el.value))],
  ['fpsMon', 'change', 'fpsMonitor', (el) => el.value],
  // Commit on release: every render-scale step reallocates the complete
  // deferred target set, so dragging only previews the label (see below).
  ['rscale', 'change', 'renderScale', (el) => parseFloat(el.value)],
  ['worldDetail', 'change', 'worldDetail', (el) => el.value],
  ['ao', 'change', 'aoQuality', (el) => el.value],
  ['shadow', 'change', 'shadowQuality', (el) => el.value],
  ['flashq', 'change', 'flashShadowQuality', (el) => el.value],
  ['volq', 'change', 'volQuality', (el) => el.value],
  ['volRes', 'change', 'volResolution', (el) => el.value],
  ['windowLight', 'change', 'windowLight', (el) => el.checked],
  ['reflections', 'change', 'reflectionQuality', (el) => el.value],
  ['dynres', 'change', 'dynamicRes', (el) => el.checked],
  ['mblur', 'change', 'motionBlur', (el) => el.checked],
  ['bloom', 'change', 'bloom', (el) => el.checked],
  ['fxaa', 'change', 'fxaa', (el) => el.checked],
  ['bob', 'change', 'bob', (el) => el.checked],
  ['camfx', 'change', 'cameraFx', (el) => el.checked],
  ['surfaces', 'change', 'surfaceDetail', (el) => el.value],
  ['decals', 'change', 'decalDetail', (el) => el.value],
  ['sensor', 'change', 'sensor', (el) => el.value],
  ['noise', 'change', 'noise', (el) => el.value],
  ['out', 'change', 'outline', (el) => el.checked],
  ['contrast', 'change', 'highContrastHud', (el) => el.checked],
  ['captions', 'change', 'pursuitCaptions', (el) => el.checked],
  ['map', 'change', 'minimap', (el) => el.checked],
  ['flicker', 'change', 'reduceFlicker', (el) => el.checked],
  ['expMaps', 'change', 'experimentalMaps', (el) => el.checked],
  ['pathTracer', 'change', 'pathTracer', (el) => el.value],
  ['traceQuality', 'change', 'pathTraceQuality', (el) => el.value],
]

const TRACE_HELP = {
  off: 'VIEWER pauses play for a still. REALTIME traces lighting as you move. Both use extra GPU power.',
  viewer: 'Press P to freeze the scene. Look around, then hold still to refine the image. Press P again to return.',
  realtime: 'Press P to compare with regular lighting. Expect grain in motion. Choose Performance for a lighter GPU load.',
}

// One wired settings card. `onSetting(key, value)` reports a raw edit and
// `onReset()` the RESET DEFAULTS button; the host re-calls refresh() with the
// store after either so the widgets always show the clamped truth.
export class SettingsBlock {
  constructor(rootEl, { onSetting, onReset }) {
    this.el = {}
    for (const el of rootEl.querySelectorAll('[data-k]')) this.el[el.dataset.k] = el
    for (const [k, evt, setting, read] of WIRE) {
      this.el[k].addEventListener(evt, () => onSetting(setting, read(this.el[k])))
    }
    this.el.rscale.addEventListener('input', () => {
      this.el.rscaleVal.value = `${Math.round(parseFloat(this.el.rscale.value) * 100)}%`
    })
    this.el.advToggle.addEventListener('click', () => this.toggleAdvanced())
    this.el.reset.addEventListener('click', () => onReset?.())
  }

  toggleAdvanced() {
    const open = !this.el.adv.classList.toggle('hidden')
    this.el.advToggle.setAttribute('aria-expanded', String(open))
  }

  // Pull every control back from the store. Also the way anything that changes
  // a setting outside this panel (the M key, RESET DEFAULTS) re-syncs widgets.
  refresh(s, { autoPreset = null, pathTracer = null } = {}) {
    const mult = s.get('sensitivity') / SENS_DEFAULT
    this.el.sens.value = mult
    this.el.sensVal.value = `×${mult.toFixed(2)}`
    this.el.vol.value = s.get('volume')
    this.el.volVal.value = `${Math.round(s.get('volume') * 100)}%`
    this.el.music.value = s.get('music')
    this.el.musicVal.value = `${Math.round(s.get('music') * 100)}%`
    this.el.invY.checked = s.get('invertY')
    this.el.invX.checked = s.get('invertX')
    this.el.look.value = s.get('look')
    this.el.preset.value = s.get('preset')
    const auto = this.el.preset.querySelector?.('option[value="auto"]')
    if (auto) auto.textContent = autoPreset ? `AUTO (${autoPreset.toUpperCase()})` : 'AUTO'
    this.el.fps.value = String(s.get('frameLimit'))
    this.el.fpsMon.value = s.get('fpsMonitor')
    this.el.rscale.value = s.get('renderScale')
    this.el.rscaleVal.value = `${Math.round(s.get('renderScale') * 100)}%`
    this.el.worldDetail.value = s.get('worldDetail')
    this.el.ao.value = s.get('aoQuality')
    this.el.shadow.value = s.get('shadowQuality')
    this.el.flashq.value = s.get('flashShadowQuality')
    this.el.volq.value = s.get('volQuality')
    // The box shows what runs, not the stored opt-in: 'auto' always runs
    // dynamic resolution and 'cinematic' never does, so under those two the
    // toggle would change nothing and is locked.
    const preset = s.get('preset')
    const dynresFixed = preset === 'auto' || preset === 'cinematic'
    this.el.dynres.checked = dynamicResEnabled(s)
    this.el.dynres.disabled = dynresFixed
    this.el.dynres.title = preset === 'auto' ? 'Always on with AUTO' : preset === 'cinematic' ? 'Off with CINEMATIC' : ''
    this.el.contrast.checked = s.get('highContrastHud')
    this.el.captions.checked = s.get('pursuitCaptions')
    const look = LOOK_PROFILES[s.get('look')]
    // Keep each constraint next to its control. The live summary announces
    // state changes to a screen reader even though disabled controls skip Tab.
    const reasons = []
    const explain = (control, why) => {
      control.disabled = !!why
      control.title = why || ''
      if (why) reasons.push(why)
      const row = control.closest?.('label')
      if (!row) return
      let note = row.nextElementSibling
      if (!note?.classList.contains('reason')) {
        note = document.createElement('small')
        note.className = 'reason'
        note.id = `${row.closest('.panel').id}-why-${control.dataset.k}`
        row.after(note)
      }
      note.textContent = why || ''
      note.hidden = !why
      if (why) control.setAttribute('aria-describedby', note.id)
      else control.removeAttribute('aria-describedby')
    }
    const effective = (control, key, why) => {
      explain(control, why)
      control.checked = !why && s.get(key)
    }
    effective(this.el.mblur, 'motionBlur', blurBlock(look, s.get('cameraFx'), s.get('shadowQuality')))
    effective(this.el.fxaa, 'fxaa', usesSignal(look) && 'Camcorder uses its tape signal in place of FXAA.')
    effective(this.el.out, 'outline', !allowsInk(look) && 'Ink outline needs Classic.')
    this.el.volRes.value = s.get('volResolution')
    explain(this.el.volRes, s.get('volQuality') === 'off' && 'Shaft resolution needs light shafts.')
    const classic = look?.shading !== SHADING_PBR
    effective(this.el.windowLight, 'windowLight', classic && 'Window light is off in Classic.')
    this.el.reflections.value = classic ? 'off' : s.get('reflectionQuality')
    explain(this.el.reflections, classic && 'Surface reflections are off in Classic.')
    explain(this.el.dynres, this.el.dynres.title)
    this.el.bloom.checked = s.get('bloom')
    this.el.bob.checked = s.get('bob')
    this.el.camfx.checked = s.get('cameraFx')
    this.el.noise.value = s.get('noise')
    this.el.sensor.value = s.get('sensor')
    this.el.surfaces.value = s.get('surfaceDetail')
    this.el.decals.value = s.get('decalDetail')
    explain(this.el.sensor, s.get('noise') === 'off' && 'Noise Off disables camera texture.')
    this.el.map.checked = s.get('minimap')
    this.el.flicker.checked = s.get('reduceFlicker')
    this.el.expMaps.checked = s.get('experimentalMaps')
    // Same rule as DYNAMIC RESOLUTION: the control shows what can run.
    // Without WebGPU (or on touch) it reads OFF and is locked, and says why;
    // the stored choice is kept for a browser that has it.
    const tracerOk = pathTracer?.ok !== false
    this.el.pathTracer.value = tracerOk ? s.get('pathTracer') : 'off'
    explain(this.el.pathTracer, !tracerOk && pathTracer.reason)
    const message = reasons.join(' ')
    if (this.el.effective.textContent !== message) this.el.effective.textContent = message
    const mode = this.el.pathTracer.value
    this.el.traceQualityRow.hidden = mode === 'off'
    this.el.traceQuality.disabled = mode === 'off'
    this.el.traceQuality.value = s.get('pathTraceQuality')
    const help = this.el.traceHelp
    help.hidden = !tracerOk
    help.textContent = tracerOk ? TRACE_HELP[mode] : ''
    if (tracerOk && mode !== 'off' && pathTracer?.error) {
      help.textContent = `Using regular lighting. ${pathTracer.error}. Press P while playing to retry.`
    }
    this.el.pathTracerRow.title = tracerOk ? help.textContent : `Unavailable: ${pathTracer.reason}`
    if (tracerOk) {
      help.id = `${this.el.pathTracer.closest?.('.panel')?.id}-trace-help`
      this.el.pathTracer.setAttribute?.('aria-describedby', help.id)
    }
  }
}
