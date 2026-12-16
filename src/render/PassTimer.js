export function percentile(sorted, p) {
  if (!sorted.length) return null
  const i = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[i]
}

// Lightweight always-on GPU frame timer (chapter 14 P24): ONE TIME_ELAPSED
// query around the whole frame, resolved a few frames late, for the dynamic
// resolution controller. Queries cannot nest, so the renderer runs it only
// while the per-pass debug timer is off. Without the extension `supported`
// is false and the caller falls back to rAF intervals.
export class FrameGpuTimer {
  constructor(gl) {
    this.gl = gl
    this.ext = gl?.getExtension?.('EXT_disjoint_timer_query_webgl2') ?? null
    this.supported = !!this.ext
    this._pending = []
    this._active = null
  }

  begin() {
    if (!this.supported || this._active) return
    this._active = this.gl.createQuery()
    this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this._active)
  }

  end() {
    if (!this._active) return
    this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
    this._pending.push(this._active)
    this._active = null
  }

  // Newest resolved GPU frame time in ms, or null when nothing (valid)
  // resolved since the last poll — never a substitute value.
  poll() {
    if (!this.supported) return null
    const gl = this.gl
    let out = null
    while (this._pending.length) {
      const q = this._pending[0]
      if (!gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) break
      const disjoint = gl.getParameter(this.ext.GPU_DISJOINT_EXT)
      const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6
      gl.deleteQuery(q)
      this._pending.shift()
      out = disjoint ? null : ms
    }
    while (this._pending.length > 8) gl.deleteQuery(this._pending.shift())
    return out
  }

  // Reacquire the extension on restore. Otherwise every later query
  // fails and poll() returns null for good, freezing dynamic resolution.
  restore() {
    this.ext = this.gl?.getExtension?.('EXT_disjoint_timer_query_webgl2') ?? null
    this.supported = !!this.ext
    this._pending.length = 0
    this._active = null
  }

  dispose() {
    if (!this.supported) return
    if (this._active) {
      try {
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT)
      } catch {
        /* no active query */
      }
      this.gl.deleteQuery(this._active)
      this._active = null
    }
    for (const q of this._pending) this.gl.deleteQuery(q)
    this._pending.length = 0
  }
}
