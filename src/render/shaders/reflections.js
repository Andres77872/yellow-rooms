import { PANEL_IMAGE_GLSL } from './panelImage.js'

// Bounded first-hit screen-space reflections shared by opaque finishes
// and forward glass. tDepth and tNormal always refer to opaque geometry.
// No history, temporal jitter, feedback from sceneRT or implicit gradients.
export const REFLECTION_GLSL = /* glsl */ `
  uniform sampler2D tNormal;

  // Signed separation in metres (positive behind the depth surface).
  // Perspective camera, using the same projection as the G-buffer.
  float reflectionGap(vec3 p, mat4 proj, out vec2 uv){
    uv = 0.5 - 0.5 * p.xy * vec2(proj[0][0], proj[1][1]) / p.z;
    float z = textureLod(tDepth, uv, 0.0).r * 2.0 - 1.0;
    return -p.z - proj[3][2] / (z + proj[2][2]);
  }

  vec4 traceReflection(sampler2D lit, vec3 p, vec3 ray, mat4 proj, float rough){
    // Rays towards the camera would mostly sample hidden geometry.
    if (ray.z > -0.03) return vec4(0.0);
    vec2 uv;
    float lo = 0.0;
    float hi = 0.0;
    bool crossed = false;
    for (int i = 0; i < 11; i++) {
      hi += 0.14 + 0.17 * float(i);
      float gap = reflectionGap(p + ray * hi, proj, uv);
      if (any(greaterThan(abs(uv - 0.5), vec2(0.497)))) return vec4(0.0);
      if (gap >= 0.0) {
        crossed = true;
        break;
      }
      lo = hi;
    }
    if (!crossed) return vec4(0.0);

    // Refine just that first crossing. A discontinuity (e.g. a foreground
    // pillar) has no close intersection and fails the thickness test.
    for (int j = 0; j < 4; j++) {
      float mid = (lo + hi) * 0.5;
      if (reflectionGap(p + ray * mid, proj, uv) > 0.0) hi = mid;
      else lo = mid;
    }
    float err = abs(reflectionGap(p + ray * hi, proj, uv));
    float confidence = 1.0 - smoothstep(0.055, 0.17 + hi * 0.012, err);
    vec3 hitN = textureLod(tNormal, uv, 0.0).xyz * 2.0 - 1.0;
    confidence *= smoothstep(0.02, 0.38, -dot(hitN, ray));
    confidence *= smoothstep(0.08, 0.32, hi) * (1.0 - smoothstep(7.0, 10.8, hi));
    vec2 edge = min(uv, 1.0 - uv);
    confidence *= smoothstep(0.005, 0.10, min(edge.x, edge.y));
    confidence *= smoothstep(0.03, 0.24, -ray.z);
    if (confidence <= 0.0) return vec4(0.0);

    // A small conical footprint softens glaze without an HDR mip chain.
    // Limit hot pixels: the deferred fixture term already draws emitters.
    vec2 radius = vec2(proj[0][0], proj[1][1]) * min(0.012, rough * rough * hi * 0.16 / (hi - p.z));
    vec3 c = textureLod(lit, uv, 0.0).rgb * 2.0;
    c += textureLod(lit, uv + radius * vec2(0.87, 0.50), 0.0).rgb;
    c += textureLod(lit, uv + radius * vec2(-0.87, 0.50), 0.0).rgb;
    c += textureLod(lit, uv - radius * vec2(0.0, 1.0), 0.0).rgb;
    return vec4(min(c * 0.2, vec3(3.0)), confidence);
  }
`

export const REFLECT_SURFACES_GLSL = /* glsl */ `
  uniform int uReflections;
  uniform vec3 uUpView;
  uniform mat4 uProj;
  uniform mat4 uCamToWorld;
  uniform float uFogDensity;
  uniform sampler2D tMaterial;
  ${PANEL_IMAGE_GLSL}
  ${REFLECTION_GLSL}

  vec3 reflectSurface(vec3 base, ivec2 px){
    vec4 nr = texelFetch(tNormal, px, 0);
    if (nr.a >= 0.44) return base;
    vec4 material = texelFetch(tMaterial, px, 0);
    if (material.a != 0.0) return base;
    vec3 P = viewPosPx(px, textureSize(tDepth, 0));
    if (P.z < -22.0) return base;
    vec3 N = normalize(nr.rgb * 2.0 - 1.0);
    // Use a narrower normal distribution for the large-scale image than
    // for the specular lobe. Preserve tile bevels and wall directions.
    float up = dot(N, uUpView);
    N = normalize(mix(N, uUpView, 0.64 * smoothstep(0.965, 0.999, up)));
    vec3 view = normalize(P);
    float facing = -dot(N, view);
    if (facing < 0.025) return base;
    vec3 R = reflect(view, N);
    vec3 origin = P + N * (0.022 - P.z * 0.001);
    vec3 panel = panelImage((uCamToWorld * vec4(origin, 1.0)).xyz, mat3(uCamToWorld) * R, nr.a);
    float f0 = mix(0.055, 0.60, material.r);
    float F = f0 + (1.0 - f0) * pow(clamp(1.0 - facing, 0.0, 1.0), 5.0);
    float amount = material.g * (1.0 - smoothstep(0.16, 0.44, nr.a));
    amount *= 1.0 - smoothstep(12.0, 22.0, -P.z);
    amount *= exp(-uFogDensity * uFogDensity * dot(P, P));
    if (uReflections == 2) {
      vec4 hit = traceReflection(tInput, origin, R, uProj, nr.a);
      base = mix(base, hit.rgb, min(0.72, F * amount * hit.a));
    }
    return base + panel * (F * amount * 0.72);
  }
`
