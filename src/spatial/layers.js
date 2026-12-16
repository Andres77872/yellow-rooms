// Slice the physical volume between adjacent *named* elevations. These may
// be irregularly spaced (landings, tiered pools, streets and half-levels).
export function band(storeys, i) {
  const y = storeys[i].y
  return {
    bottom: i ? (y + storeys[i - 1].y) / 2 : -1000,
    top: i + 1 < storeys.length ? (y + storeys[i + 1].y) / 2 : 1000,
  }
}

export function layerAt(storeys, y) {
  const index = storeys.findIndex((s, i) => i + 1 === storeys.length || y < (s.y + storeys[i + 1].y) / 2)
  return storeys[index]
}

export function locationAt(data, p) {
  const { garage, storeys } = data
  if (garage && (p.z < garage.minZ || p.z > garage.maxZ || Math.abs(p.x) > garage.halfWidth))
    return 'Floodplain'
  if (data.family === 'suburb') {
    const house = data.homes.find(
      (h) => Math.abs(h.p[0] - p.x) < h.wide && Math.abs(h.p[2] - p.z) < h.depth,
    )
    if (house) {
      const n = Math.round((p.y - house.p[1]) / house.height)
      return house.number + '  /  ' + (n === 2 ? 'Attic' : n === 1 ? 'Upstairs' : 'Entrance')
    }
    return Math.abs(p.x) < 9.4 ? 'Storm channel' : p.z < data.turnaround ? 'Turnaround' : 'Elm Drive'
  }
  const s = layerAt(storeys, p.y)
  return s?.name ?? ''
}

export function compassText(distance, elevation) {
  const d = Math.round(distance) + ' m direct'
  return Math.abs(elevation) < 1.7
    ? d
    : d + ' · ' + Math.round(Math.abs(elevation)) + ' m ' + (elevation > 0 ? 'above' : 'below')
}
