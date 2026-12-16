import { angle, box, column, lerp, lift, local, polar, sample, TAU, tube } from '../shape.js'
import { floodlight, model, switchbox, threshold } from '../kit.js'
import { stairs } from '../stairs.js'

function fireDoor(b, p, a, level) {
  const at = local(p, a)
  box(b, 'plaster', at(-0.56, -0.16, 0), 1.03, 2.87, 1.53, a, 'detail')
  box(b, 'green', p, 0.11, 2.23, 1.29, a)
  box(b, 'glass', at(0.069, 1.14, 0.19), 0.034, 0.82, 0.46, a, 'detail')
  box(b, 'trim', at(0.104, 0.89, 0), 0.069, 0.056, 1.07, a, 'detail')
  for (const s of [-1, 1]) box(b, 'skirt', at(0.032, 0, s * 0.66), 0.18, 2.32, 0.085, a)
  box(b, 'skirt', at(0.032, 2.23, 0), 0.18, 0.1, 1.37, a)
  box(b, 'signal', at(0.096, 2.38, 0), 0.061, 0.089, 0.41, a, 'detail')
  b.sign(at(0.085, 1.38, -0.32), a, 0.44, level, 'FIRE STAIRS', 'safety')
}

function enclosure(b, core, h, sides, radius, facing, top) {
  // Chamfered fire walls sit behind the stair stringers. Opaque sills,
  // pebbled glass strips and pipe risers continue over several storeys.
  const turn = TAU / sides
  const length = 2 * radius * Math.sin(turn / 2)
  const station = radius * Math.cos(turn / 2) + 1.39
  for (let i = 0; i < sides; i++) {
    const a = facing + turn * (i + 0.5)
    const p = polar(core, a, station)
    const at = local(p, a)
    const width = length + 2 * 1.4 * Math.tan(turn / 2)
    const opening = i === 0 || i === sides - 1
    for (let y = 0; y < top - 1; y += h) {
      const start = opening ? (i === 0 ? 2.8 : 0) : 0,
        end = opening ? (i === 0 ? 0 : 2.8) : 0
      const span = width - start - end,
        z = (start - end) / 2
      box(b, 'green', at(0, y - 1.6, z), 0.16, 2.58, span, a, 'detail')
      box(b, 'plaster', at(0, y + 0.98, z), 0.17, h - 2.58, span, a, 'detail')
      box(b, 'trim', at(-0.082, y + 0.98, z), 0.052, 0.035, span, a, 'detail')
      if (opening) {
        const sign = i === 0 ? -1 : 1
        box(b, 'green', at(0, y - 1.6, sign * (width / 2 - 1.4)), 0.17, 1.58, 2.81, a, 'detail')
      }
      if (!opening) {
        const q = at(-0.123, y + 0.36, 0)
        b.lamp(
          at(-0.51, y + 1.55, 0),
          0xadcefe,
          12.1,
          6.75,
          {
            pattern: 6,
            span: 1.98,
            size: 0.43,
            heading: a + Math.PI * 0.5,
            direction: [-Math.cos(a), -0.17, -Math.sin(a)],
            cutoff: 0.096,
          },
          () => box(b, 'frost', q, 0.07, 2.24, 2.35, a, 'detail'),
        )
        for (let j = -5; j <= 5; j++)
          box(b, 'trim', at(-0.19, y + 0.36, j * 0.23), 0.056, 2.24, 0.027, a, 'detail')
      }
    }
    if (!opening) column(b, 'red', at(-0.31, -1.2, -2.55), 0.093, top + 3.69, 9, 'detail')
  }
  const edge = radius + 1.58 / Math.cos(Math.PI / sides)
  column(b, 'ceiling', lift(core, top - 0.37), edge, 0.28, sides, 'detail', edge, facing)
  column(b, 'black', lift(core, -1.63), edge, 0.33, sides, 'detail', edge, facing)
}

function passage(b, p, heading, span, i, k, below) {
  const at = local(p, heading)
  const w = i % 2 ? 1.4 : 1.22
  const end = span - 1.24
  box(b, 'marble', at(end * 0.5, -0.16, 0), end, 0.16, w * 2, heading, 'floor')
  box(b, 'ceiling', at(end * 0.5, 2.81, 0), end, 0.13, w * 2, heading)
  for (const s of [-1, 1]) {
    box(b, 'green', at(end * 0.5, 0, w * s), end, 0.92, 0.099, heading)
    box(b, 'pane', at(end * 0.5, 0.92, w * s), end, 1.92, 0.081, heading, 'glass')
    for (let j = 0; j < 5; j++)
      box(b, 'trim', at((j * end) / 4, 0.91, w * s), 0.067, 1.91, 0.127, heading, 'detail')
    tube(b, 'trim', [at(0, 1.02, (w - 0.16) * s), at(end, 1.02, (w - 0.16) * s)], 0.047)
  }
  // Real down flights are recognisable from the shared landing, before
  // crossing the glass bridge. The letter is stable when numbers repeat.
  if (k) {
    b.sign(
      at(0.22, 2.33, 0),
      heading + Math.PI,
      1.39,
      'SHAFT  ' + 'ABCD'[i],
      below ? 'STAIRS DOWN' : 'INTERRUPTED',
      below ? 'safety' : 'warning',
    )
    for (const side of [-1, 1]) {
      const led = at(0.37, 2.04, w * 0.74 * side)
      box(b, below ? 'exit' : 'signal', led, 0.087, 0.26, 0.076, heading, 'detail')
    }
  }
  if (i === 0 || i === 2) {
    for (const s of [-1, 1]) {
      const joints = sample(10, (t) => at(t * end, 2.59 + 0.087 * Math.cos(t * 6.28), s * w * 0.68))
      tube(b, i === 0 ? 'red' : 'rust', joints, i === 0 ? 0.071 : 0.106, 7)
      for (let j = 1; j < 10; j += 3) column(b, 'trim', joints[j], 0.044, 0.33, 7, 'detail')
    }
  } else {
    for (let j = 0; j < 5; j++)
      for (const side of [-1, 1]) {
        const a = at((j * end) / 5, j % 2 ? 1.04 : 2.69, side * (w + 0.12))
        const c = at(((j + 1) * end) / 5, j % 2 ? 2.69 : 1.04, side * (w + 0.12))
        tube(b, 'trim', [a, c], 0.062, 5)
      }
  }
  const code = 'ABCD'[i] + '.' + String(k).padStart(2, '0')
  b.sign(at(end - 0.33, 2.38, 0), heading + Math.PI, 1.24, code, 'FIRE ESCAPE', 'safety')
  box(b, 'green', at(end - 0.27, 2.14, 0), 0.12, 0.69, w * 2, heading)
  b.prop('props/emergency-light', at(0.27, 2.48, 0), heading - Math.PI / 2, 0.92)
  floodlight(b, at(end * 0.41, 2.66, 0), heading + Math.PI / 2, { power: 14, circuit: k % 2 })
  if ((k + i) % 3 === 1) {
    b.prop('props/public-address-horn', at(end * 0.64, 2.02, w - 0.33), heading, 0.91)
    b.effect('pa', at(end * 0.64, 2.04, w - 0.33))
  }
}

function transfer(b, k, h, r) {
  const p = [0, h * k, 0],
    w = 6.21
  box(b, 'marble', lift(p, -0.18), w * 2, 0.18, w * 2, 0, 'floor')
  box(b, 'ceiling', lift(p, 3.21), w * 2, 0.16, w * 2)
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4,
      at = local(p, a)
    for (const s of [-1, 1]) {
      box(b, 'green', at(w, 0, 3.87 * s), 0.19, 0.91, 4.75, a)
      box(b, 'plaster', at(w, 0.91, 3.87 * s), 0.18, 2.42, 4.75, a)
    }
    box(b, 'plaster', at(w, 2.8, 0), 0.19, 0.46, 3.31, a)
    const pylon = at(4.52, 0, -4.52)
    if ((k + i) % 3 === 0) {
      model(b, 'furniture/cabinet', pylon, a, 1.36, 2.15, 0.71)
      model(b, 'street/wheelie_bin', at(5.21, 0, -3.12), a, 0.62, 1.13, 0.79)
      for (let u = 0; u < 4; u++) box(b, 'wood', at(3.69, 0.23 * u, -4.53), 0.62, 0.23, 0.52, a - 0.08 * u)
    } else if ((k + i) % 3 === 1) {
      model(b, 'props/lift-landing', at(w - 0.19, 0, -3.24), a - Math.PI / 2, 1.82, 2.51, 0.32)
      b.prop('props/call-panel', at(w - 0.29, 1.03, -4.51), a - Math.PI / 2)
      b.sign(at(w - 0.21, 2.76, -3.24), a + Math.PI, 0.97, 'OUT OF ORDER', 'LIFT ' + (i + 1), 'warning')
    } else {
      model(b, 'street/bench', at(5.47, 0, -3.59), a - Math.PI / 2, 2.25, 0.84, 0.71)
      b.prop('props/poster-frame', at(6.03, 1.23, -3.59), a - Math.PI / 2, 1.13)
      b.prop('props/ball-of-thread', at(4.72, 0.002, -3.21))
    }
    b.lamp(at(3.83, 2.83, 0.48), 0xd4effc, 13, 9, { circuit: (k + i) % 3 })
  }
  if (!k) {
    threshold(b, [0, 0, 0], r.int(0, 3) * Math.PI * 0.5, 'green')
    return
  }
  // Two landings can be joined directly or via the side bays.
  // The shutter never seals off a stairwell.
  const a = (r.int(0, 3) * TAU) / 4,
    at = local(p, a)
  for (const s of [-1, 1]) {
    box(b, 'plaster', at(0, 0, s * 2.25), r.range(0.42, 1.03), 3.31, 2.09, a)
    switchbox(b, at(0.58, 1.17, s * 1.67), a, 'Hold fire shutter')
    b.sign(at(0.57, 2.07, s * 1.94), a, 1.03, 'L ' + String(k).padStart(2, '0'), 'TRANSFER', 'blue')
  }
  b.motion({ joint: 'door' + (k % 2), delta: [0, 2.76, 0], reverse: !!(k % 2) }, () => {
    box(b, 'iron', p, 0.13, 2.68, 2.5, a)
    for (let j = 0; j < 13; j++) box(b, 'trim', at(0, 0.211 * j, 0), 0.17, 0.045, 2.53, a, 'detail')
  })
  b.effect('winch', at(0.1, 2.6, 1.28))
}

export function stairwell(b) {
  const r = b.random('fire escapes')
  const turns = r.int(10, 13) + Math.min(4, Math.floor(b.data.level * 0.5))
  const h = r.range(4.24, 4.72),
    top = turns * h
  Object.assign(b.data, {
    variant: 'Four shafts · ' + (turns + 1) + ' landings',
    surface: 'tile',
    spacing: 0.35,
    climate: {
      sky: 0x495b76,
      horizon: 0x2a3544,
      weather: [141, 0, 0.48, 0.76],
      fog: 0x415056,
      density: 0.043,
      ambient: 0xc4cfda,
      bounce: 0xb7ac94,
      intensity: 0.39,
    },
    cycle: { initial: 0, period: 46, travel: 3.4, warning: 6, names: ['Even floors', 'Odd floors'] },
  })
  // Every interval has two or three complete flights. A compulsory change
  // of shaft interrupts any run of three consecutive descents.
  const links = []
  let pair = r.shuffle([0, 1, 2, 3])
  for (let k = 0; k <= turns; k++) {
    if (!k || k % 3 === 0) pair = r.shuffle([0, 1, 2, 3])
    links.push(k % 3 === 2 ? pair.slice(2) : k % 3 === 1 ? [pair[0], pair[2], pair[3]] : pair.slice(0, 2))
    b.storey(k ? 'Transfer ' + k : 'Lower concourse', k * h)
    transfer(b, k, h, r)
  }
  const initial = r.pick(links[turns - 1])
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4,
      side = r.pick([-1, 1]),
      sides = r.pick([3, 4, 5])
    const radius = r.range(8.21, 9.39) / (2 * Math.sin(Math.PI / sides))
    const reach = r.range(7.46, 12.52)
    const core = polar([0, 0, 0], a, 6 + reach + radius)
    const point = (k, j = 0) =>
      polar(core, a + Math.PI + (side * j * TAU) / sides, radius, (k + j / sides) * h)
    enclosure(b, core, h, sides, radius, a + Math.PI, top + 3)
    for (let k = 0; k <= turns; k++) {
      const landing = point(k)
      column(b, 'marble', lift(landing, -0.18), 1.76, 0.18, 24, 'floor')
      passage(b, polar([0, h * k, 0], a, 6), a, reach, i, k, k && links[k - 1].includes(i))
      // The delay relay still burns on an empty landing after you leave it.
      b.lamp(lift(landing, 2.51), 0xfff4d2, 25, 7, {
        sensor: true,
        down: 0.84,
        span: 0.74,
        heading: a,
        size: 0.16,
      })
      b.effect('relay', lift(landing, 2.73))
      b.mark('Stair ' + 'ABCD'[i] + ' / ' + k, landing)
      if (i === initial && k === turns) {
        b.start(polar(landing, a + Math.PI + 0.17, 0.51), point(k - 1, sides - 1))
        b.data.spawn.pitch = -0.24
      }
      if (k === turns) continue
      if (!links[k].includes(i)) {
        const q = polar(landing, a, 1.41)
        model(b, 'furniture/rack', q, a - Math.PI / 2, 1.24, 1.61, 0.45)
        b.sign(
          lift(polar(landing, a, 1.15), 1.17),
          a + Math.PI,
          0.87,
          'CLOSED',
          'NO THROUGH ACCESS',
          'warning',
        )
        continue
      }
      for (let j = 1; j <= sides; j++) {
        const v = point(k, j - 1),
          p = point(k, j),
          angleTo = angle(v, p)
        const head = angle(core, p)
        const from = polar(v, angleTo, 1.43),
          to = polar(p, angleTo + Math.PI, 1.43)
        stairs(b, from, to, r.range(1.63, 2.06), 'marble', 'green')
        if (j !== sides) {
          column(b, 'marble', lift(p, -0.18), 1.76, 0.18, 24, 'floor')
          fireDoor(b, polar(p, head, 1.44), head + Math.PI, String(k).padStart(2, '0') + ' / ' + 'ABCD'[i])
          if ((j + k) % 3 === 0)
            model(b, 'stairwell/standpipe', polar(p, head + 0.89, 1.42), head, 0.41, 1.51, 0.42)
          else b.prop('stairwell/doorstop', polar(p, head - 0.41, 1.04), head)
        }
        if ((j + k) % 2)
          floodlight(b, lift(lerp(from, to, 0.5), h - 1.27), angleTo, {
            w: 1.63,
            power: 10,
            circuit: 1 + (k % 2),
          })
        b.lamp(lift(p, 2.48), 0xffe1ba, 10.7, 7, { circuit: j % 3 === 0 ? 0 : 1 + (k % 2) })
      }
    }
  }
}
