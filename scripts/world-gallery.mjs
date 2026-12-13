import { writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { LEGACY_FAMILIES } from '../src/world/families/registry.js'
import { LIMINAL_FAMILY_IDS } from '../src/world/families/ids.js'

// Offline fixtures only. Never include framebuffer readbacks in a timed run.
export async function gallery(page, output) {
  const reports = []
  const cases = { stairwell: 3, showroom: 1, poolrooms: 3, babel: 1, playplace: 26 }
  await page.evaluate(() => {
    const g = window.__game
    g.controller.lock = () => {}
    g._running = false
    cancelAnimationFrame(g._raf)
    g._applySetting('experimentalMaps', true)
    g._applySetting('noise', 'danger')
  })
  for (const family of [...LEGACY_FAMILIES, ...LIMINAL_FAMILY_IDS]) {
    for (const trial of cases[family] ? [false, true] : [false]) {
      const seed = 'perf' + (cases[family] ?? 1)
      const { image, ...row } = await page.evaluate(async ({ family, seed, trial }) => {
        const g = window.__game
        const params = new URLSearchParams(location.search)
        params.set('heading', trial ? 'clear' : 'original')
        history.replaceState(null, '', '?' + params)
        await g.ensureFamilyAssets(family)
        await g.startRun(seed, family)
        if (g.state.mapFamily !== family) throw new Error('Wrong world ' + g.state.mapFamily)
        await g.deferred.whenLightingReady()
        const gl = g.renderer.getContext()
        for (const enemy of g.enemies) { enemy.active = false; enemy.mesh.visible = false }
        g._updateOccluders()
        const pixels = () => {
          const rgb = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4)
          gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, rgb)
          return rgb
        }
        let image
        const samples = []
        const tests = family === 'office' && !trial ? [
          ['style', 0.70], ['subtle', 0.10], ['clean', 0], ['light', 0.15],
        ] : [['light', 0.15]]
        for (const [mode, sensor] of tests) {
          for (const sanity of tests.length > 1 ? [0.2, 1] : [1]) {
            g._applySetting('sensor', mode)
            g.state.sanity = sanity
            g._applyFX(0)
            await g.withRecording({ fps: 60, sensor }, ({ frame }) => {
              const canvas = frame()
              image = canvas.toDataURL('image/jpeg', 0.91)
              const a = pixels()
              frame()
              const b = pixels()
              let square = 0
              let above = 0
              let luma = 0
              let dark = 0
              for (let i = 0; i < a.length; i += 4) {
                const value = a[i] * 0.2126 + a[i+1] * 0.7152 + a[i+2] * 0.0722
                luma += value
                dark += Number(value < 12)
                let peak = 0
                for (let j = i; j < i + 3; j++) {
                  const change = Math.abs(a[j] - b[j])
                  square += change ** 2
                  peak = Math.max(change, peak)
                }
                above += Number(peak > 8)
              }
              const n = a.length / 4
              samples.push({ mode, sensor, sanity, meanY: luma / n, dark: dark / n, rms: Math.sqrt(square / n / 3), above: above / n })
            })
          }
        }
        g.startMeasurements()
        const { memory, tiles } = g.stopMeasurements()
        return { family, trial, seed, yaw: g.controller.yaw, image, samples, artBytes: memory.artBytes, tiles }
      }, { family, seed, trial })
      const name = family + (trial ? '-trial' : '') + '.jpg'
      await writeFile(resolve(output, name), Buffer.from(image.split(',')[1], 'base64'))
      console.log(name, row.yaw.toFixed(3))
      reports.push({ ...row, name })
    }
  }
  return reports
}
