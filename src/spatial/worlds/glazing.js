import { dir, local } from '../shape.js'
import { plate } from '../stock.js'

// A glazed bay anchored at floor level on the finished face of a sealed
// wall. The pane is inside the two jambs. Its coordinates extend the
// building beyond the glass without adding a false walkable threshold.
export function interiorWindow(b, p, heading, width, cold, circuit = 0) {
  const at = local(p, heading)
  const frame = cold ? 'green' : 'skirt'
  const bottom = cold ? 0.39 : 1.01
  const top = cold ? 2.57 : 2.29
  const half = width / 2
  const height = top - bottom
  const centre = (top + bottom) / 2
  const mat = cold ? 'wiredGlass' : 'clerestory'
  const n = Math.ceil(width / (cold ? 0.77 : 1.71))
  const u = dir(heading)
  const draw = () =>
    b.quad(
      mat,
      at(0.032, bottom, -half),
      at(0.032, bottom, half),
      at(0.032, top, half),
      at(0.032, top, -half),
      'detail',
      [
        [-half, bottom],
        [half, bottom],
        [half, top],
        [-half, top],
      ],
    )
  b.lamp(
    at(0.32, centre, 0),
    cold ? 0xabcff9 : 0xffeaa9,
    cold ? 12 : 9,
    6.69,
    {
      span: width * 0.81,
      heading: heading + Math.PI / 2,
      size: 0.35,
      pattern: cold ? 6 : 2,
      circuit,
      cue: cold ? 'index' : 'ballast',
      direction: [u[0], -0.21, u[2]],
      cutoff: 0.092,
    },
    draw,
  )
  for (let j = 0; j <= n; j++) {
    const z = (width * j) / n - half
    const edge = j === 0 || j === n
    plate(b, frame, at(0.052, centre, z), 0.108, height + 0.092, edge ? 0.103 : 0.059, heading)
    plate(b, 'trim', at(0.106, centre, z), 0.013, height, 0.019, heading, false)
  }
  for (const y of [bottom, top, top - 0.33])
    plate(b, frame, at(0.054, y, 0), 0.124, 0.061, width + 0.12, heading)
  plate(b, 'paint', at(0.072, bottom - 0.056, 0), 0.177, 0.061, width + 0.19, heading)
  if (cold) {
    for (let i = 1; i < 12; i++)
      plate(b, 'trim', at(0.047, centre, width * (i / 12 - 0.5)), 0.026, height, 0.019, heading, false)
  } else {
    const r = b.random('blinds ' + p)
    // Each cassette has stopped at a different height. The last strip
    // carries its own thicker hem and remains inside the reveal.
    for (let i = 0; i < n; i++) {
      const z = ((i + 0.5) * width) / n - half
      const count = r.chance(0.29) ? 22 : r.int(5, 14)
      for (let j = 1; j <= count; j++)
        plate(
          b,
          j === count ? frame : 'cream',
          at(0.061, top - 0.055 * j, z),
          0.052,
          j === count ? 0.036 : 0.014,
          width / n - 0.043,
          heading,
          false,
        )
      for (const s of [-1, 1])
        plate(
          b,
          frame,
          at(0.083, top - count * 0.0275, z + ((s * width) / n) * 0.37),
          0.008,
          count * 0.055,
          0.009,
          heading,
          false,
        )
    }
  }
}
