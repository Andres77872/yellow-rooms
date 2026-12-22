import { clusterGrid } from './clusters.js'
import { endpoints, fieldInput } from './field.js'
import { coarser, Device, traceLight } from './tracer.js'

// Follows the reflected light of a level in a context of its own, so that the
// page keeps drawing. The context and its programs do not depend on the level.
// They start before the first one arrives, and wait here for the next.
let device = null
function open() {
  if (device && !device.gl.isContextLost()) return device
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    powerPreference: 'high-performance',
  })
  if (!gl) throw Error('No WebGL 2 in a worker')
  return (device = new Device(gl))
}

// Levels that nobody waits for any more.
const stopped = new Set()
// The preset that the last level asked for, and the one that it got.
let asked, got

// Any failure is an answer too, and the CPU takes over.
async function solve({ job, world, quality, rest }) {
  try {
    const input = fieldInput(world, quality)
    const layers = [endpoints(input, 0), endpoints(input, 1)]
    const grid = clusterGrid(input.lights, input.motions)
    // The next part of a level has no time trial, and looks like the last one.
    if (!rest || asked !== quality) asked = got = quality
    let data
    while (!data) {
      try {
        data = await traceLight(open(), { ...input, quality: got }, layers, grid, {
          rest,
          stopped: () => stopped.has(job),
        })
      } catch (error) {
        const next = error.excess && coarser(got, error.excess)
        if (!next) throw error
        got = next
        device.free()
      }
    }
    self.postMessage({ job, data }, [data.pixels.buffer])
  } catch (error) {
    self.postMessage({ job, error: String(error) })
  } finally {
    device?.free()
    stopped.delete(job)
  }
}

let last = Promise.resolve()
self.onmessage = ({ data }) => {
  if (data.stop) stopped.add(data.stop)
  else last = last.then(() => solve(data))
}

try {
  open()
} catch {
  // The first level tries again, and reports it.
}
self.postMessage({ opened: true })
