// 'level' is the expedition number. 'levels' counts floors within it.
// Each native generator translates the size into its own spans and counts.
export const MIN_LEVELS = 3
export const MAX_LEVELS = 21
export const SIZES = {
  small: { title: 'Small', step: -1 },
  medium: { title: 'Medium', step: 0 },
  large: { title: 'Large', step: 1 },
  'extra-large': { title: 'Extra Large', step: 0, infinite: true },
}

export function dimensions(input = {}) {
  const size = typeof input.size === 'string' && Object.hasOwn(SIZES, input.size) ? input.size : 'medium'
  const n = Number(input.levels)
  // With no explicit count, preserve the family's seeded architecture.
  const levels =
    input.levels != null && input.levels !== '' && Number.isInteger(n)
      ? Math.max(MIN_LEVELS, Math.min(n, MAX_LEVELS))
      : null
  return { size, levels }
}

export function validDimensions(input) {
  return (
    !!input &&
    typeof input.size === 'string' &&
    Object.hasOwn(SIZES, input.size) &&
    Number.isInteger(input.levels) &&
    input.levels >= MIN_LEVELS &&
    input.levels <= MAX_LEVELS
  )
}

export function sameDimensions(a, b) {
  return a?.size === b?.size && a?.levels === b?.levels
}

// Horizontal projection of walkable faces, counting stacked surfaces
// independently. Lapped landings make this a survey estimate.
export function floorArea(bodies) {
  let twiceArea = 0
  for (const { kind, position: p } of bodies) {
    if (kind !== 'floor') continue
    for (let i = 0; i < p.length; i += 9) {
      const dx = p[i + 3] - p[i],
        dz = p[i + 5] - p[i + 2]
      const ux = p[i + 6] - p[i],
        uz = p[i + 8] - p[i + 2]
      twiceArea += Math.abs(dx * uz - dz * ux)
    }
  }
  return twiceArea / 2
}

export function footprint({ size, levels }, area) {
  if (SIZES[size].infinite) return 'Infinite area  ·  Experimental'
  if (area && levels) {
    const metres = (n) => Math.round(n).toLocaleString('en-US') + ' m²'
    return '≈ ' + metres(area / levels) + ' avg.  ·  ' + metres(area) + ' total'
  }
  return SIZES[size].title + ' floor area' + (levels ? '  ·  ' + levels + ' floors' : '')
}

export function middle(levels) {
  return Math.floor(levels / 2)
}

export function validRegion(region) {
  return (
    !!region &&
    [region.x, region.z].every((n) => Number.isSafeInteger(n) && Math.abs(n) < Number.MAX_SAFE_INTEGER - 2)
  )
}
