// Read linear HDR, before grading. These fixtures are synthetic, but use the
// real production LightGrid, deferred pass, glass material and GPU textures.
// Run on its own throwaway page. The ground plane isolates cast shadows
// from the meshes, with no indirect, atmospheric or bloom contribution.
import { GRID_W } from '../src/world/lightGrid/gridSpec.js'
import { CHUNK } from '../src/world/constants.js'
import { COLUMN_STANDARD, WALL_WINDOW } from '../src/world/mapTypes.js'

export async function lightingTrial(page, check) {
  const data = await page.evaluate(
    async ({ gridWidth, chunkWidth, windowCode, columnCode }) => {
      const g = window.__game,
        d = g.deferred,
        r = g.renderer,
        gl = r.getContext()
      g._running = false
      cancelAnimationFrame(g._raf)
      g.controller.lock = () => {}
      g._applySetting('preset', 'high')
      g._applySetting('experimentalMaps', true)
      await g.ensureFamilyAssets('poolrooms')
      await g.startRun('perf1', 'poolrooms')
      if (g.state.mapFamily !== 'poolrooms') throw Error('Poolrooms is required for the optical bench')
      await d.whenLightingReady()
      d.captureFrame = 0
      r.debug.checkShaderErrors = true
      const source = [...g.cm.chunks.values()].find((c) => c.renderParts.floor)
      const grid = new g.cm.lightGrid.constructor()
      const Data = source.data.constructor
      // This layout uses 3 m cells, a 3.16 m emitter and the z=18 m window.
      const m = g.materials.carpet.clone()
      m.defines = {}
      m.uniforms.uColor.value.setRGB(0.6, 0.6, 0.6)
      const floor = new source.renderParts.floor.constructor(g.geom.floor, m)
      floor.position.set(21, 0, 21)
      d.scene = new g.scene.constructor()
      d.scene.add(floor)
      // One real instanced window, using the game's current glass geometry and material.
      const pane = [...g.cm.chunks.values()].find((c) => c.renderParts.glass).renderParts.glass.clone()
      const matrix = g.camera.matrix.clone().makeScale(2.8, 1.58, 0.016)
      matrix.setPosition(16.5, 1.69, 18)
      pane.position.set(0, 0, 0)
      pane.matrix.identity()
      pane.matrixWorld.identity()
      pane.count = 1
      pane.setMatrixAt(0, matrix)
      pane.setColorAt(0, m.uniforms.uColor.value.clone().setRGB(0, 0.3, 0.06))
      pane.instanceMatrix.needsUpdate = true
      pane.instanceColor.needsUpdate = true
      pane.frustumCulled = false
      d.scene.add(pane)
      d.bindLightGrid(grid)
      grid.proxyBoxes = (f, boxes) => {
        boxes.push(f.box)
        return 1
      }
      const w = gl.drawingBufferWidth,
        h = gl.drawingBufferHeight
      const pixels = new Float32Array(w * h * 4)
      const at = (x, z, radius = 2, height = 0) => {
        const a = g.camera.position.clone().set(x, height, z).project(g.camera)
        const u = Math.floor(((a.x + 1) * w) / 2),
          v = Math.floor(((a.y + 1) * h) / 2)
        if (u < radius || v < radius || u + radius >= w || v + radius >= h) throw Error('probe outside view')
        let sum = 0
        for (let y = v - radius; y <= v + radius; y++)
          for (let x = u - radius; x <= u + radius; x++) {
            const i = 4 * (y * w + x)
            sum += pixels[i] * 0.2126 + pixels[i + 1] * 0.7152 + pixels[i + 2] * 0.0722
          }
        return sum / (2 * radius + 1) ** 2
      }
      const sample = async ({
        lamp = [5, 5],
        lit = true,
        wall = 'none',
        box = false,
        person = null,
        foe = null,
        reflect = 'off',
        column = false,
        eye = [16.5, 8, 19.5],
        time = 4,
        windowLight = true,
        glass = false,
        partition = false,
        crowd = false,
        rear = false,
        bad = false,
        roughness = 0.16,
      } = {}) => {
        const room = new Data(0, 0, 0, 0)
        room.lamps.push({ lx: lamp[0], lz: lamp[1], lit })
        if (crowd)
          for (const [lx, lz] of [
            [5, 6],
            [4, 6],
            [6, 6],
            [5, 5],
          ])
            room.lamps.push({ lx, lz, lit: true })
        if (wall !== 'none') {
          for (let i = 0; i < chunkWidth; i++)
            room.setH(i, 6, 1, undefined, wall === 'glass' && i >= 3 && i <= 7 ? windowCode : 0)
        }
        pane.visible = glass
        floor.visible = !glass
        if (partition) for (let i = 0; i < chunkWidth; i++) room.setH(i, 7, 1)
        if (column) room.setCol(5, 6, columnCode)
        if (rear)
          room.furniture.push({
            lx: 5,
            lz: 5,
            box: { x0: 15.85, x1: 17.15, z0: 16.8, z1: 17.8, y0: 0, y1: 2.05, t: 0 },
          })
        if (box)
          room.furniture.push({
            lx: 5,
            lz: 6,
            box: { x0: 15.9, x1: 17.1, z0: 19.0, z1: 20.0, y0: 0, y1: glass ? 2.06 : 1.6, t: 0 },
          })
        grid.reset()
        grid.addChunk(room)
        grid.flush()
        m.uniforms.uRoughness.value = roughness
        if (bad) {
          // Exercise the packed bad-tube bit on one known source and sample
          // two distinct, reproducible steps of its flicker.
          grid.lamp[(lamp[0] + gridWidth * lamp[1]) * 4 + 3] |= 128
          d.gridUniforms.uBadStrobe.value.set(2, 0.25)
        }
        d.applyQuality({ ...d.quality, windowLight, reflectionQuality: reflect })
        const u = d.lightUniforms
        for (const k of ['uGI', 'uHemi', 'uRim', 'uFogDensity', 'uFlashOn']) u[k].value = 0
        u.uLampFlicker.value = 1
        d.compositeUniforms.uVolIntensity.value = 0
        d.compositeUniforms.uBloomIntensity.value = 0
        d.compositeUniforms.uBloomWide.value = 0
        d.compositeUniforms.uBloomTail.value = 0
        const caps = new Float32Array(96),
          bounds = new Float32Array(16),
          counts = [0, 0, 0, 0]
        for (const [slot, pos] of [
          [3, person],
          [0, foe],
        ])
          if (pos) {
            caps.set([pos[0], 0.1, pos[1], 0.22, pos[0], 1.45, pos[1], slot], slot * 24)
            counts[slot] = 1
            bounds.set([pos[0], 0.775, pos[1], 0.895], slot * 4)
          }
        d.setOccluders(caps, counts, bounds)
        g.camera.position.set(...eye)
        g.camera.rotation.set(-Math.PI / 2, 0, 0, 'YXZ')
        const glassY = 0.94 + ((3.16 - 0.94) * 1.4) / 8.9
        const glintZ = 18.25
        if (crowd) {
          g.camera.position.set(16.5, 1.7, glintZ - ((25.5 - glintZ) * 1.7) / 3.16)
          g.camera.lookAt(16.5, 0, glintZ)
        }
        if (glass) {
          g.camera.position.set(16.5, 0.94, 19.4)
          g.camera.lookAt(16.5, glassY, 18)
        }
        g._updateCameraMatrices()
        await new Promise((resolve) => requestAnimationFrame(resolve))
        d.resetAdaptation()
        d.render(time)
        r.setRenderTarget(d.sceneRT)
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.FLOAT, pixels)
        r.setRenderTarget(null)
        const err = gl.getError()
        if (err) throw Error('GL ' + err)
        if (crowd) return { centre: at(16.5, glintZ, 1) }
        if (glass) return { centre: at(16.5, 18, 2, glassY), edge: at(16.82, 18, 2, glassY) }
        const samples = {
          centre: at(16.5, 19.5),
          behind: at(16.5, 21),
          left: at(15.4, 21),
          right: at(17.6, 21),
          sill: at(16.5, 18.45),
        }
        // Fixed 10 m scan across the receiver. Keep the ungraded
        // profile for the aperture tests so movement is inspectable.
        const profile = wall === 'glass' ? [] : undefined
        let weightedX = 0,
          sum = 0
        for (let i = 0; i <= 100; i++) {
          const x = 11.5 + 0.1 * i
          const v = at(x, 21, 1)
          profile?.push(v)
          weightedX += x * v
          sum += v
        }
        return { ...samples, sum, centroid: sum > 0 ? weightedX / sum : 0, profile }
      }
      // The virtual image is 7.5 m behind the glass. At a viewing
      // distance of 1.4 m the reflected segment passes through z=19.35.
      const glass = { glass: true, lamp: [5, 8], wall: 'glass', reflect: 'local' }
      const flicker = { lamp: [5, 4], wall: 'glass', bad: true }
      // A fifth lamp makes the reflected source fall outside the three
      // primary furniture shadow slots on High.
      const cluster = { crowd: true, lamp: [5, 8], reflect: 'local' }
      const cases = {
        dark: { lit: false },
        open: {},
        wall: { wall: 'solid' },
        pillar: { column: true },
        opaque: { box: true },
        person: { person: [16.5, 19.5] },
        moved: { person: [18.5, 19.5] },
        foe: { foe: [16.5, 19.5] },
        pane: { lamp: [5, 4], wall: 'glass' },
        plain: { lamp: [5, 4], wall: 'glass', windowLight: false },
        paneOff: { lamp: [5, 4], wall: 'glass', lit: false },
        paneLeft: { lamp: [4, 4], wall: 'glass' },
        paneRight: { lamp: [6, 4], wall: 'glass' },
        panePerson: { lamp: [5, 4], wall: 'glass', person: [16.5, 19.5] },
        paneBox: { lamp: [5, 4], wall: 'glass', box: true },
        mirrorOff: { lamp: [5, 6] },
        mirror: { lamp: [5, 6], reflect: 'local' },
        mirrorBox: { lamp: [5, 6], reflect: 'local', box: true },
        mirrorDark: { lamp: [5, 6], reflect: 'local', lit: false },
        glass,
        glassOff: { ...glass, reflect: 'off' },
        glassHigh: { ...glass, reflect: 'high' },
        glassWall: { ...glass, partition: true },
        glassWallOff: { ...glass, partition: true, reflect: 'off' },
        glassBox: { ...glass, box: true },
        glassPerson: { ...glass, person: [16.5, 19.35] },
        glassFoe: { ...glass, foe: [16.5, 19.35] },
        glassMoved: { ...glass, person: [17.5, 19.35] },
        glassDark: { ...glass, lit: false },
        glassLeft: { ...glass, lamp: [4, 8] },
        glassRear: { ...glass, lamp: [5, 4], reflect: 'off' },
        glassRearOff: { ...glass, lamp: [5, 4], lit: false, reflect: 'off' },
        glassRearBox: { ...glass, lamp: [5, 4], reflect: 'off', rear: true },
        glassRearFoe: { ...glass, lamp: [5, 4], reflect: 'off', foe: [16.5, 17.7] },
        cluster,
        clusterOff: { ...cluster, reflect: 'off' },
        clusterBox: { ...cluster, box: true },
        clusterBoxOff: { ...cluster, box: true, reflect: 'off' },
        clusterPerson: { ...cluster, person: [16.5, 19.55] },
        clusterPersonOff: { ...cluster, person: [16.5, 19.55], reflect: 'off' },
        clusterDark: { ...cluster, lit: false },
        clusterDarkOff: { ...cluster, lit: false, reflect: 'off' },
        matte: { lamp: [5, 6], reflect: 'local', roughness: 0.75 },
        matteOff: { lamp: [5, 6], reflect: 'off', roughness: 0.75 },
        bright: { ...flicker, time: 2 },
        dim: { ...flicker, time: 3 },
        glassBright: { ...flicker, glass: true, time: 2 },
        glassDim: { ...flicker, glass: true, time: 3 },
      }
      const result = {}
      for (const [k, v] of Object.entries(cases)) result[k] = await sample(v)
      return result
    },
    { gridWidth: GRID_W, chunkWidth: CHUNK, windowCode: WALL_WINDOW, columnCode: COLUMN_STANDARD }
  )
  const near = (a, b, epsilon = 0.002) => Math.abs(a - b) < epsilon
  const f = data
  check(
    f.open.behind > 0.008 && f.pane.behind > f.plain.behind * 3,
    'a visible lamp illuminates the floor through a real aperture'
  )
  for (const key of ['dark', 'wall', 'pillar', 'opaque', 'person', 'foe', 'paneOff', 'paneBox']) {
    check(f[key].behind < 0.0005, 'direct light stops at ' + key)
  }
  check(
    near(f.moved.behind, f.open.behind) && f.panePerson.behind < 0.8 * f.pane.behind,
    'player movement changes the projected shadow'
  )
  check(f.paneRight.centroid - f.paneLeft.centroid > 4, 'moving the lamp by 6 m moves transmitted light by over 4 m')
  check(
    f.mirror.centre - f.mirrorOff.centre > 0.05 && f.mirrorDark.centre < 0.001 && f.mirrorBox.centre < 0.001,
    'local fixture image requires an unblocked lit fixture'
  )
  check(near(f.matte.centre, f.matteOff.centre), 'matte surfaces do not acquire a mirror image')
  const empty = f.glassOff.centre
  check(
    f.glass.centre - empty > 0.08 && near(f.glassHigh.centre, f.glass.centre) && near(f.glass.edge, f.glassOff.edge),
    'glass reflects a real panel with finite width'
  )
  for (const key of ['glassWall', 'glassWallOff', 'glassBox', 'glassPerson', 'glassFoe', 'glassDark', 'glassLeft']) {
    check(near(f[key].centre, empty), 'no phantom reflection in ' + key)
  }
  check(near(f.glassMoved.centre, f.glass.centre), 'the glass image returns when the player moves aside')
  check(
    f.glassRear.centre > empty * 2 &&
      ['glassRearOff', 'glassRearBox', 'glassRearFoe'].every((key) => near(f[key].centre, empty)),
    'light scattered on glass requires a visible lamp behind it'
  )
  const delta = (key) => f[key].centre - f[key + 'Off'].centre
  check(
    delta('cluster') > 0.1 &&
      near(delta('clusterBox'), 0) &&
      near(delta('clusterDark'), 0) &&
      delta('clusterPerson') < 0.85 * delta('cluster'),
    'a distant reflection in a five-light room respects blockers without darkening the diffuse term'
  )
  const floorRatio = f.dim.behind / f.bright.behind
  const glassRatio = (f.glassDim.centre - empty) / (f.glassBright.centre - empty)
  check(floorRatio < 0.75 && near(floorRatio, glassRatio, 0.02), 'transmitted light and glass follow the same flicker')
  return data
}
