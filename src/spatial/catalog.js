import { layerAt } from './layers.js'

// Public, stable family IDs are also used for soundtracks and checkpoints. Generation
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

export const worldIds = Object.freeze(Object.keys(worlds))
// Worlds without nets, grates, mirrors or water. A single program draws them.
// The others need a second one for their first picture.
export const solidWorlds = new Set(['office', 'stairwell', 'terminal', 'tower', 'train'])
export const displayNameOf = (id) => Object.hasOwn(worlds, id) ? worlds[id][0].toUpperCase() : ''

// Shared links from the original game selected Office when the family was
// omitted or unknown. Explicit spatial links keep their own default.
export function requestedWorld(params) {
  if (params.has('world')) return worldId(params.get('world'))
  const id = params.get('family')?.trim().toLowerCase()
  return Object.hasOwn(worlds, id) ? id : 'office'
}

export function objective(data) {
  if (data.region) return 'Use the green chevrons to cross into another sector.'
  if (data.family === 'office') {
    return data.exit.p[1] > data.spawn.p[1]
      ? 'Take the service stairs up to Personnel.'
      : 'Take the service stairs down to Reception.'
  }
  if (data.family === 'suburb')
    return (data.dimensions ? '' : 'Cross the channel. ') + `Find the radio attic at ${data.address} Elm Drive.`
  if (data.dimensions) {
    if (data.family === 'poolrooms' && data.storeys.length !== 5)
      return 'Follow the aqueducts to the highest bath. Watch the tide.'
    if (data.family === 'playplace') return 'Climb the play frame to the highest platform.'
    if (data.family === 'theater' && data.storeys.length > 5)
      return 'Find the exit on the lowest scenery store floor.'
    if (data.family === 'train' && data.storeys.length > 3)
      return 'Change trains at the stairs. Find lost luggage on the highest line.'
  }
  return worlds[data.family][1]
}
// Estimate one walk on the actual floors at the initial stop. A bearing
// across a stack of open wells can point just metres away through a slab.
export function walkSummary(data) {
  if (data.region) return 'New sectors load as you approach. Exits advance the run.'
  const path = data.routes[data.cycle.initial]
  let distance = 0
  for (let i = 1; i < path.length; i++) {
    const [x, y, z] = path[i - 1]
    const [u, v, w] = path[i]
    distance += Math.hypot(u - x, v - y, w - z)
  }
  const start = data.dimensions
    ? 'Start on floor ' + (data.storeys.indexOf(layerAt(data.storeys, data.spawn.p[1])) + 1)
    : data.storeys.length + ' sections'
  return start + '  ·  Route A  ·  ' + Math.round(distance) + ' m on foot'
}

export const worldId = (id) => (Object.hasOwn(worlds, id) ? id : 'sewer')
export function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0].toString(36).toUpperCase()
}
