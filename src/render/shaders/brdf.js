// Output transforms available to the grade pass. AgX and Khronos PBR Neutral
// are ported from three.js r185 ShaderChunk/tonemapping_pars_fragment (MIT),
// minus the renderer's toneMappingExposure (the grade applies exposure).
export const TONEMAP_GLSL = /* glsl */ `
  const mat3 LIN_REC2020_TO_LIN_SRGB = mat3(
    vec3(1.6605, -0.1246, -0.0182),
    vec3(-0.5876, 1.1329, -0.1006),
    vec3(-0.0728, -0.0083, 1.1187)
  );
  const mat3 LIN_SRGB_TO_LIN_REC2020 = mat3(
    vec3(0.6274, 0.0691, 0.0164),
    vec3(0.3293, 0.9195, 0.0880),
    vec3(0.0433, 0.0113, 0.8956)
  );
  vec3 agxContrast(vec3 x){
    vec3 x2 = x * x;
    vec3 x4 = x2 * x2;
    return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
  }
  vec3 toneAgX(vec3 color){
    const mat3 inset = mat3(
      vec3(0.856627153315983, 0.137318972929847, 0.11189821299995),
      vec3(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
      vec3(0.0482516061458583, 0.101439036467562, 0.811302368396859)
    );
    const mat3 outset = mat3(
      vec3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
      vec3(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
      vec3(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405)
    );
    const float minEv = -12.47393;
    const float maxEv = 4.026069;
    color = LIN_SRGB_TO_LIN_REC2020 * color;
    color = inset * color;
    color = max(color, 1e-10);
    color = log2(color);
    color = clamp((color - minEv) / (maxEv - minEv), 0.0, 1.0);
    color = agxContrast(color);
    color = outset * color;
    color = pow(max(vec3(0.0), color), vec3(2.2));
    color = LIN_REC2020_TO_LIN_SRGB * color;
    return clamp(color, 0.0, 1.0);
  }
  vec3 toneNeutral(vec3 color){
    const float start = 0.8 - 0.04;
    const float desat = 0.15;
    float x = min(color.r, min(color.g, color.b));
    float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
    color -= offset;
    float peak = max(color.r, max(color.g, color.b));
    if (peak < start) return color;
    float d = 1.0 - start;
    float newPeak = 1.0 - d * d / (peak + d - start);
    color *= newPeak / peak;
    float g = 1.0 - 1.0 / (desat * (peak - newPeak) + 1.0);
    return mix(color, vec3(newPeak), g);
  }
`
