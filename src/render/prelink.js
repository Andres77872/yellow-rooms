// Three r185's compileAsync schedules an internal material lookup. Teardown
// can invalidate that lookup between polls, throwing outside its promise.
// Submit through compile(), then poll only still-live programs and only when
// the driver supports non-blocking completion. The draw is always authoritative.
export async function prelink(renderer, scene, camera, active, timeout = 750) {
  try {
    if (!active()) return false
    if (typeof renderer.compile !== 'function') {
      // A renderer adapter may implement just the asynchronous interface.
      if (typeof renderer.compileAsync !== 'function') return false
      await renderer.compileAsync(scene, camera)
      return active()
    }
    const deadline = performance.now() + timeout
    const gl = renderer.getContext()
    if (gl.isContextLost()) return false
    const ext = gl.getExtension('KHR_parallel_shader_compile')
    renderer.compile(scene, camera)
    const programs = renderer.info?.programs
    if (!ext || !Array.isArray(programs)) return false
    const pending = new Set(programs)
    while (active() && renderer.info.programs === programs && !gl.isContextLost()) {
      for (const item of pending) {
        // Disposed programs lose their handle. Do not touch a recycled handle
        // or consult properties of a material that has already been torn down.
        if (!item.program || !programs.includes(item)) return false
        if (gl.getProgramParameter(item.program, ext.COMPLETION_STATUS_KHR)) pending.delete(item)
      }
      if (!pending.size) return true
      if (performance.now() >= deadline) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  } catch {
    // A failed optimization can be retried on the first real draw.
  }
  return false
}

// Warm only the active level's own textures. Yield between uploads so input,
// cancellation and loss events can be serviced before the next submission.
export async function uploadSurfaces(renderer, view, active, budgetMs = 5) {
  let start = performance.now()
  for (const texture of view.surfaces.loaded) {
    if (!active() || view.disposed) return
    if (!texture.image) continue
    renderer.initTexture(texture)
    if (performance.now() - start >= budgetMs) {
      if (globalThis.scheduler?.yield) await globalThis.scheduler.yield()
      else await new Promise(resolve => setTimeout(resolve, 0))
      start = performance.now()
    }
  }
}
