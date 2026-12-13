import { LAYER_H } from '../src/world/constants.js'

// Matched initial poses. AI, beam rules, audio events, simulation and HUD
// all run in the engine. Only the starting positions and charge are fixtures.
export async function threat(page, check) {
  await page.setViewportSize({ width: 960, height: 540 })
  const result = await page.evaluate(async height => {
    const g = window.__game
    g.controller.lock = () => {}
    g._running = false
    cancelAnimationFrame(g._raf)
    g._applySetting('volume', 0)
    g._applySetting('cameraFx', false)
    g._applySetting('reduceFlicker', true)
    g._applySetting('look','semiRealistic')
    await g.deferred.whenLightingReady()
    const gl = g.renderer.getContext()
    const d = g.deferred
    const buffer = () => new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4)
    const a = buffer(), b = buffer()
    const images = []
    const sample = async (name, dead = 0) => {
      for (const setting of ['style','light','off']) {
        g._applySetting('noise', setting === 'off' ? 'off' : 'danger')
        g._applySetting('sensor', setting === 'off' ? 'clean' : setting)
        g._applyFX(g._tension || 0)
        d.grade.dead.value = dead
        const sensor = d.grade.sensorNoise.value
        await g.withRecording({ width:960, height:540, fps:60, sensor }, ({ frame }) => {
          for (const target of [a,b]) {
            frame()
            gl.readPixels(0,0,960,540,gl.RGBA,gl.UNSIGNED_BYTE,target)
          }
        })
        let over = 0, sum = 0, diff = 0, black = 0
        for (let i=0;i<a.length;i+=4) {
          const y = .2126*a[i] + .7152*a[i+1] + .0722*a[i+2]
          sum += y
          black += Number(y < 12)
          let worst = 0
          for (let j=0;j<3;j++) {
            const delta = Math.abs(a[i+j]-b[i+j])
            worst = Math.max(worst, delta)
            diff += delta*delta
          }
          over += Number(worst > 8)
        }
        const n = a.length / 4
        images.push({ name, setting, dead, sensor, grain:d.grade.grain.value,
          rms:Math.sqrt(diff/(n*3)), above8:over/n, meanY:sum/n, below12:black/n })
      }
    }
    const pairs = []
    for (const enabled of [false,true]) {
      images.length = 0
      g._applySetting('pursuitCaptions', enabled)
      g.startRun('perf1','office')
      await d.whenLightingReady()
      const p = g.pursuer
      const s = g.stalker
      const c = g.controller
      const state = g.state
      const samples = []
      const cues = []
      const initial = c.pos.clone()
      // A dormant actor may retain its last run's position until first spawn.
      // Give both repetitions the same initial position and camera state.
      s.pos.copy(initial)
      s.pos.z += 3
      g._time = 3.7
      g._thumpT = 0
      g._applySetting('sensor', 'style')
      g._applySetting('noise', 'danger')
      const pose = () => [c.pos.toArray(), p.pos.toArray(), s.pos.toArray(), state.stamina, state.battery,
        state.sanity, state.exposure, state.stareCharge, s.inBeam, g.cm.seed, g._tension]
      g._tension = 0
      {
        await sample('calm')
        state.sanity = 0.2
        await sample('low')
        state.sanity = 1
      }
      const thumps = []
      const thump = g.audio.entityThump.bind(g.audio)
      g.audio.entityThump = (...args) => { thumps.push(args); thump(...args) }
      for (const cy of [1,-1]) {
        p.active = true
        p.cy = cy
        p.pos.copy(initial)
        p.pos.y = cy * height
        p.pos.z += 3
        p.follower.reset()
        g._thumpT = 0
        g._tick(1/60)
        cues.push(g.ui.el.caption.textContent)
        samples.push(pose())
      }
      p.cy = 0
      p.pos.copy(initial)
      p.pos.z += 4
      p.follower.reset()
      g._tick(1/60)
      samples.push(pose())
      await sample('pursuit')
      s.active = true
      s.mesh.visible = true
      s.cy = 0
      state.flashlightOn = true
      const forward = g.camera.getWorldDirection(initial.clone())
      forward.y = 0
      s.pos.copy(initial).addScaledVector(forward.normalize(), 3.2)
      const prompts = []
      for (const fraction of [0.3,0.85,1.01]) {
        state.exposure = g._stareLimit() * fraction
        g._tick(1/60)
        samples.push(pose())
        prompts.push(g.ui.el.stare.textContent)
      }
      await sample('charged')
      state.flashlightOn = false
      state.exposure = g._stareLimit()*0.6
      g._tick(1/60)
      prompts.push(g.ui.el.stare.textContent)
      state.battery = 0
      g.ui.updateHud(state, g.exitInfo)
      prompts.push(g.ui.el.stare.textContent)
      g.pause()
      const cleared = !g.ui.el.caption.textContent && !g.ui.el.stare.textContent
      pairs.push({ enabled, cues, samples, prompts, cleared, thumps })
      g.audio.entityThump = thump
      if (enabled) {
        g.resume()
        g._levelComplete()
        await sample('transition', 0.55)
        g.state.phase = 'PLAYING'
        g.die('caught')
        await sample('death', 1)
      }
    }
    return { images, pairs }
  }, LAYER_H)
  const [off, on] = result.pairs
  console.log(on.prompts, on.cues, on.thumps, off.cues)
  if (JSON.stringify(on.samples) !== JSON.stringify(off.samples)) {
    console.log('First mismatched tick', JSON.stringify(on.samples.find((v,i) => JSON.stringify(v)!==JSON.stringify(off.samples[i]))),
      JSON.stringify(off.samples.find((v,i) => JSON.stringify(v)!==JSON.stringify(on.samples[i]))))
  }
  check(JSON.stringify(on.samples) === JSON.stringify(off.samples), 'caption preference leaves simulation and threat poses identical')
  check(off.cues.every(t => !t) && on.cues[0].includes('above') && on.cues[1].includes('below') &&
    on.thumps.length === 2 && off.thumps.length === 2 && on.cleared, 'real vertical thumps emit muted captions and clear at pause')
  check(on.samples.slice(-3).every(row => row[8]) && on.prompts.every(Boolean) &&
    new Set(on.prompts).size === 5, 'beam, warning, failure, recovery and empty battery feedback')
  check(result.images.filter(i => i.setting === 'light').every(i => i.grain <= 0.055), 'bounded distress grain through death')
  check(result.images.filter(i => i.setting === 'off' && i.dead > 0).every(i => i.rms < 1),
    'noise-free transition and death have no animated static')
  return result
}
