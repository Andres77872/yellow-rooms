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

// The cluster index and reflected-light volume depend on this seed alone.
// Keep their typed arrays with the current Space across a WebGL restore.
// The existing request controller tears down this worker on rapid swaps.
export function illuminate(data, signal, quality, renderer) {
  const worker = new Worker(new URL('./render/lighting/fieldWorker.js', import.meta.url), { type: 'module' })
  const { lights, motions, finishes, bodies, climate, family } = data
  const gl = renderer.getContext()
  return submit(
    worker,
    {
      world: { lights, motions, finishes, bodies, climate, family },
      quality,
      maxTextureSize: renderer.capabilities.maxTextureSize,
      maxVolumeSize: gl.getParameter(gl.MAX_3D_TEXTURE_SIZE),
    },
    signal,
  )
}
