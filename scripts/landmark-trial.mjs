// Offline material comparisons. Each filmstrip uses two oblique approaches
// to the same real feature, one with the beam on. Never mutate generated cells.
import { mkdir, writeFile, appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { LEGACY_FAMILIES } from '../src/world/families/registry.js'
import { LIMINAL_FAMILY_IDS } from '../src/world/families/ids.js'

export async function landmarks(page, output) {
  const samples = []
  await page.setViewportSize({ width: 640, height: 360 })
  await page.evaluate(() => {
    const g = window.__game
    g.renderer.debug.checkShaderErrors = true
    g.renderer.debug.onShaderError = (gl, program, vert, frag) => {
      throw new Error([gl.getProgramInfoLog(program), gl.getShaderInfoLog(vert), gl.getShaderInfoLog(frag)].join('\n'))
    }
    g._running = false
    cancelAnimationFrame(g._raf)
    g.controller.lock = () => {}
    g._applySetting('experimentalMaps', true)
    g._applySetting('reduceFlicker', true)
    g.cm.enableSightCulling(false)
  })
  for (const family of [...LEGACY_FAMILIES, ...LIMINAL_FAMILY_IDS]) {
    for (const seed of ['perf1','perf2']) {
      const path = resolve(output, family + '-' + seed)
      await mkdir(path, { recursive: true })
      const fixture = await page.evaluate(async ({ family, seed }) => {
        const g = window.__game
        await g.ensureFamilyAssets(family)
        await g.startRun(seed, family)
        await g.deferred.whenLightingReady()
        const choices = [...g.cm.chunks.values()].filter(c => c.cy === 0).map(c => {
          const cue = g.landmarkAt(c)
          if (!cue) return null
          const x = c.group.position.x + cue.x
          const z = c.group.position.z + cue.z
          return { ...cue, x, z, distance: Math.hypot(g._spawn.x - x, g._spawn.z - z) }
        }).filter(Boolean).sort((a,b) => a.distance - b.distance)
        const spot = choices[0]
        if (!spot) return null
        window.fixture = spot
        g.controller.pos.set(spot.x, 0, spot.z)
        g._refreshLamps()
        for (const e of g.enemies) { e.mesh.visible = false; e.active = false }
        g._updateOccluders()
        g._time = 3.7
        g._updateFlicker(0, false)
        g.deferred.captureFrame = 0
        return { ...spot, anchors: choices.length }
      }, { family, seed })
      if (!fixture) {
        samples.push({ family, seed, skipped: 'no eligible anchor' })
        console.log('No anchor', family, seed)
        continue
      }
      for (const scale of [1, 0.5]) {
        const pairs = await page.evaluate(async scale => {
          const g = window.__game
          const { x,z,dx,dz,pattern } = window.fixture
          const gl = g.renderer.getContext()
          g.cm.setRenderDetailProfile(scale === 1 ? 'high' : 'low')
          g.state.sanity = scale === 1 ? 1 : 0.2
          g._applyFX(0)
          g.renderer.setPixelRatio(scale)
          g.deferred.setSize()
          const frames = []
          for (const trial of [false, true]) {
            g.setLandmarks(trial)
            g.deferred.resetAdaptation()
            g.deferred.flashShadow.invalidate()
            g.torchBounce.reset()
            for (let i = 0; i < 24; i++) {
              const side = i < 12 ? -1 : 1
              const t = 1 - Math.abs(2 * (i % 12 / 11) - 1)
              // Keep edge cameras in the footprint of the adjacent solid cell.
              const far = pattern === 8 ? 10 : pattern === 4 ? 2.35 - t : 2.8 - 1.4 * t
              const offset = side * (1.05 - 0.7 * t)
              g.camera.position.set(x - dx * far + dz * offset, 1.56, z - dz * far - dx * offset)
              g.camera.lookAt(x, pattern === 5 ? 1.5 : 0.35, z)
              g._updateCameraMatrices()
              g.state.flashlightOn = side > 0
              g.deferred.lightUniforms.uFlashOn.value = Number(g.state.flashlightOn)
              g._updateTorch(1 / 24)
              g.renderer.info.reset()
              g.deferred.render(g._time)
              if (gl.getError() !== gl.NO_ERROR) throw new Error('Invalid comparison frame')
              const w = gl.drawingBufferWidth
              const h = gl.drawingBufferHeight
              const image = g.renderer.domElement.toDataURL('image/jpeg', 0.9).split(',')[1]
              const pixels = new Uint8Array(w * h * 4)
              gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
              const { calls, triangles } = g.renderer.info.render
              if (!trial) frames.push({ image, pixels, calls, triangles })
              else {
                const before = frames[i]
                let above = 0
                for (let n = 0; n < pixels.length; n += 4) {
                  const ref = before.pixels
                  if (Math.abs(pixels[n] - ref[n]) > 4 || Math.abs(pixels[n+1] - ref[n+1]) > 4 ||
                      Math.abs(pixels[n+2] - ref[n+2]) > 4) above++
                }
                delete before.pixels
                Object.assign(before, { image2: image, fraction: above / (w*h),
                  deltaCalls: calls - before.calls, deltaTriangles: triangles - before.triangles })
              }
            }
          }
          return frames
        }, scale)
        if (pairs.some(p => p.deltaCalls !== 0 || p.deltaTriangles !== 0)) throw new Error('Draw set changed')
        if (fixture.pattern !== 8 && pairs.every(p => p.fraction > 0.5)) throw new Error('Non-localized change in ' + family)
        const result = { family, seed, fixture, scale, sanity: scale === 1 ? 1 : 0.2,
          detail: scale === 1 ? 'high' : 'low', frames: pairs.map(({fraction,deltaCalls,deltaTriangles}) =>
          ({ fraction, deltaCalls, deltaTriangles })) }
        for (const [i, pair] of pairs.entries()) {
          for (const [tag,img] of [['A',pair.image],['B',pair.image2]]) {
            await writeFile(resolve(path, tag + (scale === 1 ? 'full' : 'half') + String(i).padStart(3,'0') + '.jpg'), Buffer.from(img, 'base64'))
          }
        }
        samples.push(result)
        await appendFile(resolve(output,'pairs.jsonl'), JSON.stringify(result) + '\n')
      }
      for (const resolution of ['full', 'half']) {
        const input = tag => ['-framerate','12','-i',resolve(path,tag+resolution+'%03d.jpg')]
        execFileSync('ffmpeg', ['-loglevel','error','-y', ...input('A'), ...input('B'),
          '-filter_complex','[0:v][1:v]hstack=inputs=2,format=yuv420p', '-frames:v','24',
          '-c:v','libx264','-threads','3','-crf','16','-movflags','+faststart',path+'-'+resolution+'.mp4'])
      }
      console.log(family, seed, fixture.anchors)
    }
  }
  return samples
}
