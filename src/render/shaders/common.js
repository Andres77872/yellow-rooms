// Format a JS number as a GLSL float literal. Integer-valued constants (3.0, 4.0)
// would otherwise inject as `3`/`4`, which are int literals and break float-typed
// GLSL calls like pow(x, 3). Use ONLY for float contexts — pass integer #define
// values (LIGHT_MAX, *_STEPS) through raw so they stay ints.
export const glslFloat = (n) => (Number.isInteger(n) ? n.toFixed(1) : String(n))

// Fullscreen-triangle/quad vertex stage shared by every post pass.
export const FS_VERT = /* glsl */ `
  precision highp float;
  in vec3 position;
  in vec2 uv;
  out vec2 vUv;
  void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`

// Linear -> sRGB OETF (manual; RawShaderMaterial gets no auto color conversion).
export const COLOR_FNS = /* glsl */ `
  vec3 linearToSRGB(vec3 c){
    c = clamp(c, 0.0, 1.0);
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  }
`

// Interleaved Gradient Noise (Jimenez). Pure-float, no sin/transcendentals and
// only tiny arguments, so it returns IDENTICAL well-distributed [0,1) noise on
// every WebGL2 backend — unlike the canonical fract(sin(dot(...))) hash, whose
// sin() of a large argument is implementation-defined and degenerates into
// correlated diagonal streaks on some drivers (notably ANGLE/NVIDIA-GL, i.e.
// Chromium/Brave on Linux). Feed it INTEGER pixel coords (gl_FragCoord.xy); fed
// 0..1 UVs the pattern collapses to ~constant.
export const IGN = /* glsl */ `
  float ign(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`

// Cheap per-pixel hash used for raymarch start-jitter and grain. Driver-quality
// caveats apply (see IGN above); kept for the existing grain/jitter look.
export const HASH = /* glsl */ `
  float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
`

// Shared reconstruction from depth.
//   viewPosPx     view position of a full-res pixel (clamped to the target)
//   geomNormalPx  geometric normal from depth (Turanszki: per axis the
//                 neighbour with the smaller depth step), or `fallback` on
//                 one-pixel features — never the detail-mapped G-buffer
//                 normal, which mottles AO and shadow offsets.
// HALF_TEXEL mapping (chapter 14 P11): scaled texel ij is produced AT
// full-res pixel floor(ij / scale), and consumers read q = px * scale, so
// every producer/consumer pair registers exactly, odd sizes included.
export const DEPTH_PX = /* glsl */ `
  vec3 viewPosPx(ivec2 px, ivec2 sz){
    px = clamp(px, ivec2(0), sz - 1);
    float d = texelFetch(tDepth, px, 0).x;
    vec2 uv = (vec2(px) + 0.5) / vec2(sz);
    vec4 v = uProjInverse * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
    return v.xyz / v.w;
  }
  vec3 geomNormalPx(ivec2 px, ivec2 sz, vec3 P, vec3 fallback){
    vec3 l = viewPosPx(px - ivec2(1, 0), sz);
    vec3 r = viewPosPx(px + ivec2(1, 0), sz);
    vec3 d = viewPosPx(px - ivec2(0, 1), sz);
    vec3 u = viewPosPx(px + ivec2(0, 1), sz);
    float dl = abs(l.z - P.z);
    float dr = abs(r.z - P.z);
    float dd = abs(d.z - P.z);
    float du = abs(u.z - P.z);
    float lim = 0.25 * abs(P.z);
    if (min(dl, dr) > lim || min(dd, du) > lim) return fallback;
    vec3 ex = dr < dl ? r - P : P - l;
    vec3 ey = du < dd ? u - P : P - d;
    vec3 n = cross(ex, ey);
    float nl = length(n);
    if (nl < 1e-10) return fallback;
    n /= nl;
    // Face the camera (view space: the eye is at the origin).
    return dot(n, -P) < 0.0 ? -n : n;
  }
  ivec2 halfTexelToFull(ivec2 ij, float scale, ivec2 fullSize){
    return min(ivec2(floor(vec2(ij) / scale)), fullSize - 1);
  }
  vec2 octEncode(vec3 n){
    n /= abs(n.x) + abs(n.y) + abs(n.z);
    vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x >= 0.0 ? 1.0 : -1.0, n.y >= 0.0 ? 1.0 : -1.0);
    return e * 0.5 + 0.5;
  }
`

// Sampler precision for every fullscreen pass. GLSL ES 3.00 predeclares
// `precision lowp sampler2D` in fragment shaders and a texture read returns
// its sampler's precision: drivers that honour it (observed on ANGLE) hand
// back DEPTH at half-float resolution — 1/2048 steps near 1.0, i.e. view-z
// quantised to centimetres at 3 m and metres at 20 m, which banded AO,
// contact shadows, shafts and every world position the lighting pass
// rebuilds. `precision highp float` does not cover samplers, so each pass
// declares them explicitly (fsMaterial prepends this).
export const SAMPLER_PRECISION = /* glsl */ `precision highp sampler2D;
precision highp usampler2D;
precision highp sampler2DShadow;
`
