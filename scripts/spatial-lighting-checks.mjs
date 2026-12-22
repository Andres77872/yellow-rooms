// Production probes. Functions passed to page.evaluate are self-contained.
// Read pixels here only, never on the game's animation path.
import { LOOK_ORDER } from '../src/render/lookProfile.js'

function sampleLight() {
  const e = window.__game,
    gl = e.renderer.getContext()
  const { view, space } = e
  const active = space.amount
  const read = (time, power) => {
    view.draw(time, power, 0, false)
    const w = gl.drawingBufferWidth,
      h = gl.drawingBufferHeight
    const bytes = new Uint8Array(w * h * 4)
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, bytes)
    const meter = view.finish.lens.meter
    let exposure = null
    if (meter) {
      const pixels = new Float32Array(8)
      e.renderer.readRenderTargetPixels(meter.adaptRTs[meter._ping], 0, 0, 2, 1, pixels)
      exposure = Array.from(pixels)
      if (!exposure.every(Number.isFinite) || exposure[0] <= 0) throw Error('Invalid exposure meter')
    }
    let sum = 0,
      count = 0,
      black = 0,
      white = 0
    for (let i = 0; i < bytes.length; i += 28) {
      const y = bytes[i] * 0.2126 + bytes[i + 1] * 0.7152 + bytes[i + 2] * 0.0722
      sum += y
      if (y < 5) black++
      if (y > 250) white++
      count++
    }
    const { lamps } = view
    const slots = lamps.slots.filter(Boolean)
    if (
      slots.some((l) => l.energy <= 0.001 || lamps.slots[l.slot] !== l) ||
      new Set(slots).size !== slots.length
    )
      throw Error('Duplicate or dark shadow tile')
    return {
      mean: sum / count,
      black: black / count,
      white: white / count,
      exposure,
      active: lamps.activeCount,
      live: lamps.liveCount,
      redrawn: lamps.refreshed,
      glError: gl.getError(),
      bounce: lamps.uniforms.indirectPoint.value.w,
      planar: view.common.waterPlane.value.y,
    }
  }
  view.resetHistory()
  const first = read(2.2, 0)
  const settled = read(2.21, 0)
  const on = read(2.22, 39)
  const offset = e.camera.position.distanceTo(view.common.torchOrigin.value)
  const off = read(2.23, 0)
  const previous = view.lamps.lights.map((l) => l.energy)
  space.set(0.5)
  const halfway = read(2.38, 0)
  space.set(1 - active)
  const other = read(2.53, 0)
  const changed = view.lamps.lights.filter((l, i) => Math.abs(l.energy - previous[i]) > 0.002).length
  space.set(active)
  view.resetHistory()
  view.draw(2.2)
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return {
    adapter: info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'masked',
    field: view.lamps.stats,
    first,
    settled,
    on,
    offset,
    off,
    halfway,
    other,
    changed,
    mirror: !!view.mirrors,
    transmission: !!view.finish.transmission,
    slots: view.lamps.slots.length,
    tiers: space.fieldTier,
  }
}

// Compare the GPU depth tile, including all seams, against a full scene
// traversal at the same point in the stroke. This runs outside timed loops.
function checkFaces() {
  const { renderer, view, space } = window.__game
  const { lamps, scene } = view
  const { casters, size } = lamps
  const gl = renderer.getContext()
  const initial = space.amount
  const previous = renderer.getRenderTarget()
  const old = scene.overrideMaterial
  const type = view.finish.hdr ? gl.FLOAT : gl.UNSIGNED_BYTE
  const Channel = view.finish.hdr ? Float32Array : Uint8Array
  const pixels = size * size * 6
  const a = new Channel(pixels * 4), b = new Channel(pixels * 4)
  let different = 0, occupied = 0
  try {
    for (const phase of [0, 0.5, 1]) {
      space.set(phase)
      view.draw(3.4)
      casters.update(scene)
      const active = lamps.ranked.slice(0, lamps.liveCount)
      const lamp = (phase === 0.5 && active.find(l => l.dynamic)) ||
        (phase === 1 && active.find(l => l.area)) || active[0]
      renderer.setClearColor(0xffffff, 1)
      scene.overrideMaterial = lamps.depth
      for (const target of [a, b]) {
        lamps.casters = target === a ? null : casters
        lamps.draw(renderer, scene, lamp, 0, phase === 1 && lamp.area ? 0.61 : 0)
        gl.readPixels(0, 0, size * 6, size, gl.RGBA, type, target)
        if (gl.getError() !== gl.NO_ERROR) throw Error('Could not read the cube shadow')
      }
      for (let i = 0; i < a.length; i += 4) {
        if (a[i] < (view.finish.hdr ? 1 : 255)) occupied++
        if (a[i] !== b[i] || a[i + 1] !== b[i + 1]) different++
      }
      scene.overrideMaterial = old
      renderer.setRenderTarget(previous)
      renderer.setClearColor(0, 0)
      view.resetHistory()
    }
  } finally {
    scene.overrideMaterial = old
    renderer.setRenderTarget(previous)
    renderer.setClearColor(0, 0)
    lamps.casters = casters
    space.set(initial)
    view.resetHistory()
    view.draw(2.2)
  }
  return { pixels: 3 * pixels, different, occupied }
}

export async function checkLightWorld(page, stats, check) {
  const s = (stats.lighting = await page.evaluate(sampleLight))
  const id = stats.id
  const samples = [s.first, s.settled, s.on, s.off, s.halfway, s.other]
  check(
    samples.every((p) => !p.glError && p.live <= s.slots && p.live <= p.active),
    id + ' shadow cache ownership in both states',
  )
  check(
    s.field.sources >= s.first.active && s.field.probeCount > 0 && s.field.links > 0 && s.field.bakedSide > 0,
    id + ' visibility and radiance textures',
  )
  // A processor that stands in for the GPU is too slow for the tracer.
  check(
    s.field.traced || /swiftshader|llvmpipe|software/i.test(s.adapter),
    id + ' reflected light followed on the GPU',
  )
  check(s.first.mean > 1 && s.first.mean < 253 && s.first.white < 0.78, id + ' usable entry exposure')
  check(s.offset > 0 && s.offset < 0.31 && s.off.bounce === 0, id + ' hand origin and torch shutdown')
  check(s.settled.redrawn === 0, id + ' stationary frame reuses the local depths')
  if (id === 'poolrooms') check(s.first.planar > 0, id + ' reflected water view')
  if (id === 'funhouse') check(s.mirror, id + ' opposed mirrors')
  const comparison = (s.shadows = await page.evaluate(checkFaces))
  check(comparison.occupied > 0 && !comparison.different, id + ' matches full-scene shadow depth')
}

async function controls(looks) {
  const e = window.__game,
    gl = e.renderer.getContext()
  const settings = (k, v) => e.ui.onSetting(k, v)
  const frame = async () => {
    await e.whenAssetsSettled()
    const { view, space } = e
    const proj = e.camera.projectionMatrix.clone()
    const inv = e.camera.projectionMatrixInverse.clone()
    view.draw(3.2, 39)
    view.draw(3.25, 39)
    const { lamps, finish } = view
    if (!proj.equals(e.camera.projectionMatrix) || !inv.equals(e.camera.projectionMatrixInverse))
      throw Error('Camera projection leaked into physics')
    const history = finish.temporal.resolve.u.frames.value
    const indirect = finish.bounce.trace.u.reuse.value
    view.draw(3.27, 0)
    if (finish.temporal.enabled && finish.temporal.resolve.u.frames.value !== 0)
      throw Error('Old light was retained after torch toggle')
    if (finish.bounce.enabled && finish.bounce.trace.u.reuse.value !== 0)
      throw Error('Old bounce after torch toggle')
    const p = new Uint8Array(4)
    gl.readPixels(
      Math.floor(gl.drawingBufferWidth * 0.5),
      Math.floor(gl.drawingBufferHeight * 0.5),
      1,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      p,
    )
    return {
      preset: e.settings.data.preset,
      look: e.settings.data.look,
      field: space.fieldTier,
      side: lamps.stats.bakedSide,
      probes: lamps.stats.probeCount,
      slots: lamps.slots.length,
      flash: lamps.beam.width,
      ao: finish.occlusion.enabled,
      vol: finish.fog.pass.u.taps.value,
      reflection: view.common.opticalQuality.value,
      planar: view.common.waterPlane.value.y,
      hdr: finish.hdr,
      history,
      indirect,
      taa: finish.temporal.enabled,
      ssgi: finish.bounce.enabled,
      shutters: view.common.windowShadows.value,
      sun: view.sun?.target.height,
      camcorder: finish.lens.camcorder,
      memory: { ...e.renderer.info.memory },
      programs: window.levelPrograms(),
      pixel: Array.from(p),
      error: gl.getError(),
    }
  }
  await e.preview('poolrooms', '0', 1)
  // The preceding map can carry its floor count into this preview. The
  // central spawn on a three-storey plan may be over a completely dry
  // aqueduct. Meter the same poolside view across all quality tiers.
  if (e.space.data.entrance) e.player.place(e.space.data.entrance)
  const tiers = []
  for (const name of ['low', 'medium', 'high', 'ultra', 'cinematic']) {
    settings('preset', name)
    tiers.push(await frame())
  }
  for (const k of ['shadowQuality', 'aoQuality', 'reflectionQuality', 'volQuality', 'flashShadowQuality'])
    settings(k, 'off')
  settings('windowLight', false)
  settings('bloom', false)
  const minimum = await frame()
  settings('preset', 'ultra')
  const responses = []
  for (const name of looks) {
    settings('look', name)
    responses.push(await frame())
  }
  settings('look', looks[0])
  for (const name of ['low', 'cinematic', 'high', 'medium', 'ultra']) settings('preset', name)
  const reset = await frame()
  settings('preset', 'cinematic')
  // Changing the map while a field is being recomputed also aborts the
  // previous geometry and route workers. Only the final map can publish.
  const stale = e.preview('sewer', '0', 1)
  settings('preset', 'medium')
  const current = e.preview('office', '1', 2)
  await Promise.all([stale, current])
  const final = await frame()
  const family = e.space.data.family
  e.release()
  return {
    tiers,
    minimum,
    responses,
    reset,
    final,
    family,
    release: { ...e.renderer.info.memory, programs: window.levelPrograms() },
  }
}

export async function checkLightControls(page, report, check) {
  const audit = (report.lighting = await page.evaluate(controls, LOOK_ORDER))
  const { tiers, minimum, responses, reset, final, release } = audit
  check(
    [...tiers, minimum, ...responses, reset, final].every((t) => !t.error),
    'Valid GL states through graphics changes',
  )
  check(
    tiers.every(
      (t, i) =>
        t.preset === t.field && (i === 0 || (t.side > tiers[i - 1].side && t.probes > tiers[i - 1].probes)),
    ),
    'Five lighting resolutions swap in place',
  )
  check(tiers.map((t) => t.slots).join() === '5,10,16,24,36', 'Independent live shadow budgets')
  check(
    tiers.every((t, i) => t.planar === Number(i >= 2) && t.ao === i > 0 && t.vol === [0, 6, 14, 20, 30][i]),
    'Volume, water and contact tiers',
  )
  check(
    tiers.every((t, i) => t.taa === (t.hdr && i >= 2) && (!t.taa || t.history > 0)),
    'Temporal resolve from High upwards and projection restoration',
  )
  check(
    tiers.every((t, i) => t.ssgi === (t.hdr && i >= 2) && (!t.ssgi || t.indirect > 0)),
    'Indirect history follows ambient occlusion and HDR support',
  )
  check(
    !minimum.shutters &&
      reset.shutters &&
      responses.every(
        (t) => t.shutters === (t.look !== 'classic') && t.reflection === (t.look === 'classic' ? 0 : 2),
      ),
    'Window and reflection settings agree with the look',
  )
  check(
    !minimum.vol && !minimum.ao && !minimum.reflection && !minimum.slots && minimum.flash === 1,
    'Minimal mode with static visibility',
  )
  check(
    responses.every((t, i) => t.look === LOOK_ORDER[i] && t.camcorder === (t.look === 'camcorder')),
    'All five camera looks',
  )
  check(reset.field === 'ultra' && reset.side === tiers[3].side, 'Final quality wins over cancelled workers')
  check(audit.family === 'office' && final.field === 'medium', 'Rapid swap retains only the current field')
  check(
    !release.geometries && !release.textures && !release.programs,
    'No retained GL objects after the lighting suite',
  )
}
