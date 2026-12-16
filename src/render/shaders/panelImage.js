import { glslFloat } from './common.js'
import { ACCENT_BOXES_GLSL, GRID_FLICKER_GLSL, GRID_TRACE_GLSL } from './grid.js'
import { CAPSULE_MAX } from '../../world/constants.js'
import { EMITTER_Y, TINT_SCALE } from '../../world/lightGrid/gridSpec.js'

// Forward glass only. Intersect the reflected direction with the actual
// fixture plane, then test visibility only for a confirmed lit panel.
export const PANEL_IMAGE_GLSL = /* glsl */ `
  uniform sampler2D tGridEdge;
  uniform sampler2D tGridLamp;
  uniform highp usampler2D tGridOcc;
  uniform float uGridOn;
  uniform vec2 uBadStrobe;
  uniform float uTime;
  uniform float uLampGlow;
  uniform vec3 uLampColor;
  uniform float uLampFlicker;
  uniform ivec4 uCapN;
  uniform vec4 uCapA[${CAPSULE_MAX}];
  uniform vec4 uCapB[${CAPSULE_MAX}];
  #define REFLECTED_PANEL
  ${GRID_TRACE_GLSL}
  ${ACCENT_BOXES_GLSL}
  ${GRID_FLICKER_GLSL}

  // Closest points of the reflected segment and each live capsule.
  float glassActorVisibility(vec3 p, vec3 ray, float len, float blur){
    float vis = 1.0;
    for (int g = 0; g < 4; g++) {
      for (int j = 0; j < 3; j++) {
        int i = 3 * g + j;
        if (j >= uCapN[g] || i >= ${CAPSULE_MAX}) break;
        vec3 a = uCapA[i].xyz - p;
        vec3 d = uCapB[i].xyz - uCapA[i].xyz;
        float b = dot(d, ray);
        float e = max(1e-6, dot(d, d));
        float t = clamp((b * dot(a, ray) - dot(d, a)) / max(e - b * b, 1e-6), 0.0, 1.0);
        float s = clamp(dot(a, ray) + b * t, 0.0, len);
        t = clamp((b * s - dot(d, a)) / e, 0.0, 1.0);
        float distanceToAxis = length(a + t * d - ray * s);
        float pen = 0.01 + blur * (s / len);
        float radius = uCapA[i].w;
        vis *= smoothstep(radius - pen, radius + pen, distanceToAxis);
      }
    }
    return vis;
  }

  vec3 panelImage(vec3 p, vec3 ray, float rough){
    if (ray.y <= 0.035) return vec3(0.0);
    int cy = int(floor(p.y / G_LAYER_H));
    float t = (float(cy) * G_LAYER_H + ${glslFloat(EMITTER_Y)} - p.y) / ray.y;
    if (t <= 0.0 || t >= 18.0) return vec3(0.0);
    vec3 hit = p + ray * t;
    ivec2 dest = ivec2(floor(hit.xz / G_CELL));
    vec2 dist = abs(hit.xz - (vec2(dest) + 0.5) * G_CELL) - G_PANEL_HALF;
    float edge = max(dist.x, dist.y);
    float blur = min(0.62, 0.018 + t * (0.0015 + 0.45 * rough * rough));
    float image = 1.0 - smoothstep(-blur, blur, edge);
    if (image <= 0.0) return vec3(0.0);
    vec4 lamp = texelFetch(tGridLamp, gTexel(dest.x, dest.y, cy), 0);
    int fb = gByte(lamp.a);
    if (fb == 0) return vec3(0.0);
    // 18 m spans at most ten cell edges. A missing chunk cannot certify
    // a reflected source, even if the toroidal slot contains a lit lamp.
    float vis = gridTrace(p, hit, cy, vec2(blur), 0.02, 11, 1, true);
    if (vis <= 0.0) return vec3(0.0);
    vis *= glassActorVisibility(p, ray, t, blur);
    float power = gFlicker(fb, ivec3(dest, cy)) * uLampFlicker * uLampGlow;
    float spread = 1.0 / (1.0 + 3.5 * blur * blur);
    float fade = 1.0 - smoothstep(10.0, 18.0, t);
    vec3 source = lamp.rgb * uLampColor * galleryEmission(ivec3(dest, cy), -ray);
    return source * (${glslFloat(1 / TINT_SCALE)} * image * fade * spread * power * vis);
  }
`
