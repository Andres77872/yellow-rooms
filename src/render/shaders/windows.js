import { glslFloat } from './common.js'
import {
  CELL, WINDOW_BLIND_RAIL_H, WINDOW_BLIND_SLAT_H, WINDOW_BLIND_SLATS, WINDOW_HEAD_Y, WINDOW_MULLION_W,
  WINDOW_SILL_H, WINDOW_TRIM_W,
} from '../../world/constants.js'
import { EMITTER_Y, GRID_H, OCC_MAX_H, TINT_SCALE } from '../../world/lightGrid/gridSpec.js'

const slatLo = WINDOW_SILL_H + WINDOW_BLIND_RAIL_H + WINDOW_BLIND_SLAT_H / 2
const slatHi = WINDOW_HEAD_Y - WINDOW_TRIM_W - WINDOW_BLIND_RAIL_H - WINDOW_BLIND_SLAT_H / 2
const pitch = (slatHi - slatLo) / (WINDOW_BLIND_SLATS - 1)
// The diffuser faces the lower third of the opening one row away.
const reach = CELL * 1.5
const drop = EMITTER_Y - (WINDOW_SILL_H + (WINDOW_HEAD_Y - WINDOW_SILL_H) / 3)
const length = Math.hypot(reach, drop)

export const PANE_GLSL = /* glsl */ `
  uniform vec3 uWindowColor;
  uniform float uGallery;
  vec4 windowCell(ivec3 cell){
    return texelFetch(tGridLamp, gTexel(cell.x, cell.y, cell.z) + ivec2(0, ${GRID_H}), 0);
  }

  // An asymmetric diffuser on a real troffer opposite glazing. The
  // radiance is a function of the direction FROM that fixture. Never a
  // second source at the pane or a projected texture over the final image.
  vec3 galleryEmission(ivec3 source, vec3 direction){
    if (uGallery <= 0.0) return vec3(1.0);
    int code = gByte(windowCell(source).a);
    if (code == 0) return vec3(1.0);
    float across = code < 3 ? direction.x : direction.z;
    if ((code & 1) == 0) across = -across;
    float beam = smoothstep(0.82, 0.99, ${glslFloat(reach / length)} * across - ${glslFloat(drop / length)} * direction.y);
    return vec3(1.5, 1.05, 0.68) + uWindowColor * (uGallery * beam);
  }
`

// The same aperture on surfaces, in the air and on reflected paths.
// Project the source footprint onto the bars, rather than projecting a
// constant direction onto receivers. Broad footprints integrate the slats.
export const WINDOW_FILTER_GLSL = /* glsl */ `
  ${PANE_GLSL}

  float barCover(float x, float radius, float halfWidth){
    return clamp(min(2.0 * halfWidth, min(2.0 * radius, halfWidth + radius - abs(x))) / (2.0 * radius), 0.0, 1.0);
  }

  float paneFilter(ivec3 cell, int axis, float along, float y, float spanX, float spanY){
    if (uWindowColor.x <= 0.0) return 1.0;
    int desc = gByte(windowCell(cell).b) >> (3 * axis);
    int style = desc & 3;
    float x = along - (float(axis == 0 ? cell.y : cell.x) + 0.5) * G_CELL;
    float ax = max(spanX, 0.008);
    float ay = max(spanY, 0.008);
    float trans = (desc & 4) != 0 ? 0.32 : 1.0;
    float frame = ${glslFloat(CELL / 2 - WINDOW_TRIM_W)};
    trans *= smoothstep(-ax, ax, frame - abs(x));
    trans *= smoothstep(-ay, ay, ${glslFloat(WINDOW_HEAD_Y - WINDOW_TRIM_W / 2)} - y);
    if (style == 2) {
      float v = y - ${glslFloat(slatLo)};
      float pitch = ${glslFloat(pitch)};
      float k = clamp(floor(v / pitch + 0.5), 0.0, ${glslFloat(WINDOW_BLIND_SLATS - 1)});
      float bar = barCover(v - pitch * k, ay, ${glslFloat(WINDOW_BLIND_SLAT_H / 2)});
      float meanCover = ${glslFloat(Math.min(1, WINDOW_BLIND_SLAT_H / pitch))};
      float edge = min(y - ${glslFloat(WINDOW_SILL_H + WINDOW_BLIND_RAIL_H)},
                       ${glslFloat(WINDOW_HEAD_Y - WINDOW_TRIM_W - WINDOW_BLIND_RAIL_H)} - y);
      return trans * smoothstep(-ay, ay, edge) * (1.0 - mix(bar, meanCover, smoothstep(0.22, 0.50, ay / pitch)));
    }
    float r = ${glslFloat(WINDOW_MULLION_W / 2)};
    trans *= 1.0 - barCover(x, ax, r);
    if (style == 0) trans *= 1.0 - barCover(y - ${glslFloat((WINDOW_HEAD_Y + WINDOW_SILL_H) / 2)}, ay, r);
    return trans;
  }
`

// A thin scattering film on actual window panes. The descriptor points to
// a visible lamp across this opening. A dark or retired lamp contributes zero.
export const WINDOW_GLASS_GLSL = /* glsl */ `
  vec3 glassScatter(ivec3 cell, bool west, int side, vec3 p, vec3 view){
    vec4 metadata = windowCell(cell);
    int pair = gByte(west ? metadata.r : metadata.g);
    int ref = (side > 0 ? (pair & 15) : (pair >> 4)) - 1;
    if (ref < 0) return vec3(0.0);
    int row = ref / 5;
    int along = ref - row * 5 - 2;
    int across = side > 0 ? -1 - row : row;
    ivec3 source = cell + ivec3(west ? ivec2(across, along) : ivec2(along, across), 0);
    if (!gridOwned(source.x, source.y, cell.z)) return vec3(0.0);
    vec4 lamp = texelFetch(tGridLamp, gTexel(source.x, source.y, cell.z), 0);
    int fb = gByte(lamp.a);
    if (fb == 0) return vec3(0.0);
    vec2 xz = (vec2(source.xy) + 0.5) * G_CELL;
    float base = float(cell.z) * G_LAYER_H;
    vec3 lampPos = vec3(xz.x, base + ${glslFloat(EMITTER_Y)}, xz.y);
    vec3 d = p - lampPos;
    float d2 = max(0.05, dot(d, d));
    vec3 dir = d * inversesqrt(d2);
    // The CPU has certified the walls. Only a low pane with nearby
    // furniture needs the short box trace on the far side of the glass.
    float vis = 1.0;
    if (p.y < base + ${glslFloat(OCC_MAX_H)}) {
      vec3 start = p - (west ? vec3(1,0,0) : vec3(0,0,1)) * (0.04 * float(side));
      ivec2 c = ivec2(floor(start.xz / G_CELL));
      uint ring = gOcc(c.x, c.y, cell.z).w & G_OCC_MASK;
      if (ring != 0u) vis = gAccentBoxes(start, lampPos, cell.z, c, ring);
    }
    if (any(greaterThan(uCapN.xyz, ivec3(0)))) vis *= glassActorVisibility(p, -dir, sqrt(d2), 0.2);
    float phase = pow(max(0.0, dot(view, dir)), 20.0);
    float glow = vis * (0.3 + 3.5 * phase) / (1.0 + d2 * 0.28);
    vec3 emission = galleryEmission(source, dir);
    return uLampColor * lamp.rgb * sqrt(emission) * (glow * ${glslFloat(1 / TINT_SCALE)} * uLampFlicker * gFlicker(fb, source));
  }
`
