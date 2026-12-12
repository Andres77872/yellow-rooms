// All durations and phase offsets are monotonic milliseconds.
let sequence = 0
export function createEntry(level, family, started = performance.now()) {
  return { id: ++sequence, level, family, started, phases: {}, workMs: {}, interrupted: false,
    slices: 0, longestSliceMs: 0, longSlices: [], longSliceCount: 0, mode: 'full' }
}

export function recordSlice(entry, phase, ms) {
  entry.workMs[phase] = (entry.workMs[phase] ?? 0) + ms
  entry.phases[phase] = performance.now() - entry.started
  entry.slices++
  entry.longestSliceMs = Math.max(ms, entry.longestSliceMs)
  if (ms > 50) {
    entry.longSliceCount++
    if (entry.longSlices.length < 64) entry.longSlices.push({ phase, ms })
  }
}

export async function runSteps(entry, phase, steps, { active, yieldTask, budget = 5, now = () => performance.now() }) {
  let start = now()
  try {
    while (active()) {
      const step = steps.next()
      const cost = now() - start
      if (step.done || cost >= budget) {
        recordSlice(entry, phase, cost)
        if (step.done) return step.value
        await yieldTask()
        start = now()
      }
    }
  } finally {
    steps.return?.()
  }
}

export function* uploadArt(renderer, textures) {
  if (!renderer.initTexture) return
  for (const texture of textures) {
    renderer.initTexture(texture)
    yield
  }
}
