import { glslFloat } from './common.js'
import {
  CELL, WINDOW_BLIND_RAIL_H, WINDOW_BLIND_SLAT_H, WINDOW_BLIND_SLATS, WINDOW_HEAD_Y, WINDOW_MULLION_W,
  WINDOW_SILL_H, WINDOW_TRIM_W,
} from '../../world/constants.js'
import { GRID_H } from '../../world/lightGrid/gridSpec.js'

const slatLo = WINDOW_SILL_H + WINDOW_BLIND_RAIL_H + WINDOW_BLIND_SLAT_H / 2
const slatHi = WINDOW_HEAD_Y - WINDOW_TRIM_W - WINDOW_BLIND_RAIL_H - WINDOW_BLIND_SLAT_H / 2

// Local coordinates are always (along the opening, up from the floor,
// perpendicular to the window). The opposite side receives a separate
// light estimate, so an unlit room cannot cast light into the lit room.
export const PANE_GLSL = /* glsl */ `
  uniform vec3 uWindowColor;
  const vec2 windowSlope = vec2(-1.15, 0.52);

  vec4 windowCell(ivec3 cell){
    return texelFetch(tGridLamp, gTexel(cell.x, cell.y, cell.z) + ivec2(0, ${GRID_H}), 0);
  }
  float panePower(int desc, float side){
    int strength = (desc >> (side > 0.0 ? 2 : 5)) & 7;
    float p = float(strength) / 7.0;
    return p * (0.6 + 0.4 * p);
  }
`

export const WINDOW_GLSL = /* glsl */ `
  ${PANE_GLSL}

  // A five-bit visibility mask rejects walls, turns, missing chunks and
  // offsets outside the baked halo before paying for a second texture read.
  float paneAt(ivec3 cell, bool west, int mask, float side, vec3 p, vec2 hit, float softness){
    if (hit.y < ${glslFloat(WINDOW_SILL_H - 0.2)} || hit.y > ${glslFloat(WINDOW_HEAD_Y + 0.2)}) return 0.0;
    int along = int(floor(hit.x / G_CELL));
    int bit = along - (west ? cell.y : cell.x) + 2;
    if (bit < 0 || bit > 4 || (mask & (1 << bit)) == 0) return 0.0;
    int row = (mask >> 6) & 1;
    int line = (west ? cell.x : cell.y) + (side < 0.0 ? row + 1 : -row);
    vec4 pane = windowCell(ivec3(west ? ivec2(line, along) : ivec2(along, line), cell.z));
    int desc = gByte(west ? pane.r : pane.g);
    int style = desc & 3;
    float strength = panePower(desc, side);
    if ((mask & 128) != 0) {
      // At most two rows by three columns, only for flagged silhouettes.
      // Evaluate the square support in the same world frame as fixtures.
      vec2 a = west ? p.zx : p.xz;
      vec2 b = vec2(hit.x, float(line) * G_CELL);
      int origin = west ? cell.y : cell.x;
      for (int u = 0; u <= row; u++) {
        int across = (west ? cell.x : cell.y) - u * int(side);
        for (int v = min(origin, along); v <= max(origin, along); v++) {
          ivec2 blocker = ivec2(v, across);
          strength *= gColumnSq(west ? blocker.yx : blocker, cell.z, a, west ? b.yx : b, vec2(softness), 0.04, 0.0, 1.0);
        }
      }
    }
    float x = abs(hit.x - (float(along) + 0.5) * G_CELL);
    float top = ${glslFloat(WINDOW_HEAD_Y - WINDOW_TRIM_W * 0.5)};
    float clear = min(${glslFloat(CELL * 0.5 - WINDOW_TRIM_W)} - x, min(hit.y - ${glslFloat(WINDOW_SILL_H)}, top - hit.y));
    float bar = x;
    if (style == 2) {
      // Same head rail, bottom rail and pitch as pushWindowTrim.
      float v = hit.y - ${glslFloat(slatLo)};
      float pitch = ${glslFloat((slatHi - slatLo) / (WINDOW_BLIND_SLATS - 1))};
      bar = abs(v - pitch * clamp(floor(v / pitch + 0.5), 0.0, ${glslFloat(WINDOW_BLIND_SLATS - 1)}));
      clear = min(clear - ${glslFloat(WINDOW_BLIND_RAIL_H)}, bar - ${glslFloat(WINDOW_BLIND_SLAT_H / 2)});
    } else {
      if (style == 0) bar = min(bar, abs(hit.y - ${glslFloat((WINDOW_HEAD_Y + WINDOW_SILL_H) / 2)}));
      clear = min(clear, bar - ${glslFloat(WINDOW_MULLION_W / 2)});
      if (style == 3) {
        softness += 0.22;
        strength *= 0.28;
      }
    }
    return strength * smoothstep(-softness, softness, clear);
  }

  ivec2 windowMasks(ivec3 cell){
    return ivec2(windowCell(cell).ba * 255.0 + 0.5);
  }

  // Signed distance to the plane in the receiver's local coordinates.
  float paneDistance(vec3 p, ivec3 cell, bool west, int mask, float side){
    float c = float(west ? cell.x : cell.y);
    float nearEdge = (c + (side < 0.0 ? 1.0 : 0.0)) * G_CELL;
    return (p.z - nearEdge) * side + float((mask >> 6) & 1) * G_CELL;
  }
`

export const WINDOW_SURFACE_GLSL = /* glsl */ `
  ${WINDOW_GLSL}
  vec3 windowLight(ivec3 cell, vec3 pos, vec3 n, vec3 eye, vec3 diffuse, float rough, float pixelWidth){
    ivec2 masks = windowMasks(cell);
    if (masks == ivec2(0)) return vec3(0.0);
    pos.y -= float(cell.z) * G_LAYER_H;
    vec3 light = vec3(0.0);
    for (int a = 0; a < 2; a++) {
      int mask = a == 0 ? masks.x : masks.y;
      if (mask == 0) continue;
      bool west = a == 0;
      float side = (mask & 32) != 0 ? -1.0 : 1.0;
      vec3 p = west ? pos.zyx : pos;
      vec3 N = west ? n.zyx : n;
      float d = paneDistance(p, cell, west, mask, side);
      if (d <= 0.0 || d >= 6.0) continue;
      float fade = smoothstep(0.0, 0.25, d) * (1.0 - smoothstep(4.7, 5.95, d));
      float cosine = max(0.0, dot(N, normalize(vec3(windowSlope, -side))));
      vec2 hit = p.xy + windowSlope * d;
      float opening = paneAt(cell, west, mask, side, p, hit, 0.021 + 0.012 * d + pixelWidth);
      light += diffuse * (8.4 * cosine + 0.065) * (fade * opening);
      // Reflect the actual source even outside the screen, through the
      // same aperture. Broad reflections fade out before matte surfaces.
      if (uReflections > 0 && rough < 0.49 && N.y > 0.65) {
        vec3 R = reflect(west ? -eye.zyx : -eye, normalize(mix(vec3(0.0, 1.0, 0.0), N, 0.32)));
        float toward = -R.z * side;
        if (toward > 0.02) {
          vec2 mirror = p.xy + R.xy * (d / toward);
          float gloss = 1.0 - smoothstep(0.20, 0.49, rough);
          float F = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 5.0);
          float pane = paneAt(cell, west, mask, side, p, mirror, 0.035 + rough * 0.30 + pixelWidth);
          float reach = 1.0 - smoothstep(4.7, 5.95, abs(mirror.x - p.x));
          light += vec3(4.8 * F * gloss * fade * pane * reach * smoothstep(0.02, 0.18, toward));
        }
      }
    }
    return light * uWindowColor;
  }
`

export const WINDOW_AIR_GLSL = /* glsl */ `
  ${WINDOW_GLSL}
  float windowScatter(ivec3 cell, ivec2 masks, vec3 pos, vec3 direction){
    pos.y -= float(cell.z) * G_LAYER_H;
    float scatter = 0.0;
    for (int a = 0; a < 2; a++) {
      int mask = a == 0 ? masks.x : masks.y;
      if (mask == 0) continue;
      bool west = a == 0;
      float side = (mask & 32) != 0 ? -1.0 : 1.0;
      vec3 p = west ? pos.zyx : pos;
      float d = paneDistance(p, cell, west, mask, side);
      float opening = paneAt(cell, west, mask, side, p, p.xy + windowSlope * d, 0.09);
      float facing = max(0.0, dot(west ? direction.zyx : direction, normalize(vec3(windowSlope, -side))));
      float fade = smoothstep(0.0, 0.22, d) * (1.0 - smoothstep(4.7, 5.95, d));
      scatter += opening * fade * (0.018 + 0.135 * pow(facing, 8.0));
    }
    return scatter;
  }
`
