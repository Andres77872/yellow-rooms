import { add, box, column, dir, lift, local, polar, sample, TAU, tube } from './shape.js'

// Reusable fixtures. Only the independent housings and controls are shared.
// A small emissive face marks every manual switch, even during a blackout.
export function switchbox(b, p, heading, name) {
  const at = local(p, heading)
  box(b, 'iron', at(0, -0.21, 0), 0.12, 0.42, 0.29, heading, 'detail')
  box(b, 'signal', at(0.074, 0.076, 0), 0.04, 0.05, 0.16, heading, 'detail')
  tube(b, 'black', [at(0.06, -0.03, 0), at(0.165, -0.126, 0)], 0.025)
  box(b, 'red', at(0.17, -0.15, 0), 0.056, 0.05, 0.15, heading, 'detail')
  b.control(p, name)
}

export function floodlight(b, p, heading = 0, options = {}) {
  const at = local(p, heading)
  const { w = 1.08, color = 0xffe7c5, power = 18, range = 9, circuit = 0, glass = 'fluoro' } = options
  box(b, 'trim', at(0, 0.035, 0), w + 0.12, 0.09, 0.28, heading, 'detail')
  const { cue, order, pattern, down = 0.7, direction, cutoff } = options
  b.lamp(
    lift(p, -0.13),
    color,
    power,
    range,
    { circuit, heading, span: w, size: 0.14, down, cue, order, pattern, direction, cutoff },
    () => {
      for (const sign of [-1, 1]) box(b, glass, at(0, 0, 0.064 * sign), w, 0.055, 0.066, heading, 'detail')
    },
  )
}

export function cage(b, p, heading = 0, power = 13, circuit = 0) {
  const at = local(p, heading)
  b.fixture = true
  tube(b, 'rust', [at(-0.28, 0.17, 0), at(0, 0.17, 0), at(0, 0.1, 0)], 0.036, 8)
  column(b, 'rust', at(0, 0.087, 0), 0.146, 0.065, 12, 'detail', 0.07)
  const winch = b.data.family === 'lattice'
  b.lamp(
    at(0.12, -0.02, 0),
    0xffb969,
    power,
    8,
    { flicker: 0.06, circuit, size: 0.071, cue: winch ? 'winch' : undefined },
    () => column(b, 'bulb', at(0, -0.124, 0), 0.064, 0.212, 10, 'detail'),
  )
  column(b, 'rust', at(0, -0.144, 0), 0.092, 0.023, 10, 'detail')
  for (let k = 0; k < 7; k++) {
    const q = polar(p, (k * TAU) / 7, 0.092)
    tube(b, 'iron', [lift(q, -0.137), lift(q, 0.096)], 0.008, 4, 'detail', false)
  }
  tube(
    b,
    'iron',
    sample(12, (t) => polar(p, t * TAU, 0.098, -0.014)),
    0.008,
    4,
    'detail',
    false,
  )
  b.fixture = false
}

// A real, legible exit landmark in world space, with a walk-up trigger.
export function threshold(b, p, heading, mat = 'iron', width = 1.34, height = 2.26) {
  const at = local(p, heading)
  for (const s of [-1, 1]) box(b, mat, at(0, 0, width * 0.5 * s), 0.24, height, 0.14, heading)
  box(b, mat, at(0, height, 0), 0.26, 0.16, width + 0.14, heading)
  box(b, 'black', p, 0.08, height, width, heading)
  box(b, 'exit', at(0.08, height - 0.24, 0), 0.05, 0.095, width * 0.59, heading, 'detail')
  for (const s of [-1, 1])
    box(b, 'exit', at(0.06, 0.015, width * 0.44 * s), 0.035, height - 0.05, 0.032, heading, 'detail')
  const pos = add(p, dir(heading), 0.77)
  b.lamp(at(0.38, height - 0.32, 0), 0x91ffbc, 8, 5)
  b.effect('exit', at(0.15, height - 0.46, 0), { heading })
  b.exit(pos, p)
  b.mark('Exit', pos)
}

export function model(b, asset, p, yaw, width, height, depth, kind = 'solid') {
  // Use a tight hull for furniture, with a little toe room at the edges.
  // Some GLBs include objects *above* the requested work surface. The
  // desk includes the monitor and lamp, the basin includes its mirror.
  // Use the authored top height, not the bounds of the whole assembly.
  const extent = asset === 'furniture/desk' ? 1.3189867 / 0.76 : asset === 'furniture/sink' ? 1.98 / 0.89 : 1
  b.prop(asset, p, yaw, [width, height * extent, depth])
  if (kind !== 'detail') box(b, null, p, width * 0.95, height, depth * 0.95, yaw, kind)
}
