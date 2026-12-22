import { physicalData } from './qualification.js'
import { installPassages } from './passages.js'

// Sector revisits, checkpoints and previews must try the same repairs
// in the same order to reconstruct the same building for a seed.
export const MAX_ATTEMPTS = 4

export function buildWorld(payload, signal) {
  const worker = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
  return submit(worker, payload, signal)
}

function submit(worker, payload, signal) {
  return new Promise((resolve, reject) => {
    const cancel = () => {
      worker.terminate()
      resolve(null)
    }
    if (signal.aborted) return cancel()
    signal.addEventListener('abort', cancel, { once: true })
    function done(data, error) {
      signal.removeEventListener('abort', cancel)
      worker.terminate()
      if (error) reject(Error(error))
      else resolve(data)
    }
    worker.onmessage = ({ data }) => done(data.data, data.error)
    worker.onerror = (e) => done(null, e.message || 'Generator failed')
    try {
      worker.postMessage(payload)
    } catch (error) {
      done(null, error.message)
    }
  })
}

export async function validate(data, signal, tier) {
  // Both states are independent. Split the longer multi-level walks on
  // workstations, retaining one short-lived query worker on modest devices.
  const split = navigator.hardwareConcurrency >= 6 && tier !== 'low'
  const jobs = split ? [[0], [1]] : [[0, 1]]
  const world = physicalData(data)
  if (data.region) {
    const { region, entrance, storeys } = data
    Object.assign(world, { region, entrance, storeys })
  }
  const result = await Promise.all(
    jobs.map((phases) => {
      const worker = new Worker(new URL('./certifyWorker.js', import.meta.url), { type: 'module' })
      return submit(worker, { world, phases }, signal)
    }),
  )
  if (!result.every(Boolean)) return null
  if (data.region) installPassages(data, result[0].links)
  return result.flatMap((job) => job.paths)
}

// One worker follows the light of every level. Its programs can take longer to
// build than to run. So it starts before there is anything to trace, and stays.
let tracer = null
let jobs = 0
const waiting = new Map()

function openTracer() {
  if (tracer) return tracer
  tracer = new Worker(new URL('./render/lighting/traceWorker.js', import.meta.url), { type: 'module' })
  // An answer can cross a change of level on its way. The number tells.
  tracer.onmessage = ({ data }) => waiting.get(data.job)?.(data.data, data.error)
  tracer.onerror = (e) => closeTracer(e.message || 'The tracer failed')
  return tracer
}
function closeTracer(error) {
  tracer?.terminate()
  tracer = null
  for (const done of [...waiting.values()]) done(null, error)
}

function trace(payload, signal) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return resolve(null)
    const worker = openTracer(),
      job = ++jobs
    const cancel = () => {
      worker.postMessage({ stop: job })
      done(null)
    }
    function done(data, error) {
      signal.removeEventListener('abort', cancel)
      waiting.delete(job)
      if (error) reject(Error(error))
      else resolve(data)
    }
    signal.addEventListener('abort', cancel, { once: true })
    waiting.set(job, done)
    worker.postMessage({ job, ...payload })
  })
}

// A GPU that failed twice in a row will not do better in the next level.
let failures = 0
const canTrace = () => failures < 2 && 'OffscreenCanvas' in globalThis

// Resolves when the tracer has handed its programs to the driver, which serves
// whoever comes first and takes seconds for those of the game.
export function warmTracer() {
  if (!canTrace() || tracer) return Promise.resolve()
  const worker = openTracer()
  return new Promise((ready) => {
    for (const event of ['message', 'error']) worker.addEventListener(event, ready, { once: true })
    setTimeout(ready, 1000)
  })
}

// Milliseconds that the tracer stays off the GPU after each strip of work
// while somebody is walking around.
const REST = 12

// The lamps and the reflected light depend on this seed alone. Keep their
// typed arrays with the current Space across a WebGL restore. The existing
// request controller stops the work on rapid swaps.
export async function illuminate(data, signal, quality, renderer, playing = false) {
  const { lights, motions, finishes, bodies, climate, family } = data
  const world = { lights, motions, finishes, bodies, climate, family }
  const { maxTextureSize } = renderer.capabilities
  const makeField = (bake) =>
    submit(
      new Worker(new URL('./render/lighting/fieldWorker.js', import.meta.url), { type: 'module' }),
      { world, quality, maxTextureSize, bake },
      signal,
    )
  if (!canTrace()) return makeField(true)
  const [field, light] = await Promise.all([
    makeField(false),
    trace({ world, quality, rest: playing ? REST : 0 }, signal).catch((error) => {
      console.warn('Solving the reflected light on the CPU', error)
      if (++failures > 1) closeTracer('This GPU cannot trace')
      return null
    }),
  ])
  if (signal.aborted) return null
  if (!light) return makeField(true)
  failures = 0
  return { ...field, light }
}
