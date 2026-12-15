import * as THREE from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { DEPTH_PX, FS_VERT, SAMPLER_PRECISION, glslFloat } from '../shaders/common.js'

// Both modes reconstruct the lighting texture consumed by the optional
// deferred lighting variant. Each worker frame owns the
// albedo, world normal, depth and camera from its dispatch. Keep the sky,
// entities, lamps and unobserved surfaces on their raster lighting.
export const SNAPSHOT_SLOTS = 3
// Floor for albedo demodulation (dark albedo would amplify noise).
const ALBEDO_FLOOR = 0.03
// History weight of a new traced frame: independent (the tracer reset since
// the last one) vs a continuation of the same accumulation (camera still:
// the new frame contains the old one's samples, so it dominates).
export const ALPHA_FRESH = 0.2
export const ALPHA_CONTINUED = 0.6
// A-trous iterations for a traced frame with few samples per pixel; one
// fewer at each of FILTER_SAMPLE_STEPS (noise falls as 1 / sqrt(spp)), so a
// still view sheds the filter as it accumulates and a converged one keeps
// every contact shadow sharp.
export const FILTER_ITERATIONS = 3
export const FILTER_SAMPLE_STEPS = [32, 128, 512]

// A-trous iterations for a traced frame of `samples` samples per pixel.
export function filterIterations(samples) {
  let n = FILTER_ITERATIONS
  for (const step of FILTER_SAMPLE_STEPS) if (samples >= step) n--
  return Math.max(0, n)
}

const GUIDE = /* glsl */ `
  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
  float normalWeight(vec3 n, vec3 encoded){
    return smoothstep(0.75, 0.97, dot(n, encoded * 2.0 - 1.0));
  }
`

const SNAPSHOT_FRAG = /* glsl */ `
  precision highp float;
  precision highp int;
  layout(location=0) out vec4 outColor;
  layout(location=1) out vec4 outGuide;
  uniform sampler2D tNormal;
  uniform mat4 uCamToWorld;
  uniform sampler2D tDepth;
  uniform sampler2D tColor;
  uniform sampler2D tMaterial;
  uniform mat4 uProjInverse;
  uniform vec2 uTraceSize;
  ${DEPTH_PX}
  void main(){
    ivec2 fs = textureSize(tDepth, 0);
    vec2 t = floor(gl_FragCoord.xy);
    vec2 scale = vec2(fs) / uTraceSize;
    ivec2 px = clamp(ivec2((t + 0.5) * scale), ivec2(0), fs - 1);
    float d = texelFetch(tDepth, px, 0).x;
    vec4 c = texelFetch(tColor, px, 0);
    outGuide = vec4(0.0);
    // Sky, emissives and entities never take traced light.
    if (d >= 1.0 || texelFetch(tMaterial, px, 0).a != 0.0) { outColor = vec4(0.0, 0.0, 0.0, -1.0); return; }
    vec3 N = normalize(mat3(uCamToWorld) * (texelFetch(tNormal, px, 0).xyz * 2.0 - 1.0));
    outGuide = vec4(N * 0.5 + 0.5, 1.0);
    // The tracer's radiance averages its jittered rays over the whole trace
    // pixel, so demodulate by the albedo averaged over the same footprint
    // (a stratified 4 x 4 grid of G-buffer pixels). The centre texel alone
    // turns texture detail into speckle that never converges.
    vec3 sum = vec3(0.0);
    float n = 0.0;
    for (int j = 0; j < 4; j++) {
      for (int i = 0; i < 4; i++) {
        vec2 f = (vec2(float(i), float(j)) + 0.5) * 0.25;
        ivec2 q = clamp(ivec2((t + f) * scale), ivec2(0), fs - 1);
        if (texelFetch(tDepth, q, 0).x >= 1.0) continue;
        vec4 s = texelFetch(tColor, q, 0);
        if (texelFetch(tMaterial, q, 0).a != 0.0) continue;
        sum += s.rgb;
        n += 1.0;
      }
    }
    outColor = vec4(n > 0.0 ? sum / n : c.rgb, length(viewPosPx(px, fs)));
  }
`

const DEMODULATE_FRAG = /* glsl */ `
  precision highp float;
  precision highp int;
  out vec4 outColor;
  uniform sampler2D tTrace;
  uniform sampler2D tSnap;
  void main(){
    ivec2 t = ivec2(gl_FragCoord.xy);
    ivec2 ts = textureSize(tSnap, 0);
    vec4 s = texelFetch(tSnap, t, 0);
    if (s.a <= 0.0) { outColor = vec4(0.0, 0.0, 0.0, -1.0); return; }
    // Traced rows are stored top-down.
    vec3 rad = texelFetch(tTrace, ivec2(t.x, ts.y - 1 - t.y), 0).rgb;
    if (any(isnan(rad)) || any(isinf(rad))) {
      outColor = vec4(0.0, 0.0, 0.0, -1.0);
      return;
    }
    outColor = vec4(clamp(rad / max(s.rgb, vec3(${glslFloat(ALBEDO_FLOOR)})), 0.0, 65504.0), s.a);
  }
`

const ATROUS_FRAG = /* glsl */ `
  precision highp float;
  precision highp int;
  out vec4 outColor;
  uniform sampler2D tIn;
  uniform int uStep;
  uniform sampler2D tGuide;
  ${GUIDE}
  void main(){
    ivec2 t = ivec2(gl_FragCoord.xy);
    ivec2 ts = textureSize(tIn, 0);
    vec4 c = texelFetch(tIn, t, 0);
    if (c.a <= 0.0) { outColor = c; return; }
    const float K[3] = float[3](0.375, 0.25, 0.0625);
    // Distance tolerance grows with the stride: a grazing floor changes
    // distance steadily across texels without being an edge.
    float tol = 0.02 * float(uStep);
    vec3 N = texelFetch(tGuide, t, 0).rgb * 2.0 - 1.0;
    // Bootstrap with a geometry-only pass. Later strides stop at light
    // boundaries, using local variance after the worst noise has gone.
    float center = dot(c.rgb, LUMA);
    float sigma = 0.0;
    if (uStep > 1) {
      vec3 moments = vec3(0.0);
      for (int j = -1; j <= 1; j++) {
        for (int i = -1; i <= 1; i++) {
          ivec2 q = clamp(t + ivec2(i, j), ivec2(0), ts - 1);
          vec4 s = texelFetch(tIn, q, 0);
          if (abs(s.a - c.a) > tol * c.a) continue;
          float l = dot(s.rgb, LUMA);
          moments += vec3(l, l*l, 1.0) * normalWeight(N, texelFetch(tGuide, q, 0).rgb);
        }
      }
      vec2 m = moments.xy / max(moments.z, 1e-5);
      sigma = 3.0 * sqrt(max(0.0, m.y - m.x*m.x)) + 0.1 * center + 0.02;
    }
    vec3 sum = vec3(0.0);
    float ws = 0.0;
    for (int j = -2; j <= 2; j++) {
      for (int i = -2; i <= 2; i++) {
        ivec2 q = t + ivec2(i, j) * uStep;
        if (any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, ts))) continue;
        vec4 s = texelFetch(tIn, q, 0);
        if (s.a <= 0.0) continue;
        float rel = abs(s.a - c.a) / c.a;
        float w = K[abs(i)] * K[abs(j)] * (1.0 - smoothstep(0.5 * tol, tol, rel));
        w *= normalWeight(N, texelFetch(tGuide, q, 0).rgb);
        if (uStep > 1) w *= exp(-abs(dot(s.rgb, LUMA) - center) / sigma);
        sum += s.rgb * w;
        ws += w;
      }
    }
    outColor = vec4(ws > 1e-5 ? sum / ws : c.rgb, c.a);
  }
`

const ACCUMULATE_FRAG = /* glsl */ `
  precision highp float;
  precision highp int;
  layout(location=0) out vec4 outColor;
  layout(location=1) out vec4 outGuide;
  uniform sampler2D tDepth;
  uniform sampler2D tMaterial;
  uniform sampler2D tNormal;
  uniform sampler2D tLight;
  uniform sampler2D tTraceGuide;
  uniform sampler2D tHist;
  uniform sampler2D tHistGuide;
  uniform mat4 uProjInverse;
  uniform mat4 uCamToWorld;
  uniform vec3 uCamPosW;
  uniform mat4 uTraceViewProj;
  uniform vec3 uTraceCamPos;
  uniform float uNewTrace;
  uniform mat4 uPrevViewProj;
  uniform vec3 uPrevCamPos;
  uniform float uHasHist;
  uniform float uAlpha;
  uniform float uFlash;
  ${DEPTH_PX}
  ${GUIDE}

  bool project(mat4 viewProj, vec3 Pw, out vec2 uv){
    vec4 c = viewProj * vec4(Pw, 1.0);
    if (c.w <= 1e-4) return false;
    uv = c.xy / c.w * 0.5 + 0.5;
    return all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
  }

  // Validate every bilinear tap BEFORE interpolation. An interpolated
  // depth between a door frame and a distant wall is neither surface.
  bool gatherLight(sampler2D light, sampler2D guide, vec2 uv, float dist, vec3 N,
                   out vec3 value, out vec2 bounds, out float age) {
    ivec2 size = textureSize(light, 0);
    vec2 st = uv * vec2(size) - 0.5;
    ivec2 base = ivec2(floor(st));
    vec2 f = fract(st);
    float weight = 0.0;
    value = vec3(0.0);
    bounds = vec2(65504.0, 0.0);
    age = 0.0;
    for (int j = 0; j <= 1; j++) {
      for (int i = 0; i <= 1; i++) {
        ivec2 q = clamp(base + ivec2(i, j), ivec2(0), size - 1);
        vec4 s = texelFetch(light, q, 0);
        if (s.a <= 0.0) continue;
        float relative = abs(s.a - dist) / max(dist, 1e-4);
        float depthWeight = 1.0 - smoothstep(0.012, 0.04, relative);
        vec4 g = texelFetch(guide, q, 0);
        float w = depthWeight * normalWeight(N, g.rgb);
        if (w <= 0.0) continue;
        float luma = dot(s.rgb, LUMA);
        bounds = vec2(min(bounds.x, luma), max(bounds.y, luma));
        w *= (i == 0 ? 1.0 - f.x : f.x) * (j == 0 ? 1.0 - f.y : f.y);
        value += s.rgb * w;
        age += g.a * w;
        weight += w;
      }
    }
    if (weight < 1e-4) return false;
    value /= weight;
    age /= weight;
    return true;
  }

  void main(){
    outColor = vec4(0.0, 0.0, 0.0, -1.0);
    outGuide = vec4(0.0);
    ivec2 px = ivec2(gl_FragCoord.xy);
    if (texelFetch(tDepth, px, 0).x >= 1.0 || texelFetch(tMaterial, px, 0).a != 0.0) return;
    vec3 Pw = (uCamToWorld * vec4(viewPosPx(px, textureSize(tDepth, 0)), 1.0)).xyz;
    vec3 N = normalize(mat3(uCamToWorld) * (texelFetch(tNormal, px, 0).xyz * 2.0 - 1.0));
    vec2 uv, range, unused;
    vec3 current, previous;
    float age, ignored;
    // Newly exposed pixels use the raster result until there is a real
    // sample. Never drag an old light out beyond the latest projection.
    if (!project(uTraceViewProj, Pw, uv)) return;
    if (!gatherLight(tLight, tTraceGuide, uv, length(Pw - uTraceCamPos), N, current, range, ignored)) return;
    const float maxAge = 8.0;
    float count = 1.0;
    if (uHasHist > 0.5 && project(uPrevViewProj, Pw, uv) &&
        gatherLight(tHist, tHistGuide, uv, length(Pw - uPrevCamPos), N, previous, unused, age)) {
      count = min(maxAge, age * maxAge + uNewTrace);
      if (uNewTrace < 0.5) {
        current = previous;
      } else {
        // Limit history by the valid neighbourhood's luminance. Tighten
        // the envelope for a moving flashlight and keep chromaticity.
        float pad = (0.02 + range.y) * mix(0.65, 0.2, uFlash);
        float luma = dot(previous, LUMA);
        if (luma > 1e-5) previous *= clamp(luma, max(0.0, range.x - pad), range.y + pad) / luma;
        float alpha = max(max(uAlpha, 1.0 / count), 0.45 * uFlash);
        current = mix(previous, current, alpha);
      }
    }
    outColor = vec4(current, length(Pw - uCamPosW));
    outGuide = vec4(N * 0.5 + 0.5, count / maxAge);
  }
`

function fsMaterial(fragmentShader, uniforms) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: FS_VERT,
    fragmentShader: SAMPLER_PRECISION + fragmentShader,
    depthTest: false,
    depthWrite: false,
  })
}

const TRACE_RT_OPTS = {
  type: THREE.HalfFloatType,
  depthBuffer: false,
  minFilter: THREE.NearestFilter,
  magFilter: THREE.NearestFilter,
}

// RGB16F lighting + distance in the first attachment. The second holds
// world normals and history length in RGBA8, read with texelFetch.
function guidedTarget(width, height) {
  const rt = new THREE.WebGLRenderTarget(width, height, { ...TRACE_RT_OPTS, count: 2 })
  rt.textures[1].type = THREE.UnsignedByteType
  return rt
}

// A 32-texel RGBA16F row is exactly one 256-byte WebGPU copy block.
export function traceSize(w, h, { scale = 0.5, maxPixels = 140_000 } = {}) {
  const aspect = Math.max(1, w) / Math.max(1, h)
  const limit = Math.min(w * scale, Math.sqrt(maxPixels * aspect))
  const width = Math.max(32, Math.floor(Math.min(limit, maxPixels) / 32) * 32)
  const height = Math.max(1, Math.min(Math.floor(maxPixels / width), Math.round(width / aspect)))
  return { width, height }
}

export class PathTraceBlend {
  constructor({ viewer = false } = {}) {
    this.enabled = true
    this.viewer = viewer
    this.traceWidth = 0
    this.traceHeight = 0
    this.snapRTs = []
    this.slots = []
    this.filterRTs = null
    this.histRTs = null
    this._hist = 0
    this._reserved = -1
    this._captured = null
    this._current = -1
    this.pendingFrame = false
    this._iterations = FILTER_ITERATIONS
    this._viewProj = new THREE.Matrix4()
    this._camPos = new THREE.Vector3()
    this.traceTex = null
    this.stats = { accepted: 0, rejected: 0, filterIterations: 0 }

    this.snapUniforms = {
      tDepth: { value: null },
      tColor: { value: null },
      tMaterial: { value: null },
      uProjInverse: { value: new THREE.Matrix4() },
      tNormal: { value: null },
      uCamToWorld: { value: new THREE.Matrix4() },
      uTraceSize: { value: new THREE.Vector2(1, 1) },
    }
    this.demodUniforms = { tTrace: { value: null }, tSnap: { value: null } }
    this.atrousUniforms = { tIn: { value: null }, tGuide: { value: null }, uStep: { value: 1 } }
    this.accumUniforms = {
      tDepth: { value: null },
      tMaterial: { value: null },
      tLight: { value: null },
      tTraceGuide: { value: null },
      tHistGuide: { value: null },
      tNormal: { value: null },
      uFlash: { value: 0 },
      tHist: { value: null },
      uProjInverse: { value: new THREE.Matrix4() },
      uCamToWorld: { value: new THREE.Matrix4() },
      uCamPosW: { value: new THREE.Vector3() },
      uTraceViewProj: { value: new THREE.Matrix4() },
      uTraceCamPos: { value: new THREE.Vector3() },
      uNewTrace: { value: 0 },
      uPrevViewProj: { value: new THREE.Matrix4() },
      uPrevCamPos: { value: new THREE.Vector3() },
      uHasHist: { value: 0 },
      uAlpha: { value: ALPHA_FRESH },
    }
    this.snapQuad = new FullScreenQuad(fsMaterial(SNAPSHOT_FRAG, this.snapUniforms))
    this.demodQuad = new FullScreenQuad(fsMaterial(DEMODULATE_FRAG, this.demodUniforms))
    this.atrousQuad = new FullScreenQuad(fsMaterial(ATROUS_FRAG, this.atrousUniforms))
    this.accumQuad = new FullScreenQuad(fsMaterial(ACCUMULATE_FRAG, this.accumUniforms))
  }

  // (Re)allocate the per-dispatch snapshots, filter targets and the
  // traced-frame texture. In-flight frames of the old size are refused.
  setTraceSize(width, height) {
    if (width === this.traceWidth && height === this.traceHeight) return false
    this.resetHistory()
    this.traceWidth = width
    this.traceHeight = height
    for (const rt of this.snapRTs) rt.dispose()
    this.filterRTs?.forEach((rt) => rt.dispose())
    this.snapRTs = []
    this.slots = []
    // The viewer has at most one readback pending alongside the current one.
    const slots = this.viewer ? 2 : SNAPSHOT_SLOTS
    for (let i = 0; i < slots; i++) {
      this.snapRTs.push(guidedTarget(width, height))
      this.slots.push({ state: 'free', viewProj: new THREE.Matrix4(), camPos: new THREE.Vector3() })
    }
    this.filterRTs = [
      new THREE.WebGLRenderTarget(width, height, TRACE_RT_OPTS),
      new THREE.WebGLRenderTarget(width, height, TRACE_RT_OPTS),
    ]
    this.traceTex?.dispose()
    this.traceTex = new THREE.DataTexture(null, width, height, THREE.RGBAFormat, THREE.HalfFloatType)
    this.traceTex.minFilter = THREE.NearestFilter
    this.traceTex.magFilter = THREE.NearestFilter
    this.traceTex.generateMipmaps = false
    return true
  }

  // Ask for the next rendered frame's G-buffer to be snapshotted for a
  // dispatch. Returns the slot, or -1 when every slot is in flight.
  reserve() {
    if (this._reserved >= 0) return this._reserved
    const i = this.slots.findIndex((s) => s.state === 'free')
    if (i < 0) return -1
    this.slots[i].state = 'reserved'
    this._reserved = i
    return i
  }

  // The snapshot taken during the last render(), if any: { slot, viewProj,
  // camPos }. The caller dispatches the tracer for exactly that camera, or
  // cancels the slot.
  takeCaptured() {
    const c = this._captured
    this._captured = null
    return c
  }

  get inFlight() {
    return this.slots.filter((s) => s.state === 'pending').length
  }

  // A readback finished: `data` is the traced frame (RGBA16F, rows top-down)
  // for the snapshot in `slot`. `continued`: the tracer had not reset since
  // the previously accepted frame; `samples`: its samples per pixel.
  accept(slot, data, width, height, { continued = false, samples = 1 } = {}) {
    const s = this.slots[slot]
    const valid = s && s.state === 'pending' && width === this.traceWidth && height === this.traceHeight
    if (!valid || !(data instanceof Uint16Array) || data.length !== width * height * 4) {
      this.stats.rejected++
      return false
    }
    if (this._current >= 0 && this._current !== slot) this.slots[this._current].state = 'free'
    s.state = 'current'
    this._current = slot
    this.traceTex.image.data = data
    this.traceTex.needsUpdate = true
    this._iterations = filterIterations(samples)
    this.pendingFrame = true
    const u = this.accumUniforms
    u.uTraceViewProj.value.copy(s.viewProj)
    u.uTraceCamPos.value.copy(s.camPos)
    u.uAlpha.value = continued ? ALPHA_CONTINUED : ALPHA_FRESH
    this.stats.accepted++
    return true
  }

  cancel(slot) {
    const s = this.slots[slot]
    if (s && s.state !== 'current') s.state = 'free'
  }

  // Forget everything traced (new level, mode toggled).
  resetHistory() {
    this.accumUniforms.uHasHist.value = 0
    this.accumUniforms.uNewTrace.value = 0
    for (const s of this.slots) s.state = 'free'
    this._reserved = -1
    this._captured = null
    this.onReset?.()
    this._current = -1
    this.pendingFrame = false
  }

  _ensureHistory(w, h) {
    if (this.histRTs && this.histRTs[0].width === w && this.histRTs[0].height === h) return
    this.histRTs?.forEach((rt) => rt.dispose())
    this.histRTs = [guidedTarget(w, h), guidedTarget(w, h)]
    this.accumUniforms.uHasHist.value = 0
  }

  // New traced frame -> demodulated, a-trous filtered lighting (trace res).
  _filter(r) {
    const [a, b] = this.filterRTs
    this.demodUniforms.tTrace.value = this.traceTex
    const snap = this.snapRTs[this._current]
    this.demodUniforms.tSnap.value = snap.texture
    this.atrousUniforms.tGuide.value = snap.textures[1]
    this.accumUniforms.tTraceGuide.value = snap.textures[1]
    r.setRenderTarget(a)
    this.demodQuad.render(r)
    let src = a
    let dst = b
    for (let i = 0; i < this._iterations; i++) {
      this.atrousUniforms.tIn.value = src.texture
      this.atrousUniforms.uStep.value = 1 << i
      r.setRenderTarget(dst)
      this.atrousQuad.render(r)
      ;[src, dst] = [dst, src]
    }
    this.accumUniforms.tLight.value = src.texture
    this.accumUniforms.uNewTrace.value = 1
    this.stats.filterIterations = this._iterations
    this.pendingFrame = false
  }

  get hasFrame() {
    return this.accumUniforms.uHasHist.value > 0
  }

  get lighting() {
    return this.enabled && this.hasFrame ? this.histRTs[this._hist].texture : null
  }

  // Resolve before deferred lighting, even while its optional variant
  // links. The normal raster shader keeps drawing until both are ready.
  render(deferred) {
    if (!this.enabled) return
    try {
      this.beforeBlend?.()
      this._render(deferred)
    } catch (error) {
      if (!this.onError) throw error
      this.onError(error)
    }
  }

  _render(deferred) {
    const r = deferred.renderer
    const w = deferred.gBuffer.width
    const h = deferred.gBuffer.height
    const cam = deferred.camera
    this._viewProj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse)
    this._camPos.setFromMatrixPosition(cam.matrixWorld)

    // A viewer turn moves the traced beam. Show the responsive raster
    // preview until a matching camera returns, without cancelling a GPU
    // job on every mouse event. Realtime can reproject stationary lamps.
    if (this.viewer && this._current >= 0 && !this.slots[this._current].viewProj.equals(this._viewProj)) {
      this.slots[this._current].state = 'free'
      this._current = -1
      this.pendingFrame = false
    }
    if (this._current >= 0) {
      if (this.pendingFrame) this._filter(r)
      this._ensureHistory(w, h)
      const a = this.accumUniforms
      const out = this.histRTs[1 - this._hist]
      a.tDepth.value = deferred.depthTex
      a.tMaterial.value = deferred.gMaterial
      a.tNormal.value = deferred.gNormal
      a.tHist.value = this.histRTs[this._hist].texture
      a.tHistGuide.value = this.histRTs[this._hist].textures[1]
      a.uFlash.value = this.viewer ? deferred.lightUniforms.uFlashOn.value : 0
      a.uProjInverse.value.copy(deferred._projInv)
      a.uCamToWorld.value.copy(cam.matrixWorld)
      a.uCamPosW.value.copy(this._camPos)
      r.setRenderTarget(out)
      this.accumQuad.render(r)
      a.uNewTrace.value = 0
      a.uHasHist.value = 1
      this._hist = 1 - this._hist
    } else {
      this.accumUniforms.uHasHist.value = 0
    }
    this.accumUniforms.uPrevViewProj.value.copy(this._viewProj)
    this.accumUniforms.uPrevCamPos.value.copy(this._camPos)

    // Only snapshot for a frame that will be dispatched: an unconsumed
    // capture from an earlier frame is released first.
    if (this._captured) {
      this.cancel(this._captured.slot)
      this._captured = null
    }
    if (this._reserved >= 0) {
      const slot = this._reserved
      this._reserved = -1
      const s = this.slots[slot]
      const su = this.snapUniforms
      su.tDepth.value = deferred.depthTex
      su.tColor.value = deferred.gColor
      su.tMaterial.value = deferred.gMaterial
      su.tNormal.value = deferred.gNormal
      su.uCamToWorld.value.copy(cam.matrixWorld)
      su.uProjInverse.value.copy(deferred._projInv)
      su.uTraceSize.value.set(this.traceWidth, this.traceHeight)
      r.setRenderTarget(this.snapRTs[slot])
      this.snapQuad.render(r)
      s.viewProj.copy(this._viewProj)
      s.camPos.copy(this._camPos)
      s.state = 'pending'
      this._captured = { slot, viewProj: s.viewProj, camPos: s.camPos }
    }
  }

  dispose() {
    for (const rt of this.snapRTs) rt.dispose()
    this.filterRTs?.forEach((rt) => rt.dispose())
    this.histRTs?.forEach((rt) => rt.dispose())
    this.traceTex?.dispose()
    for (const q of [this.snapQuad, this.demodQuad, this.atrousQuad, this.accumQuad]) {
      q.material.dispose()
      q.dispose()
    }
  }
}
