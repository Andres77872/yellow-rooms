import { Color, Vector3 } from 'three'
import { clusterGrid } from './clusters.js'
import { photography } from './profiles.js'
import { placeProbes, ROW, rows, sections } from './probes.js'
import { modulation } from './rig.js'
import {
  bounceFragment,
  directFragment,
  gatherFragment,
  packFragment,
  quadVertex,
  scanFragment,
  TARGETS,
  wallFragment,
} from './tracerShaders.js'
import { traceScene } from './traceScene.js'

// Patches that hold the light of the walls, and rays that leave each probe.
const patchBudget = { low: 120e3, medium: 220e3, high: 400e3, ultra: 600e3, cinematic: 800e3 }
const probeRays = { low: 128, medium: 128, high: 192, ultra: 192, cinematic: 256 }
// Many cheap bounces carry the light around pale rooms. The last ones use more
// rays, to leave less noise. A probe averages hundreds of patches anyway.
const bounces = [[4, 1], ...Array(13).fill([2, 1]), [4, 1], [4, 1], [8, 1], [16, 0.6]]
const bounceRays = bounces.reduce((n, [rays]) => n + rays, 0)
// Share of a lamp that gets through its grille, blades or ripples on average.
const cookies = [1, 0.76, 0.87, 1.1, 0.77, 0.8, 0.87]
// Same for a sky full of clouds. See cloudShade.
const cloudCover = 0.52

// Radii of a lamp that its light travels in the traced solution. In a large
// hall a tenth of the light comes from lamps more than three radii away.
const FARTHER = 5

// A probe sends its rays in groups. One long loop per pixel would leave most
// of the GPU waiting for memory.
const GROUP = 64

// Milliseconds of GPU work per strip: while a level loads, and while the
// player walks through another one.
const STRIP = 14
const GENTLE = 3.5
// Milliseconds of GPU work that a level is worth. A slow GPU solves it on a
// coarser grid instead, and gives up only if none is coarse enough.
const PATIENCE = 3000
// Milliseconds for a compiler that never seems to finish.
const COMPILE = 5000
// The page and other programs use the GPU too. Milliseconds to put up with it,
// not counting the rests.
const LIMIT = 9000

// From the finest down. Each preset takes seven tenths of the work of the one
// before. Finds the first that takes this many times less, if there is one.
const presets = ['cinematic', 'ultra', 'high', 'medium', 'low']
export function coarser(quality, excess) {
  const steps = Math.max(1, Math.ceil(Math.log(excess) / Math.log(1 / 0.7)))
  return presets[presets.indexOf(quality) + steps]
}

const wait = (ms) => new Promise((done) => setTimeout(done, ms))
// Lets the messages in. A timeout would sleep for four milliseconds.
const { port1, port2 } = new MessageChannel()
const breathe = () =>
  new Promise((done) => {
    port1.onmessage = done
    port2.postMessage(0)
  })

function lampTable(world, layers, gain) {
  const table = new Float32Array(32 * Math.max(1, world.lights.length))
  const tint = new Color()
  for (const [i, l] of world.lights.entries()) {
    tint.set(l.color)
    const half = 0.5 * (l.span ?? 0),
      heading = l.heading ?? 0
    for (let stop = 0; stop < 2; stop++) {
      const { positions, directions } = layers[stop]
      const live = !l.circuit || l.circuit === stop + 1
      const energy = live ? l.power * gain * (l.sensor ? 0.25 : l.follow ? 0.18 : 1) : 0
      const k = energy * modulation(l, 0, stop, true, true) * cookies[l.pattern ?? 0]
      table.set(
        [
          ...positions[i],
          l.radius,
          ...tint.toArray().map((c) => c * k),
          l.down ?? 0,
          Math.cos(heading) * half,
          0,
          Math.sin(heading) * half,
          l.size ?? 0.09,
          ...(directions[i] ?? [0, -1, 0]),
          directions[i] ? (l.cutoff ?? -1) : l.follow ? 0.99 : -1,
        ],
        32 * i + 16 * stop,
      )
    }
  }
  return table
}

// Light that enters from outside. Without a sun or clouds there is no sky,
// only the dark beyond the walls.
function daylight({ climate, family }) {
  const [floor, , skylight] = photography[family].radiometry
  const [clouds = 0, cover = 0] = climate.weather ?? []
  const tone = (hex, k) => new Color(hex).multiplyScalar(k).toArray()
  const open = climate.intensity * (floor + skylight),
    visible = Number(clouds > 0)
  const [skyUp, skyDown] = climate.sun
    ? [tone(climate.ambient, open), tone(climate.bounce, open * 0.48)]
    : [tone(climate.sky, visible), tone(climate.horizon ?? climate.fog, visible)]
  return {
    sun: tone(climate.sun ?? 0, climate.sun ? (climate.sunPower ?? 1) * (1 - cover * cloudCover) : 0),
    sunDir: new Vector3(...(climate.direction ?? [1, 2, -1])).normalize().toArray(),
    sunDisk: climate.sunDisk ?? 0.006,
    skyUp,
    skyDown,
  }
}

// A context and the programs of the tracer. They do not depend on the level.
export class Device {
  constructor(gl) {
    this.gl = gl
    this.frame = gl.createFramebuffer()
    this.images = []
    this.probe = new Uint32Array(4)
    this.lag = this.deadline = Infinity
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
    gl.disable(gl.BLEND)
    gl.disable(gl.DEPTH_TEST)
    gl.enable(gl.SCISSOR_TEST)
    this.compiling = this.compile({
      direct: directFragment,
      bounce: bounceFragment,
      scan: scanFragment,
      gather: gatherFragment,
      pack: packFragment,
      walls: wallFragment,
    })
    // An early failure must not surface before anyone waits for it.
    this.compiling.catch(() => {})
  }
  // Rest is how many milliseconds to stay away from the GPU after each strip.
  start(programs, rest, stopped) {
    // A level that was stopped halfway may leave a mask behind.
    this.gl.colorMask(true, true, true, true)
    this.rest = rest
    this.stopped = stopped
    this.since = performance.now()
    this.deadline = this.since + LIMIT
    this.queued = 0
    for (const program of Object.values(programs))
      Object.assign(program, { rows: 1, goal: rest ? GENTLE : STRIP, whole: Infinity })
  }
  texture(data, width, height) {
    const gl = this.gl
    const image = gl.createTexture()
    this.images.push(image)
    gl.bindTexture(gl.TEXTURE_2D, image)
    for (const side of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.NEAREST)
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, side, gl.CLAMP_TO_EDGE)
    const [inside, format, type] =
      data instanceof Float32Array
        ? [gl.RGBA32F, gl.RGBA, gl.FLOAT]
        : data
          ? [gl.R32UI, gl.RED_INTEGER, gl.UNSIGNED_INT]
          : [gl.RGBA32UI, gl.RGBA_INTEGER, gl.UNSIGNED_INT]
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, width, height, 0, format, type, data)
    return { image, width, height }
  }
  // Between levels only the programs stay.
  free() {
    for (const image of this.images) this.gl.deleteTexture(image)
    this.images = []
  }
  // A table that shaders read by index.
  table(data) {
    return this.texture(data, ROW, data.length / (data instanceof Float32Array ? 4 : 1) / ROW)
  }
  list(numbers) {
    const padded = new Uint32Array(ROW * rows(numbers.length))
    padded.set(numbers)
    return this.table(padded)
  }
  // A result is up to three textures of packed integers.
  target(texels, count = 1) {
    return Array.from({ length: count }, () => this.texture(null, ROW, rows(texels)))
  }
  async compile(sources) {
    const gl = this.gl
    const parallel = gl.getExtension('KHR_parallel_shader_compile')
    const programs = Object.entries(sources).map(([name, text]) => {
      const program = gl.createProgram()
      for (const [type, source] of [
        [gl.VERTEX_SHADER, quadVertex],
        [gl.FRAGMENT_SHADER, text],
      ]) {
        const shader = gl.createShader(type)
        gl.shaderSource(shader, source)
        gl.compileShader(shader)
        gl.attachShader(program, shader)
      }
      gl.linkProgram(program)
      return [name, program]
    })
    const ready = ([, p]) => gl.isContextLost() || gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)
    while (parallel && !programs.every(ready)) {
      if (performance.now() > this.deadline) throw Error('The compiler is too slow')
      await wait(4)
    }
    return Object.fromEntries(
      programs.map(([name, program]) => {
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
          const notes = (gl.getAttachedShaders(program) ?? []).map((s) => gl.getShaderInfoLog(s))
          throw Error(`${name}: ${[...notes, gl.getProgramInfoLog(program)].join('\n').slice(0, 1200)}`)
        }
        const uniforms = []
        for (let i = 0; i < gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS); i++) {
          const { name: key, type } = gl.getActiveUniform(program, i)
          uniforms.push({ key: key.replace('[0]', ''), type, place: gl.getUniformLocation(program, key) })
        }
        return [name, { program, uniforms }]
      }),
    )
  }
  use({ program, uniforms }, values) {
    const gl = this.gl
    gl.useProgram(program)
    let unit = 0
    for (const { key, type, place } of uniforms) {
      const v = values[key]
      if (v?.image) {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, v.image)
        gl.uniform1i(place, unit++)
      } else if (type === gl.INT) gl.uniform1i(place, v)
      else if (type === gl.FLOAT) gl.uniform1f(place, v)
      else if (type === gl.FLOAT_VEC3) gl.uniform3fv(place, v)
      else if (type === gl.FLOAT_VEC4) gl.uniform4fv(place, v)
      else throw Error('No value for ' + key)
    }
  }
  bind(target) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame)
    for (let i = 0; i < 3; i++)
      gl.framebufferTexture2D(
        gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, target[i]?.image ?? null, 0,
      )
    gl.drawBuffers(target.map((_, i) => gl.COLOR_ATTACHMENT0 + i))
    gl.viewport(0, 0, ROW, target[0].height)
  }
  // Waits for the GPU. A fence would only be seen from another task. Returns
  // the time since the last wait, without what a wait costs by itself.
  settle() {
    const gl = this.gl
    gl.readBuffer(gl.COLOR_ATTACHMENT0)
    gl.readPixels(0, 0, 1, 1, gl.RGBA_INTEGER, gl.UNSIGNED_INT, this.probe)
    if (gl.isContextLost()) throw Error('The context was lost')
    const now = performance.now()
    const time = now - this.since
    this.since = now
    this.queued = 0
    return Math.max(0.05, Number.isFinite(this.lag) ? time - this.lag : time)
  }
  // Many drivers finish compiling at the first draw. Do it with one row, and
  // then time an empty wait.
  warm(program, target, values) {
    program.used = true
    this.draw(program, target, values, 0, 1)
    this.settle()
    const { since } = this
    this.settle()
    this.lag = Math.min(this.lag, this.since - since)
  }
  draw(program, target, values, y, n) {
    const gl = this.gl
    this.bind(target)
    this.use(program, values)
    gl.scissor(0, y, ROW, n)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  // Draws in strips, so that the page gets the GPU back every few
  // milliseconds. The caller may look at each of them and end the pass.
  async sweep(program, target, values, enough) {
    const { height } = target[0]
    if (!program.used) this.warm(program, target, values)
    let last
    for (let y = 0; y < height; ) {
      const n = Math.min(program.rows, height - y)
      this.draw(program, target, values, y, n)
      y += n
      // Several short passes can share one wait.
      if (n === height && program.whole * ++this.queued < program.goal) continue
      const passes = Math.max(1, this.queued)
      const time = this.settle() / passes
      if (this.since > this.deadline) throw Error('The GPU is busy')
      if (enough?.(time / n, time > 0.7 * program.goal)) return
      if (n === height) program.whole = time
      // The last strip of a pass can be a short one, and says little.
      if (n === program.rows || n === height) {
        // Another program may keep us waiting, and even one pixel takes as long
        // as its own chain of rays. When a single row is over the goal, or
        // fewer rows did not help, let the strips last longer and hold more.
        // Otherwise most of the GPU would sit idle.
        const least = n === 1 || (last && n < last.n && time > 0.75 * last.time)
        if (least) program.goal = Math.min(150, Math.max(program.goal, time * (this.rest ? 1.3 : 2)))
        last = { n, time }
        program.rows = Math.max(1, Math.round(n * Math.max(0.5, Math.min(4, program.goal / time))))
      }
      if (this.rest) {
        const { since } = this
        await wait(this.rest)
        // The frames of the page go first. They must not count as ours, and a
        // hidden page rests for much longer.
        this.settle()
        this.deadline += this.since - since
      } else await breathe()
      if (this.stopped()) throw Error('Stopped')
    }
  }
  read(target, index) {
    const gl = this.gl
    const { height } = target[0]
    const into = new Uint32Array(4 * ROW * height)
    this.bind(target)
    gl.readBuffer(gl.COLOR_ATTACHMENT0 + index)
    gl.readPixels(0, 0, ROW, height, gl.RGBA_INTEGER, gl.UNSIGNED_INT, into)
    return into
  }
  clear(target) {
    const gl = this.gl
    this.bind(target)
    gl.scissor(0, 0, ROW, target[0].height)
    for (let i = 0; i < target.length; i++) gl.clearBufferuiv(gl.COLOR, i, [0, 0, 0, 0])
  }
}

// Follows the light of a level through its walls and leaves the result in the
// texture that the surfaces read. Rejects when this GPU cannot do it in time.
export async function traceLight(device, world, layers, grid, { rest = 0, stopped = () => false } = {}) {
  const began = performance.now()
  const { gl } = device
  const { quality } = world
  const plan = placeProbes(layers, quality)
  const lamps = lampTable(world, layers, photography[world.family].radiometry[3])
  const scene = traceScene(world, layers, patchBudget[quality] ?? patchBudget.high)
  const still = !scene.moving && lamps.every((x, i) => x === lamps[i ^ 16])
  const layout = sections(plan, still ? 1 : 2)
  if (Math.max(layout.height, rows(scene.patches), scene.tris.length / 4 / ROW) > gl.getParameter(gl.MAX_TEXTURE_SIZE))
    throw Error('The level does not fit in a texture')
  const [fine, coarse] = plan.levels
  const wide = world.lights.map((l) => ({ ...l, radius: FARTHER * l.radius }))
  const far = clusterGrid(wide, world.motions, 5.2)
  const common = {
    nodes: device.table(scene.nodes),
    tris: device.table(scene.tris),
    quads: device.table(scene.quads),
    owner: device.table(scene.owner),
    cellTable: device.texture(grid.indices, grid.width, grid.indices.length / grid.width),
    lamps: device.texture(lamps, 4, lamps.length / 16),
    cellBase: [...grid.origin, 1 / grid.step],
    cellExtent: grid.size,
    farTable: device.texture(far.indices, far.width, far.indices.length / far.width),
    farBase: [...far.origin, 1 / far.step],
    farExtent: far.size,
    farther: FARTHER ** 2,
    ...daylight(world),
    stops: 2,
    tries: 3,
    sides: 8,
    looks: 32,
    bricks: device.list(plan.bricks),
    probeOrigin: [...fine.origin, ...coarse.origin],
    probeStep: [...fine.step, ...coarse.step],
    coarse: 8 * coarse.first,
  }
  device.deadline = performance.now() + COMPILE
  const programs = await device.compiling
  const prepared = performance.now()
  if (stopped()) throw Error('Stopped')
  device.start(programs, rest, stopped)

  const direct = device.target(scene.patches)
  const glow = [device.target(scene.patches), device.target(scene.patches)]
  const onPatches = { ...common, count: scene.patches, direct: direct[0] }

  // The work of a level in rays of a bounce, by what the passes took in the 17
  // worlds: for each patch, each probe, the probes in the light and the cells
  // with walls. It is right to within a third.
  let rays = probeRays[quality] ?? probeRays.high,
    ray = 0
  const work = (lit, cut) =>
    scene.patches * (40 + bounceRays) + plan.count * 30 + lit * (0.9 * rays + 90) + cut * 12 * TARGETS
  if (!rest) {
    // How long does a ray take? Try a bounce without any light. Short strips
    // mostly wait, and other programs hold up some of the long ones.
    const trial = { ...onPatches, glow: glow[1][0], rays: 8, offset: 0, blend: 1 }
    const times = []
    await device.sweep(programs.bounce, glow[0], trial, (row, grown) => grown && times.push(row) > 4)
    if (times.length > 4) ray = times.sort((a, b) => a - b)[2] / (trial.rays * ROW)
    const excess = (ray * work(0.85 * plan.count, 0.35 * plan.count)) / PATIENCE
    if (excess > 1) throw Object.assign(Error('This GPU is too slow'), { excess })
  }

  await device.sweep(programs.direct, direct, { ...onPatches, samples: 4, picks: 16 })
  device.clear(glow[0])
  let side = 0,
    offset = 0
  for (const [count, blend] of bounces) {
    const values = { ...onPatches, glow: glow[side][0], rays: count, offset, blend }
    await device.sweep(programs.bounce, glow[1 - side], values)
    side = 1 - side
    offset += count
  }

  const onProbes = { ...common, glow: glow[side][0] }
  const found = device.target(plan.count)
  const all = Uint32Array.from({ length: plan.count }, (_, i) => i)
  await device.sweep(programs.scan, found, { ...onProbes, count: plan.count, order: device.list(all) })
  const seen = device.read(found, 0)
  const lit = all.filter((i) => seen[4 * i] & 2),
    cut = all.filter((i) => seen[4 * i] & 4)
  while (rays > GROUP && ray * work(lit.length, cut.length) > PATIENCE) rays -= GROUP

  const onLit = { ...onProbes, count: lit.length, order: device.list(lit), rays: GROUP, total: rays }
  const sums = [device.target(lit.length, 3), device.target(lit.length, 3)]
  const named = ([sum0, sum1, sum2]) => ({ sum0, sum1, sum2 })
  const groups = rays / GROUP
  for (let i = 0; i < groups; i++)
    await device.sweep(programs.gather, sums[i & 1], { ...onLit, ...named(sums[1 - (i & 1)]), offset: i })
  const light = device.target(lit.length, 2)
  const skyRays = world.climate.sun ? 48 : 0
  await device.sweep(programs.pack, light, { ...onLit, ...named(sums[(groups - 1) & 1]), skyRays, picks: 128 })
  const walls = device.target(cut.length, 2)
  const onCut = { ...onProbes, count: cut.length, order: device.list(cut), points: TARGETS }
  // The last word of the rules belongs to the last four corners.
  if (rest) {
    await device.sweep(programs.walls, walls, { ...onCut, firstCorner: 0, endCorner: 4 })
    gl.colorMask(false, false, false, true)
    await device.sweep(programs.walls, walls, { ...onCut, firstCorner: 4, endCorner: 8 })
    gl.colorMask(true, true, true, true)
  } else await device.sweep(programs.walls, walls, { ...onCut, firstCorner: 0, endCorner: 8 })

  // Back from the lists to the places where surfaces look.
  const pixels = new Uint32Array(4 * ROW * layout.height)
  pixels.set(plan.index)
  const spread = (target, image, list, first) => {
    const from = device.read(target, image)
    for (let k = 0; k < list.length; k++) {
      const to = 4 * (first + list[k])
      for (let c = 0; c < 4; c++) pixels[to + c] = from[4 * k + c]
    }
  }
  for (let stop = 0; stop < (still ? 1 : 2); stop++) {
    spread(light, stop, lit, layout.light[stop])
    for (let i = 0; i < plan.count; i++)
      if ((seen[4 * i] & 3) === 1) pixels[4 * (layout.light[stop] + i) + 3] = 1 << 30
  }
  for (let i = 0; i < 2; i++) spread(walls, i, cut, layout.walls[i])
  if (gl.isContextLost()) throw Error('The context was lost')
  // A target that this GPU cannot draw into leaves the level black.
  const flaw = gl.getError()
  if (flaw) throw Error('WebGL error ' + flaw)
  return {
    pixels,
    height: layout.height,
    levels: plan.levels,
    texel: [...layout.light, ...layout.walls],
    count: plan.count,
    traced: true,
    stats: {
      quality,
      patches: scene.patches,
      lit: lit.length,
      cut: cut.length,
      rays,
      prepare: prepared - began,
      total: performance.now() - began,
    },
  }
}
