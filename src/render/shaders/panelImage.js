import { glslFloat } from './common.js'
import { GRID_ADDRESS_GLSL, GRID_FLICKER_GLSL } from './grid.js'
import { COL_HALF, MONUMENTAL_COL_HALF } from '../../world/constants.js'
import { EMITTER_Y, FLAG_COLUMN, FLAG_PIER, TINT_SCALE } from '../../world/lightGrid/gridSpec.js'

// A lamp is a finite rectangle at a known height. Intersect once, then
// look up that cell, including off-screen fixtures. Visibility is tested
// only for a confirmed hit. No search over lights or scene render.
export const PANEL_IMAGE_GLSL = /* glsl */ `
  uniform sampler2D tGridEdge;
  uniform sampler2D tGridLamp;
  uniform float uGridOn;
  uniform vec2 uBadStrobe;
  uniform float uTime;
  uniform float uLampGlow;
  uniform vec3 uLampColor;
  uniform float uLampFlicker;
  ${GRID_ADDRESS_GLSL}
  ${GRID_FLICKER_GLSL}

  // Same-storey traversal, conservatively stopping at all partitions.
  // At a maximum of 18 metres the ray can cross at most ten grid lines.
  bool panelVisible(vec2 start, vec2 delta, ivec2 dest, int cy){
    ivec2 c = ivec2(floor(start / G_CELL));
    ivec2 stepDir = ivec2(sign(delta));
    vec2 inv = 1.0 / max(abs(delta), vec2(1e-6));
    vec2 edge = (vec2(c) + step(vec2(0.0), delta)) * G_CELL;
    vec2 crossing = abs(edge - start) * inv;
    vec2 stride = inv * G_CELL;
    for (int i = 0; i < 11; i++) {
      if (!gridOwned(c.x, c.y, cy)) return false;
      vec4 cell = texelFetch(tGridEdge, gTexel(c.x, c.y, cy), 0);
      int flags = gByte(cell.b);
      if ((flags & ${FLAG_COLUMN | FLAG_PIER}) != 0) {
        float radius = (flags & ${FLAG_PIER}) != 0 ? ${glslFloat(MONUMENTAL_COL_HALF)} : ${glslFloat(COL_HALF)};
        vec2 centre = (vec2(c) + 0.5) * G_CELL;
        vec2 offset = (centre - start) * mix(vec2(-1.0), vec2(1.0), step(vec2(0.0), delta));
        vec2 lo = (offset - radius) * inv;
        vec2 hi = (offset + radius) * inv;
        if (max(0.0, max(lo.x, lo.y)) < min(1.0, min(hi.x, hi.y))) return false;
      }
      if (c == dest) return true;
      bool x = crossing.x < crossing.y;
      ivec2 stepCell = x ? ivec2(stepDir.x, 0) : ivec2(0, stepDir.y);
      ivec2 line = c + max(stepCell, ivec2(0));
      vec2 wall = texelFetch(tGridEdge, gTexel(line.x, line.y, cy), 0).rg;
      if ((x ? wall.x : wall.y) > 0.0) return false;
      crossing += x ? vec2(stride.x, 0.0) : vec2(0.0, stride.y);
      c += stepCell;
    }
    return false;
  }

  vec3 panelImage(vec3 p, vec3 ray, float rough){
    if (uGridOn < 0.5 || ray.y <= 0.035) return vec3(0.0);
    int cy = int(floor(p.y / G_LAYER_H));
    float t = (float(cy) * G_LAYER_H + ${glslFloat(EMITTER_Y)} - p.y) / ray.y;
    if (t <= 0.0 || t >= 18.0) return vec3(0.0);
    vec2 hit = p.xz + ray.xz * t;
    ivec2 dest = ivec2(floor(hit / G_CELL));
    vec2 dist = abs(hit - (vec2(dest) + 0.5) * G_CELL) - G_PANEL_HALF;
    float edge = max(dist.x, dist.y);
    float blur = min(0.62, 0.018 + t * (0.0015 + 0.45 * rough * rough));
    float image = 1.0 - smoothstep(-blur, blur, edge);
    if (image <= 0.0) return vec3(0.0);
    vec4 lamp = texelFetch(tGridLamp, gTexel(dest.x, dest.y, cy), 0);
    int fb = gByte(lamp.a);
    if (fb == 0 || !panelVisible(p.xz, hit - p.xz, dest, cy)) return vec3(0.0);
    float power = gFlicker(fb, ivec3(dest, cy)) * uLampFlicker * uLampGlow;
    float spread = 1.0 / (1.0 + 3.5 * blur * blur);
    float fade = 1.0 - smoothstep(10.0, 18.0, t);
    return lamp.rgb * uLampColor * (${glslFloat(1 / TINT_SCALE)} * image * fade * spread * power);
  }
`
