// Opt-in A/B material pass folded into the existing G-buffer draw.
// All distances refer to world metres. Derivative filtering removes
// subpixel trim at distance and never adds an emissive light or shadow.
export const LANDMARK_GLSL = /* glsl */ `
  uniform vec4 uCue;      // position in the chunk and signed edge normal
  uniform vec4 uCueTint;  // linear tint and pattern number
  void applyLandmark(inout vec3 color, inout float roughness, vec3 point, float height, float aa) {
    float kind = uCueTint.a;
    if (kind < 0.5) return;
    if (kind > 7.5) {
      float distanceToEye = length((viewMatrix * vec4(point, 1.)).xyz);
      float fade = smoothstep(8., 26., distanceToEye);
      color = mix(color, uCueTint.rgb * 0.48, 0.28 * fade);
      return;
    }
    vec2 v = point.xz - uZoneOrigin.xz - uCue.xy;
    float across = abs(dot(v, vec2(-uCue.w, uCue.z)));
    float depth = dot(v, uCue.zw);
    float along = abs(depth);
    float floorMask = 1. - step(0.5, uZoneSlot);
    float mask = 0.;
    float amount = 0.55;
    if (kind < 1.5) {
      // A soft worn pool catches one existing threshold.
      mask = 1. - smoothstep(0., 1.65, length(vec2(across, depth + 0.25)));
      mask *= 1. - smoothstep(0.1, 1.4, height);
      amount = 0.17;
    } else if (kind < 2.5) {
      // A repaired carpet panel or a concrete curb joint with two seams.
      float border = max(across - 1.12, abs(depth + 0.42) - 0.36);
      mask = floorMask * (1. - smoothstep(-aa, aa, border));
      amount = 0.36 + 0.32 * (1. - smoothstep(0.012, 0.012 + aa, abs(border)));
    } else if (kind < 3.5) {
      mask = floorMask * (1. - smoothstep(0.02, 0.21, along)) * (1. - smoothstep(1., 1.5, across));
      roughness = mix(roughness, 0.23, mask);
      amount = 0.38;
    } else if (kind < 4.5) {
      // Only the solid side of a verified opening receives a narrow rim.
      float rim = max(across - 1.4, abs(depth + 0.14) - 0.058);
      mask = floorMask * (1. - smoothstep(-aa, aa, rim));
    } else if (kind < 5.5) {
      float plaque = max(across - 0.46, abs(height - 1.52) - 0.15);
      mask = (1. - floorMask) * (1. - smoothstep(-aa, aa, plaque)) * (1. - step(0.18, along));
      amount = 0.42 + 0.35 * step(0.37, across);
    } else if (kind < 6.5) {
      float bar = max(across - 1.36, abs(depth + 0.24) - 0.07);
      mask = floorMask * (1. - smoothstep(-aa, aa, bar));
    } else {
      // One pool under an actual live fixture breaks the repeated rhythm.
      mask = floorMask * (1. - smoothstep(0.2, 1.85, length(v)));
      amount = 0.22;
    }
    color = mix(color, uCueTint.rgb, amount * mask * (1. - smoothstep(0.08, 0.36, aa)));
  }
`
