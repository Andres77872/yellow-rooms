// Hand programs to the driver without waiting for any of them. It builds them
// in the background, until something reads a uniform or a log of an unfinished
// one and stops the page there. So submit all that a frame needs, then wait
// with prelink() before drawing it. Each job is a mesh and the material that a
// pass draws it in, which may not be its own.
export function submit(renderer, camera, target, jobs) {
  if (renderer.getContext().isContextLost()) return
  // A program belongs to the kind of target it draws into. Bind the buffer that
  // receives the scene, or the first frame builds every program a second time.
  const bound = renderer.getRenderTarget()
  renderer.setRenderTarget(target)
  try {
    for (const [mesh, material] of jobs) {
      const own = mesh.material
      mesh.material = material
      try {
        renderer.compile(mesh, camera)
      } finally {
        mesh.material = own
      }
    }
  } catch {
    // A failed optimization can be retried on the first real draw.
  } finally {
    renderer.setRenderTarget(bound)
  }
}

// Wait for the submitted programs while the page keeps running. Three's own
// compileAsync schedules an internal material lookup. Teardown can invalidate
// that lookup between polls, throwing outside its promise. Poll only programs
// that are still live, and only when the driver reports completion without
// blocking. The deadline is for a driver that never does. The draw is always
// authoritative.
export async function prelink(renderer, active, timeout = 20000) {
  try {
    if (!active()) return false
    const deadline = performance.now() + timeout
    const gl = renderer.getContext()
    if (gl.isContextLost()) return false
    const ext = gl.getExtension('KHR_parallel_shader_compile')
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
