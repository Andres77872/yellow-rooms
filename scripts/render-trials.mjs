// Each condition runs in the same isolated WebGL harness. Measurements end
// before the fixed-pose samples. Only this process installs experimental passes.
import { appendFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { CHUNK_WORLD, FLASH_RANGE } from '../src/world/constants.js'

export async function renderTrials(page, output) {
  await page.setViewportSize({ width: 1280, height: 720 })
  await page.evaluate(() => {
    const g = window.__game
    g._running = false
    cancelAnimationFrame(g._raf)
    g.controller.lock = () => {}
    g.renderer.debug.checkShaderErrors = true
    g._applySetting('look', 'semiRealistic')
    g._applySetting('noise', 'off')
    g._applySetting('cameraFx', false)
    g._applySetting('reduceFlicker', true)
  })
  const rows = []
  const repeat = process.env.YR_TIER_CHECK === '1'
  for (const family of repeat ? ['hotel','lattice'] : ['office', 'hotel', 'lattice', 'tower', 'sewer']) {
    const more = family === 'office' || family === 'lattice'
    const conditions = repeat ? ['baseline','range','range','baseline','noAO','noShadow','noFog','noBloom'] :
      ['baseline', 'range', ...(more ? ['noAO','noShadow','noFog','noBloom','noTimers'] : []),
      ...(['hotel','lattice'].includes(family) ? ['lowDetail','fallback','batch'] : []),
      ...[1,0.75,0.5].flatMap(scale => scale === 1 ? ['resolve-1'] : ['baseline-' + scale, 'resolve-' + scale])]
    await page.evaluate(async family => {
      const g = window.__game
      await g.ensureFamilyAssets(family)
      await g.startRun('perf1', family)
      await g.deferred.whenLightingReady()
      g._time = 3.7
      g._updateFlicker(0, false)
      g.state.flashlightOn = true
      g.deferred.lightUniforms.uFlashOn.value = 1
      g.deferred.captureFrame = 0
      const d = g.deferred
      window.reference = { position: g.camera.position.clone(), yaw: g.camera.rotation.y,
        shadow: d._renderFlashShadow, source: d.fxaaQuad.material.fragmentShader,
        modelKinds: g.furnitureModels.geometries.size }
    }, family)
    for (const tier of repeat ? ['low','high','ultra'] : ['high']) {
      if (repeat) await page.evaluate(async tier => {
        const g = window.__game
        g._applySetting('preset', tier)
        await g.deferred.whenLightingReady()
        g.state.flashlightOn = true
        g.deferred.lightUniforms.uFlashOn.value = 1
        const { position } = window.reference
        for (const [i,e] of g.enemies.entries()) {
          e.active = e.mesh.visible = true
          e.pos.set(position.x + i-1, 0, position.z-3-i)
          e.mesh.position.copy(e.pos)
          e.mesh.position.y += e.meshYOffset
        }
        g._updateOccluders()
      }, tier)
      for (const condition of conditions) {
        const row = await page.evaluate(async ({ condition, chunkSize, range, repeat }) => {
          const ref = window.reference
          const g = window.__game
          const d = g.deferred
          const r = g.renderer
          const gl = r.getContext()
          const camera = g.camera
          const raf = () => new Promise(resolve => requestAnimationFrame(resolve))
          const [mode, ratio] = condition.split('-')
          const scale = Number(ratio || 1)
          const save = { aoEnabled: d.aoEnabled, shadowEnabled: d.shadowEnabled,
            volEnabled: d.volEnabled, bloomEnabled: d.bloomEnabled, fxaaEnabled: d.fxaaEnabled }
          const feature = { noAO: 'aoEnabled', noShadow: 'shadowEnabled', noFog: 'volEnabled', noBloom: 'bloomEnabled' }[mode]
          if (feature) d[feature] = false
          d.fxaaEnabled = true
          r.setPixelRatio(scale)
          d.setSize()
          r.setPixelRatio(1) // keep display pixels fixed, resolve from the smaller grade target
          const mat = d.fxaaQuad.material
          if (mode === 'resolve') {
            // One existing sRGB output pass. Limit the high-frequency boost to
            // the input neighborhood, then add one code of static display dither.
            mat.fragmentShader = ref.source.replace('outColor = vec4((lB < lMin || lB > lMax) ? rA : rB, 1.0);',
              'vec3 base = (lB < lMin || lB > lMax) ? rA : rB;\n' +
              'vec3 avg = 0.25 * (rgbNW + rgbNE + rgbSW + rgbSE);\n' +
              'float grain = fract(52.982 * fract(dot(gl_FragCoord.xy,vec2(.06711,.005837)))) - 0.5;\n' +
              'outColor = vec4(clamp(base + 0.24 * (rgbM-avg),min(base,rgbM),max(base,rgbM)) + grain/255.,1.);')
            if (mat.fragmentShader === ref.source) throw Error('Missing FXAA insertion point')
            mat.needsUpdate = true
          }
          if (mode === 'range') d._renderFlashShadow = function () {
            const hidden = []
            const p = camera.position
            for (const c of g.cm.chunks.values()) {
              if (!c.group.visible) continue
              const x = Math.max(0, Math.abs(c.group.position.x + chunkSize / 2 - p.x) - chunkSize / 2)
              const z = Math.max(0, Math.abs(c.group.position.z + chunkSize / 2 - p.z) - chunkSize / 2)
              if (x*x + z*z <= (range + 10)**2) continue
              c.group.visible = false
              hidden.push(c.group)
            }
            try { return ref.shadow.call(d) } finally { for (const group of hidden) group.visible = true }
          }
          if (mode === 'lowDetail') g.cm.setRenderDetailProfile('low')
          if (mode === 'fallback') for (const c of g.cm.chunks.values()) c.refreshFurniture(null)
          // Join identical instanced decoration within two-by-two chunk groups.
          // New bounds are deliberately measured, never applied to a live run.
          const joined = [], hidden = []
          if (mode === 'batch') {
            const bins = new Map()
            g.scene.updateMatrixWorld(true)
            const surfaces = [g.materials.furnitureModel,g.materials.prop,g.materials.doorFrame,
              g.materials.doorLeaf,g.materials.doorHardware,g.materials.doorVeneer]
            for (const c of g.cm.chunks.values()) {
              if (!c.group.visible) continue
              c.group.traverseVisible(o => {
                if (!o.isInstancedMesh || !surfaces.includes(o.material) || !o.count) return
                const key = [o.geometry.id,o.material.id,!!o.instanceColor,o.layers.mask,o.renderOrder,c.cy,
                  Math.floor(c.cx/2),Math.floor(c.cz/2),c.renderDetail].join('/')
                if (!bins.has(key)) bins.set(key, [])
                bins.get(key).push(o)
              })
            }
            const matrix = camera.matrixWorld.clone()
            for (const meshes of bins.values()) {
              if (meshes.length < 2) continue
              const src = meshes[0]
              const n = meshes.reduce((sum,m) => sum+m.count,0)
              const batch = new src.constructor(src.geometry,src.material,n)
              batch.layers.mask = src.layers.mask
              batch.renderOrder = src.renderOrder
              if (src.instanceColor) batch.instanceColor = new src.instanceColor.constructor(new Float32Array(n*3),3)
              let at = 0
              for (const mesh of meshes) {
                if (mesh.instanceColor) batch.instanceColor.array.set(mesh.instanceColor.array.subarray(0,mesh.count*3),at*3)
                for (let i=0;i<mesh.count;i++) {
                  mesh.getMatrixAt(i,matrix)
                  batch.setMatrixAt(at++,matrix.premultiply(mesh.matrixWorld))
                }
                mesh.visible = false
                hidden.push(mesh)
              }
              batch.computeBoundingSphere()
              g.scene.add(batch)
              joined.push(batch)
            }
          }
          const reset = () => {
            g.torchBounce.reset()
            d.flashShadow.invalidate()
            d.resetAdaptation()
          }
          const draw = i => {
            const t = i < 10 ? 0 : (i - 10) / 30
            camera.position.copy(ref.position)
            camera.position.x += Math.sin(4 * t) * 0.45
            camera.rotation.y = ref.yaw + (t < 0.6 ? t * 1.75 : 2 * Math.cos(6*t))
            if (repeat) {
              const e = g.stalker
              e.pos.z = ref.position.z - 3 + t
              e.mesh.position.z = e.pos.z
              g._updateOccluders()
            }
            g._updateCameraMatrices()
            g._updateTorch(1/60)
            r.info.reset()
            d.render(g._time)
          }
          const stats = values => {
            values.sort((a,b) => a-b)
            const q = p => values[Math.ceil(values.length * p) - 1]
            return { count: values.length, p50: q(0.5), p95: q(0.95), max: q(1) }
          }
          reset()
          const start = performance.now()
          draw(0)
          const firstSubmitMs = performance.now() - start
          for (let i=0;i<5;i++) { await raf(); draw(i) }
          g.startMeasurements({ gpu: mode !== 'noTimers' })
          const initial = { ...d.flashShadow.stats }
          const cpu = [], draws = [], triangles = []
          for (let i=0;i<40;i++) {
            await raf()
            const before = performance.now()
            draw(i)
            cpu.push(performance.now() - before)
            draws.push(r.info.render.calls)
            triangles.push(r.info.render.triangles)
            g._measurements.frame(g, before, undefined, true)
          }
          const result = g.stopMeasurements()
          const row = { scale, width: d.gBuffer.width, output: gl.drawingBufferWidth, modelKinds: ref.modelKinds,
            firstSubmitMs, cpu: stats(cpu), draws: stats(draws), triangles: stats(triangles),
            targets: result.memory.targetBytes, buffers: result.buffers.bytes,
            shadowSkips: d.flashShadow.stats.skips - initial.skips, casts: d.flashShadow.stats.renders - initial.renders,
            gpu: result.gpu }
          // Readbacks are a separate replay. Capture exact fingerprints and a
          // spatial contrast proxy on six poses, never pixels in the timed loop.
          reset()
          row.batches = [hidden.length,joined.length]
          row.poses = []
          const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight
          const bytes = new Uint8Array(w*h*4)
          const edges = new Uint8Array(w*h)
          for (const i of [0,11,12,13,24,32]) {
            draw(i)
            gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,bytes)
            if (gl.getError() !== gl.NO_ERROR) throw Error('WebGL failure in '+mode)
            let strong = 0, sum = 0, hash = 2166136261, changedEdges = 0
            for (let j=0;j<bytes.length;j+=4) {
              const edge = Number(j % (4*w) !== 0 && Math.abs(bytes[j+1] - bytes[j-3]) > 32)
              strong += edge
              changedEdges += Number(edges[j/4] !== edge)
              edges[j/4] = edge
              sum += bytes[j+1]
              hash = Math.imul(hash ^ bytes[j], 16777619)
              hash = Math.imul(hash ^ bytes[j+1], 16777619)
              hash = Math.imul(hash ^ bytes[j+2], 16777619)
            }
            row.poses.push({ i, strong, changedEdges: i===12 || i===13 ? changedEdges : null, meanGreen: sum/(w*h), hash: hash >>> 0 })
          }
          for (const batch of joined) { g.scene.remove(batch); batch.dispose() }
          for (const mesh of hidden) mesh.visible = true
          Object.assign(d, save)
          d._renderFlashShadow = ref.shadow
          if (mode === 'resolve') { mat.fragmentShader = ref.source; mat.needsUpdate = true }
          if (mode === 'lowDetail') g.cm.setRenderDetailProfile('high')
          if (mode === 'fallback') for (const c of g.cm.chunks.values()) c.refreshFurniture(g.furnitureModels)
          camera.position.copy(ref.position)
          camera.rotation.y = ref.yaw
          return row
        }, { condition, chunkSize: CHUNK_WORLD, range: FLASH_RANGE, repeat })
        rows.push({ family, tier, condition, ...row })
        await appendFile(resolve(output,'render.jsonl'), JSON.stringify(rows.at(-1)) + '\n')
        console.log(family, tier, condition, row.cpu.p95, row.gpu?.passes.frame?.p95, row.draws.p50)
      }
    }
  }
  return rows
}
