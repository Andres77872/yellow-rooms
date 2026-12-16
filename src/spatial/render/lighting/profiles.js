// Scene-linear calibration. The camera trim is intentionally much
// smaller than the differences in the architecture, emitter shapes,
// window directions, haze and response to the room clock.
// radiometry: ambient floor, diffuse transport, skylight, direct gain.
// lens: mid-grey target, min/max gain (EV), saturation, white balance mix, AgX toe.
// air: scattering, dust-scale variation, extinction, forward anisotropy.
function profile(radiometry, lens, air, glow, skyTint, shaftGain = 0.82) {
  const [key, minEv, maxEv, saturation, awb, toe] = lens
  return { radiometry, key, minEv, maxEv, saturation, awb, toe, air, glow, skyTint, shaftGain }
}

export const photography = {
  // Old T8 troffers, yellow fibre walls. Protect the white diffusers.
  office: profile(
    [0.171, 1.29, 0, 0.94],
    [0.15, -0.65, 0.86, 0.93, 0.08, 0.018],
    [0.008, 0.17, 0.028, 0.32],
    0.47,
    0xffe2ae,
  ),
  // The orange service cage should not neutralise the blue drain above.
  sewer: profile(
    [0.375, 1.34, 0, 1.19],
    [0.056, -1.05, 1.46, 0.95, 0.04, 0.003],
    [0.032, 0.72, 0.068, 0.48],
    0.68,
    0x94ccf0,
  ),
  tower: profile(
    [0.185, 1.17, 0.88, 1.38],
    [0.201, -1.41, 0.88, 1, 0.06, 0.017],
    [0.011, 0.36, 0.018, 0.66],
    0.38,
    0xf5f8ff,
  ),
  lattice: profile(
    [0.12, 0.91, 0.55, 1.88],
    [0.072, -0.72, 0.46, 0.83, 0.02, 0.011],
    [0.021, 0.78, 0.028, 0.35],
    0.54,
    0xaed6f4,
    1.39,
  ),
  hotel: profile(
    [0.201, 1.25, 0, 1.15],
    [0.1, -0.85, 1.15, 0.91, 0.08, 0.015],
    [0.012, 0.27, 0.032, 0.35],
    0.55,
    0x96caf1,
    1.34,
  ),
  stairwell: profile(
    [0.23, 1.29, 0, 1.15],
    [0.115, -0.74, 1.12, 0.82, 0.06, 0.013],
    [0.013, 0.24, 0.035, 0.34],
    0.44,
    0x98d8f2,
  ),
  nightlot: profile(
    [0.208, 1.23, 0.47, 1.23],
    [0.068, -1.2, 1.13, 0.89, 0.05, 0.009],
    [0.018, 0.61, 0.017, 0.69],
    0.78,
    0x8facdf,
  ),
  showroom: profile(
    [0.21, 1.28, 0, 1.12],
    [0.135, -0.95, 1.19, 0.88, 0.14, 0.011],
    [0.011, 0.18, 0.029, 0.36],
    0.43,
    0xd4edff,
  ),
  poolrooms: profile(
    [0.34, 1.76, 1.05, 1.27],
    [0.25, -0.7, 1.141, 0.96, 0.04, 0.017],
    [0.022, 0.39, 0.024, 0.51],
    0.71,
    0xbcfaff,
    2.48,
  ),
  babel: profile(
    [0.26, 1.56, 0, 1.19],
    [0.089, -0.72, 1.22, 0.93, 0.06, 0.012],
    [0.019, 0.57, 0.042, 0.4],
    0.53,
    0x95c5ef,
    2.7,
  ),
  suburb: profile(
    [0.239, 1.04, 0.96, 1.22],
    [0.11, -1.33, 0.89, 1.05, 0.015, 0.01],
    [0.009, 0.42, 0.013, 0.63],
    0.48,
    0xffc5a4,
  ),
  terminal: profile(
    [0.176, 1.3, 0.85, 1.22],
    [0.172, -1.22, 1.1, 1.04, 0.045, 0.015],
    [0.012, 0.16, 0.016, 0.56],
    0.54,
    0xfbe5bc,
    1.08,
  ),
  theater: profile(
    [0.302, 1.62, 0, 1.23],
    [0.061, -1.11, 1.34, 0.91, 0.06, 0.008],
    [0.031, 0.62, 0.034, 0.52],
    0.61,
    0xffdbb9,
  ),
  playplace: profile(
    [0.263, 1.55, 0, 1.21],
    [0.091, -0.86, 1.31, 1, 0.05, 0.012],
    [0.015, 0.33, 0.033, 0.41],
    0.58,
    0xfcc4a5,
  ),
  train: profile(
    [0.238, 1.2, 0, 1],
    [0.148, -0.86, 1.1, 0.84, 0.12, 0.009],
    [0.008, 0.16, 0.04, 0.31],
    0.53,
    0xafdce4,
  ),
  house: profile(
    [0.221, 1.42, 0, 1.14],
    [0.111, -0.92, 1.14, 0.88, 0.1, 0.013],
    [0.013, 0.31, 0.026, 0.36],
    0.52,
    0x8fbbff,
  ),
  funhouse: profile(
    [0.178, 1.15, 0, 1.03],
    [0.085, -0.87, 1.02, 0.97, 0.08, 0.012],
    [0.021, 0.38, 0.031, 0.49],
    0.61,
    0xffc591,
  ),
}
