// Public, stable family ids are shared with the classic catalogue. Generation
// itself lives exclusively in a worker, not in the menu or the render loop.
export const worlds = {
  office: ['Office', 'Look for the service stairs beyond the filing rooms.'],
  sewer: ['Sewer', 'Descend to the outfall. Take the spillway or risk a low siphon.'],
  tower: ['Tower', 'Cross the plant rooms. Reach the last rooftop above the transmitters.'],
  lattice: ['Lattice', 'Climb the hanging spans. A basket crosses the lower void.'],
  hotel: ['Hotel', 'Find the upper suites past the winter garden. The lift stops short.'],
  stairwell: ['Stairwell', 'Change shafts at the landings. Reach the lower concourse.'],
  nightlot: ['Night Lot', 'Cross the flooded lot. Find the pay booth on the roof.'],
  showroom: ['Showroom', 'Cut behind the displays. Leave through order collection.'],
  poolrooms: ['Poolrooms', 'Follow the elevated baths to the diving hall. Watch the tide.'],
  babel: ['Library', 'Take the sloping bridges between wells to the highest stacks.'],
  suburb: ['Suburb', 'Cross the drainage channel. Look for the radio attic.'],
  terminal: ['Terminal', 'Find a transfer gate. Follow the skywalk to the last flight.'],
  theater: ['Theater', 'Cross the lighting bridges. Get below the stage to the scene dock.'],
  playplace: ['Playplace', 'Descend into the party hall. Climb to the top of the play frame.'],
  train: ['Train', 'Change at the ticket hall. Cross the night train to lost luggage.'],
  house: ['House', 'Climb to the loft. The clock changes where the wardrobes lead.'],
  funhouse: ['Funhouse', 'Climb past the carousel. Find the last turn behind the glass.'],
}

export function objective(data) {
  if (data.family === 'office') {
    return data.exit.p[1] > data.spawn.p[1]
      ? 'Take the service stairs up to Personnel.'
      : 'Take the service stairs down to Reception.'
  }
  if (data.family === 'suburb')
    return `Cross the channel. Find the radio attic at ${data.address} Elm Drive.`
  return worlds[data.family][1]
}
// Estimate one walk on the actual floors at the initial stop. A bearing
// across a stack of open wells can point just metres away through a slab.
export function walkSummary(data) {
  const path = data.routes[data.cycle.initial]
  let distance = 0
  for (let i = 1; i < path.length; i++) {
    const [x, y, z] = path[i - 1]
    const [u, v, w] = path[i]
    distance += Math.hypot(u - x, v - y, w - z)
  }
  return data.storeys.length + ' sections  ·  Route A  ·  ' + Math.round(distance) + ' m on foot'
}

export const worldId = (id) => (Object.hasOwn(worlds, id) ? id : 'sewer')
export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()
}
