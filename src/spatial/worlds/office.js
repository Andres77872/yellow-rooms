import { angle, box, column, dist, lerp, lift, local, polar, tube, wall } from '../shape.js'
import { model, switchbox, threshold } from '../kit.js'
import { beam, collar, pin, plate } from '../stock.js'
import { interiorWindow } from './glazing.js'

import { fabric } from '../fabric.js'
import { stairs } from '../stairs.js'
import { slab } from '../slab.js'

// A suspended queue display. Both sides of every bay call the same
// ticket when the records wall retracts. The take-a-number machines
// have long since been removed from the carpet.
function waitingRoom(b, at, a, h) {
  for (const s of [-1, 1]) {
    const x = 1.88 * s
    for (const y of [h - 0.196, h - 0.362]) plate(b, 'cream', at(x, y, 0), 0.527, 0.179, 3.14, a)
    plate(b, 'veneer', at(x, h - 0.46, 0), 0.57, 0.041, 3.09, a)
    for (const t of [-1, 1]) {
      const z = t * 1.51
      plate(b, 'skirt', at(x, 0.919, z), 0.853, 0.068, 0.817, a, false)
      for (const u of [-1, 1])
        plate(b, 'cream', at(x - s * 0.416, h * 0.5, z + u * 0.343), 0.038, h, 0.047, a, false)
      beam(b, 'trim', at(x, h - 0.063, z), at(x * 0.29, h - 0.063, z), 0.103, 0.126)
      pin(b, 'trim', at(x * 0.29, h - 0.063, z), at(x * 0.29, 2.411, z), 0.021)
    }
    for (const t of [-1, 1]) {
      const atZ = s * 1.51
      const z = atZ + t * 0.091
      b.effect('sign', at(0, 2.276, z), {
        heading: a + (t * Math.PI) / 2,
        width: 1.41,
        messages: [
          { name: 'PLEASE WAIT', sub: 'CLAIMS   /   WINDOW 03', style: 'service' },
          { name: 'NOW SERVING', sub: 'TICKET   03', style: 'theatre' },
          { name: '03', sub: '', style: 'theatre' },
        ],
      })
    }
    const q = at(0, 2.276, s * 1.51)
    plate(b, 'veneer', q, 1.58, 0.487, 0.156, a)
    for (const i of [-1, 1]) collar(b, 'trim', at(i * 0.55, 2.517, s * 1.51), [0, 1, 0], 0.059, 0.061)
  }
}

// One floor has been sublet. The same light is still burning several
// offices back, even when the records wall closes over the passage.
function clerks(b, a, c, h, thickness, heading) {
  const mid = polar(lerp(a, c, 0.5), heading, thickness / 2)
  const at = local(mid, heading)
  const r = b.random('unclaimed ' + mid)
  const w = Math.min(6.82, dist(a, c) - 1.57)
  interiorWindow(b, mid, heading, w, false, r.pick([0, 0, 1, 2]))
  plate(b, 'veneer', at(0.108, 0.921, 0), 0.254, 0.07, w + 0.24, heading)
  for (let j = -1; j <= 1; j++) {
    const z = j * w * 0.41
    plate(b, 'skirt', at(0.044, 0.53, z), 0.097, 0.84, 0.081, heading)
    plate(b, 'skirt', at(0.093, 0.85, z), 0.196, 0.09, 0.081, heading, false)
  }
  const forms = r.int(3, 8)
  for (let i = 0; i < forms; i++) {
    const z = r.range(-0.34, 0.34) * w
    plate(
      b,
      'cream',
      at(0.107, 0.958 + i * 0.0006, z),
      0.205,
      0.004,
      0.293,
      heading + r.range(-0.21, 0.21),
      false,
    )
  }
  const sign = w * 0.5 - 0.91
  plate(b, 'skirt', at(0.061, 2.17, sign), 0.131, 0.292, 1.01, heading, false)
  b.sign(at(0.131, 2.17, sign), heading, 0.96, 'CLAIMS', 'WINDOW 03', 'blue')
  plate(b, 'trim', at(0.052, (h + 2.33) * 0.5, sign), 0.094, h - 2.31, 0.038, heading, false)
}

// The shadow left by a stripped work station. Blank pads, torn corners
// and twin tracks run under the remaining carpet tiles and into the bay.
function traces(b, p, a) {
  const at = local(p, a)
  const r = b.random('lease removed ' + p)
  const x = r.pick([-1, 1]) * 2.84
  for (let i = -1; i <= 1; i++) {
    const z = i * 2.09
    for (const u of [-0.38, 0.38]) {
      plate(b, 'skirt', at(x + u, 0.002, z), 0.024, 0.003, 1.83, a, false)
      for (const s of [-1, 1]) plate(b, 'skirt', at(x + u, 0.004, z + s * 0.91), 0.12, 0.005, 0.083, a, false)
    }
    if (r.chance(0.76)) {
      const c = at(x, 0.007, z - 0.42)
      plate(b, 'trim', c, 0.263, 0.014, 0.186, a, false)
      plate(b, 'black', lift(c, 0.008), 0.19, 0.009, 0.117, a, false)
      for (let j = 0; j < 2; j++) {
        const v = z - 0.42 + j * 0.053
        tube(
          b,
          'black',
          [
            at(x, 0.009, v),
            at(x + 0.11, 0.046, v),
            at(x + 0.26, 0.012, v + 0.19),
            at(x + 0.23, 0.011, v + 0.31),
            at(x + 0.05, 0.011, v + 0.34 + j * 0.15),
          ],
          0.008,
          6,
        )
      }
    }
  }
}

function partition(b, a, c, h, thickness = 0.22) {
  wall(b, 'paper', a, c, h, thickness)
  // Extend each cap beyond the paper face. Coplanar end grain would
  // flicker at the ends of partitions during a turn.
  const middle = lerp(a, c, 0.5),
    bearing = angle(a, c),
    length = dist(a, c)
  box(b, 'skirt', lift(middle, 0.002), length + 0.056, 0.124, thickness + 0.055, bearing, 'detail')
  box(b, 'paint', lift(middle, h - 0.044), length + 0.034, 0.042, thickness + 0.037, bearing, 'detail')
  const at = local(middle, bearing)
  if (!b.group && length > 1.4) {
    const n = Math.ceil(length / 2.51)
    for (const s of [-1, 1]) {
      const z = s * (thickness / 2 + 0.008)
      for (let j = 0; j <= n; j++)
        plate(b, 'cream', at((j / n - 0.5) * (length - 0.054), h * 0.5, z), 0.029, h - 0.072, 0.024, bearing, false)
      plate(b, 'skirt', at(0, h - 0.084, z), length, 0.026, 0.048, bearing, false)
    }
  }
  if (Math.abs(c[0] - a[0]) + Math.abs(c[2] - a[2]) > 4) {
    const along = a[2] === c[2]
    const x = (a[0] + c[0]) * 0.5,
      z = (a[2] + c[2]) * 0.5
    box(
      b,
      'plastic',
      [x + (along ? 0 : thickness * 0.5), a[1] + 0.235, z + (along ? thickness * 0.5 : 0)],
      along ? 0.126 : 0.045,
      0.133,
      along ? 0.045 : 0.126,
      0,
      'detail',
    )
    b.relief(12, () => {
      const at = local(middle, along ? Math.PI / 2 : 0)
      for (const y of [0.275, 0.33])
        for (const z of [-0.018, 0.018])
          plate(b, 'black', at(thickness / 2 + 0.024, y, z), 0.004, 0.022, 0.007, along ? Math.PI / 2 : 0)
    })
  }
}

function panel(b, x, z, h, circuit = 0) {
  const mat = circuit === 2 ? 'reserve' : circuit === 1 ? 'tube' : 'fluoro'
  box(b, 'skirt', [x, h - 0.055, z], 1.24, 0.05, 0.63, 0, 'detail')
  for (const s of [-1, 1]) {
    plate(b, 'paint', [x, h - 0.064, z + s * 0.3], 1.23, 0.061, 0.042, 0, false)
    plate(b, 'paint', [x + s * 0.6, h - 0.065, z], 0.031, 0.064, 0.59, 0, false)
  }
  // The old tubes and the reserve bank sit behind the same louvres.
  const tint = circuit === 2 ? 0xd8eee2 : Math.round(x + z) % 5 ? 0xfff2bf : 0xf4ffe2
  b.lamp(
    [x, h - 0.15, z],
    tint,
    23,
    8.2,
    { flicker: 0.041, circuit, cue: 'ballast', span: 1.17, size: 0.275, down: 0.68 },
    () => box(b, mat, [x, h - 0.072, z], 1.17, 0.021, 0.566, 0, 'detail'),
  )
  for (let i = -5; i <= 5; i++)
    box(b, 'trim', [x + i * 0.097, h - 0.076, z], 0.008, 0.008, 0.557, 0, 'detail')
}

function archive(b, cx, y0, z, h, reverse, spanX, spanZ) {
  // Preserve a perimeter aisle even in the smallest lease and with the
  // archive doors shut. That aisle may be the only way through this bay.
  const width = Math.min(4.48, spanX / 2 - 1.69)
  const depth = Math.min(4, spanZ / 2 - 1.69)
  const at = (x, y, d) => [cx + x, y0 + y, z + d]
  for (const s of [-1, 1]) {
    partition(b, at(-width, 0, s * depth), at(-0.96, 0, s * depth), h)
    partition(b, at(0.96, 0, s * depth), at(width, 0, s * depth), h)
    partition(b, at(-width, 0, s * depth), at(-width, 0, s * 1.11), h)
    partition(b, at(width, 0, s * depth), at(width, 0, s * 0.94), h)
    for (const d of [0.75 * depth, -0.75 * depth, 0.39 * depth, -0.39 * depth])
      model(b, 'furniture/cabinet', at(s * 2.61, 0, d), (s * Math.PI) / 2, 0.97, 2.03, 0.71)
  }
  for (const x of [-width, width]) {
    box(b, 'pane', at(x, 0.91, 0), 0.072, 1.52, 2.35, 0, 'glass')
    box(b, 'skirt', at(x, 0, 0), 0.14, 0.91, 2.29)
    for (let k = -5; k <= 5; k++) box(b, 'trim', at(x, 0.91, k * 0.19), 0.036, 1.5, 0.024, 0, 'detail')
  }
  // The glazed partition slides fully into the pocket behind the wall.
  b.motion({ delta: [reverse ? -2.19 : 2.19, 0, 0] }, () => {
    const p = at(0, 0, depth)
    box(b, 'veneer', p, 1.94, 2.43, 0.096)
    box(b, 'glass', lift(p, 1.1), 1.71, 0.96, 0.115, 0, 'detail')
    box(b, 'trim', at(0.61, 0.94, depth + 0.11), 0.35, 0.041, 0.15, 0, 'detail')
    for (const s of [-1, 1]) {
      plate(b, 'trim', at(0, 1.58 + s * 0.5, depth + 0.069), 1.81, 0.052, 0.031, 0, false)
      plate(b, 'trim', at(s * 0.872, 1.58, depth + 0.069), 0.048, 1.03, 0.031, 0, false)
      plate(b, 'skirt', at(s * 0.91, 0.69, depth + 0.054), 0.042, 1.29, 0.029, 0, false)
    }
    for (let j = 0; j < 13; j++)
      plate(b, 'skirt', at(0, 1.16 + j * 0.071, depth + 0.067), 1.71, 0.028, 0.009, 0, false)
  })
  plate(b, 'skirt', at(0, h - 0.11, depth + 0.11), 2 * width, 0.169, 0.17)
  for (const s of [-1, 1]) {
    const u = (width - 0.48) * s
    plate(b, 'trim', at(u, 1.23, depth + 0.132), 0.043, 2.43, 0.054, 0, false)
    plate(b, 'black', at(u, 2.32, depth + 0.153), 0.48, 0.186, 0.115, 0, false)
    b.lamp(at(u, 2.19, depth + 0.28), 0xffcf83, 4.81, 4.36,
      { circuit: 1, cue: 'ballast', span: 0.38, down: 0.55 }, () =>
        box(b, 'tube', at(u, 2.25, depth + 0.217), 0.38, 0.107, 0.038, 0, 'detail'))
  }
  switchbox(b, at(1.35, 1.16, depth + 0.18), Math.PI / 2, 'Transfer power to records')
  b.prop('props/emergency-light', at(0, 2.46, depth + 0.09), 0, 0.79)
  b.prop('props/public-address-horn', at(-3.55, h - 0.6, depth + 0.27), 0.36, 0.91)
  b.sign(at(-2.04, 1.68, depth + 0.128), Math.PI / 2, 1.31, 'RECORDS', 'AUTHORIZED STAFF', 'theatre')
  panel(b, cx, z, y0 + h, 2)
  model(b, 'furniture/copier', at(-1.55, 0, depth - 0.53), 0, 1.12, 1.24, 0.69)
  b.mark('Records', at(0, 0, 0))
}

// A bank of typing stations faces the same blank wall. Other suites retain
// only the dark outlines in the carpet where cubicles used to be.
function suite(b, r, p, style, h) {
  const a = r.int(0, 3) * Math.PI * 0.5
  const at = local(p, a)
  if (style === 0 || style >= 6) traces(b, p, a)
  const file = (asset, x, z, w, d, yaw = a) => model(b, 'furniture/' + asset, at(x, 0, z), yaw, w, d[0], d[1])
  if (style === 0) {
    for (const u of [-1, 1]) {
      const x = u * 1.56
      partition(b, at(x, 0, -1.81), at(x, 0, 1.83), h, r.range(0.3, 0.91))
    }
    if (r.chance(0.67)) partition(b, at(-1.56, 0, 1.83), at(0.28, 0, 1.83), h)
    // A fire bell and its conduit mark one end of selected blind bays.
    const fixtures = b.random('branch office ' + p)
    if (fixtures.chance(0.43)) {
      const bell = at(-1.56, 1.93, -1.86)
      box(b, 'red', bell, 0.214, 0.22, 0.131, a, 'detail')
      tube(b, 'trim', [lift(bell, 0.14), at(-1.56, h, -1.86)], 0.014, 5)
      b.sign(at(-1.56, 1.68, -1.97), a - Math.PI / 2, 0.34, 'ALARM', '', 'theatre')
    }
  } else if (style === 1) {
    partition(b, at(-2.27, 0, -0.16), at(2.24, 0, -0.16), 1.37, 0.082)
    for (const x of [-1, 1]) {
      file('desk', x, 0.42, 1.82, [0.74, 0.79])
      file('chair', x + 0.18, 1.22, 0.56, [0.87, 0.58], a + Math.PI + r.range(-0.32, 0.21))
      // The station GLB already includes the screen and keyboard.
      for (let j = 0; j < 6; j++)
        box(
          b,
          'plastic',
          at(x + 0.57, 0.741 + j * 0.009, 0.271),
          0.32,
          0.012,
          0.23,
          a + r.range(-0.22, 0.22),
          'detail',
        )
    }
    file('cabinet', -1.39, -0.67, 1.09, [1.52, 0.64], a + Math.PI)
    file('cooler', 1.68, -0.72, 0.53, [1.22, 0.59], a + Math.PI)
    b.effect('transformer', at(1, 0.65, 0))
  } else if (style === 2) {
    for (const x of [-1.81, 0, 1.81])
      for (const z of [-1.21, -0.36, 0.49, 1.34])
        file('cabinet', x, z, 0.83, [r.pick([1.42, 1.98]), 0.64], a + Math.PI / 2)
    b.mark('Personnel files', p)
  } else if (style === 3) {
    if (b.random('waiting area ' + p).chance(0.58)) waitingRoom(b, at, a, h)
    for (const x of [-1, 1])
      for (const z of [-1, 1]) {
        const v = at(x * 1.88, 0, z * 1.51)
        box(b, 'paper', v, 0.82, h, 0.77, a)
        box(b, 'skirt', v, 0.86, 0.12, 0.81, a, 'detail')
      }
    if (r.chance(0.48)) file('plant', -0.8, -1.58, 0.72, [1.6, 0.7])
  } else if (style === 4) {
    file('table', 0, 0, 3.81, [0.75, 1.27])
    for (const z of [-1, 1])
      for (let j = 0; j < 4; j++)
        if (j || z === 1)
          file(
            'chair',
            -1.31 + j * 0.87,
            1.13 * z,
            0.55,
            [0.96, 0.63],
            a + Math.PI * (z > 0 ? 1 : 0) + r.range(-0.15, 0.17),
          )
    file('whiteboard', 0, -2.1, 2.1, [1.77, 0.22])
    b.mark('Conference', p)
    for (let j = 0; j < 5; j++)
      box(
        b,
        'plastic',
        at(r.range(-1.5, 1.5), 0.763, r.range(-0.4, 0.4)),
        0.23,
        0.006,
        0.29,
        r.range(0, 3),
        'detail',
      )
  } else if (style === 5) {
    partition(b, at(-1.54, 0, -1.84), at(-1.54, 0, 2.11), h, 0.52)
    partition(b, at(-1.54, 0, -1.84), at(1.72, 0, -1.84), h, 0.52)
    file('sofa', -0.16, -0.92, 2.18, [0.86, 0.94])
    file('armchair', 0.71, 1.62, 1, [0.91, 0.88], a + Math.PI + 0.21)
    file('plant', -0.64, 1.78, 0.69, [1.2, 0.69])
    b.prop('props/wall-clock', at(0.21, 1.85, -1.547), a)
    b.effect('clock', at(0.21, 2, -1.53))
  } else {
    const w = r.range(0.89, 2.6)
    b.tint(0x9c9578, () => box(b, 'ochre', at(0, 0.002, 0.18), 3.81, 0.005, 2 * w, a, 'detail'))
    partition(b, at(-1.82, 0, -w), at(1.67, 0, -w), h, r.range(0.18, 0.36))
    if (style === 6) column(b, 'paper', at(0.46, 0, w), 0.53, h, 24)
    else if (r.chance(0.68)) {
      file('copier', -0.71, -w + 0.68, 1.07, [1.18, 0.85])
      for (let j = 0; j < 8; j++)
        box(
          b,
          'paint',
          at(r.range(-1.25, 1.31), 0.009 + j * 0.001, r.range(-0.25, 1.46)),
          0.21,
          0.004,
          0.297,
          r.range(0, 6),
          'detail',
        )
    }
  }
}

// A lease plan with variable spans. Demolished demising walls merge adjacent
// bays. Partitions end short, curl back or leave a transom over an offset gap.
// The records circuit retracts whole lengths of wallpaper. Prefer a wall
// between tenants that would otherwise take many rooms to reach. Recompute
// the walking graph after each choice so the cuts reach different wings.
function recordsCuts(b, candidates, doors, y, h) {
  const r = b.random('overtime ' + y)
  const used = new Set()
  for (let pass = 0; pass < Math.ceil(doors.length / 9); pass++) {
    let best = null,
      score = 0,
      steps = 0
    for (const seam of candidates) {
      const { i, j } = seam
      if (used.has(i) || used.has(j)) continue
      const distance = new Map([[i, 0]])
      for (const [n, d] of distance) {
        for (const m of doors[n]) if (!distance.has(m)) distance.set(m, d + 1)
        if (distance.has(j)) break
      }
      const rooms = distance.get(j)
      // A gap in the next cubicle adds little. Seek a full return loop.
      if (!(rooms >= 5)) continue
      const rating = rooms + r.next() * 2.7
      if (rating > score) {
        best = seam
        steps = rooms
        score = rating
      }
    }
    if (!best) break
    best.steps = steps
    used.add(best.i)
    used.add(best.j)
    doors[best.i].push(best.j)
    doors[best.j].push(best.i)
  }
  let marked = false
  for (const { a, c, thickness, steps } of candidates) {
    if (!steps) {
      partition(b, a, c, h, thickness)
      if (b.random('lease bay ' + a + c).chance(0.49))
        clerks(b, a, c, h, thickness, angle(a, c) + Math.PI / 2)
      continue
    }
    const u = angle(a, c)
    const mid = lerp(a, c, 0.5)
    const at = local(mid, u)
    partition(b, a, at(-1.24, 0, 0), h, thickness)
    partition(b, at(1.24, 0, 0), c, h, thickness)
    const line = a[0] === c[0] ? 'N' : 'E'
    const sign = r.pick([-1, 1])
    // Both faces use the paper grain of the neighbouring partition. The
    // thinner panel fits its pocket and its skirting clears the carpet.
    b.motion(
      { joint: 'records ' + line + sign, delta: line === 'N' ? [0, 0, 2.63 * sign] : [2.63 * sign, 0, 0] },
      () => {
        partition(b, at(-1.241, 0, 0), at(1.241, 0, 0), h - 0.092, 0.127)
      },
    )
    box(b, 'skirt', at(0, h - 0.097, 0), 2.56, 0.097, thickness, u)
    for (const side of [-1, 1]) {
      const z = side * (thickness * 0.5 + 0.013)
      const heading = u + side * Math.PI * 0.5
      box(b, 'reserve', at(0, h - 0.072, z), 2.03, 0.034, 0.017, u, 'detail')
      for (const j of [-1, 1]) {
        plate(b, 'skirt', at(1.268 * j, h / 2, z), 0.096, h, 0.067, u, false)
        plate(b, 'trim', at(1.271 * j, 0.74, z + side * 0.032), 0.043, 1.42, 0.018, u, false)
      }
      switchbox(b, at(-sign * 1.54, 1.21, z), heading, 'Shift the records walls')
      b.sign(at(-sign * 1.72, 1.73, z), heading, 0.88, 'RECORDS', 'AFTER HOURS', 'theatre')
    }
    b.data.probes.push({ type: 'records wall', p: mid, rooms: steps })
    if (!marked) b.mark('After hours', mid)
    marked = true
  }
}

function lease(b, r, xs, zs, y, h) {
  const nx = xs.length - 1,
    nz = zs.length - 1
  const width = nx * nz
  const paths = new Set(),
    inside = new Set([r.int(0, width - 1)])
  const key = (a, c) => Math.min(a, c) * width + Math.max(a, c)
  const adjacent = (i) =>
    [i % nx ? i - 1 : -1, i % nx !== nx - 1 ? i + 1 : -1, i - nx, i + nx].filter((k) => k >= 0 && k < width)
  while (inside.size < width) {
    const border = []
    for (const v of inside) for (const q of adjacent(v)) if (!inside.has(q)) border.push([v, q])
    const [a, c] = r.pick(border)
    inside.add(c)
    paths.add(key(a, c))
  }
  const doors = Array.from({ length: width }, () => [])
  const candidates = [], windows = []
  let openings = 0
  function seam(start, end, i, j) {
    const outside = j === -1
    if (outside || (!paths.has(key(i, j)) && r.chance(0.71))) {
      const thickness = r.range(0.2, 0.46)
      if (outside) {
        partition(b, start, end, h, thickness)
        const heading = start[0] === end[0]
          ? start[0] === xs[0] ? 0 : Math.PI
          : start[2] === zs[0] ? Math.PI / 2 : -Math.PI / 2
        if (b.random('claims ' + start + end).chance(0.6))
          windows.push({ cell: i, start, end, thickness, heading })
      }
      else candidates.push({ i, j, a: start, c: end, thickness })
      return
    }
    doors[i].push(j)
    doors[j].push(i)
    openings++
    if (r.chance(0.19)) return
    const d = dist(start, end)
    const centre = r.range(0.22, 0.78)
    const gap = (r.range(1.7, Math.min(6.7, d * 0.73)) * 0.5) / d
    const u = lerp(start, end, Math.max(0, centre - gap)),
      v = lerp(start, end, Math.min(1, centre + gap))
    if (dist(start, u) > 0.14) partition(b, start, u, h, r.range(0.16, 0.53))
    if (dist(start, u) > 4.4) {
      const f = b.random('pinboard/' + start.join('/') + end.join('/'))
      const v = lerp(start, u, 0.5)
      const along = start[2] === end[2]
      const a = along ? 0 : Math.PI * 0.5
      const at = local(v, a)
      if (f.chance(0.39)) {
        box(b, 'veneer', at(0, 1.05, 0.14), 2.03, 0.96, 0.32, a, 'detail')
        box(b, 'fabric', at(0, 1.092, 0.304), 1.91, 0.86, 0.013, a, 'detail')
        for (let j = 0; j < 6; j++) {
          const x = f.range(-0.82, 0.74),
            y = f.range(1.14, 1.62)
          box(b, j % 2 ? 'plastic' : 'lemon', at(x, y, 0.319 + j * 0.002), 0.237, 0.299, 0.007, a, 'detail')
          for (let m = 0; m < 4; m++)
            box(b, 'skirt', at(x, y + 0.064 + m * 0.045, 0.324 + j * 0.002), 0.161, 0.007, 0.005, a, 'detail')
        }
      } else if (f.chance(0.57)) {
        box(b, 'paint', at(0, h - 0.61, 0), 1.73, 0.43, 0.58, a, 'detail')
        for (let i = 0; i < 6; i++)
          box(b, 'trim', at(0, h - 0.58 + i * 0.062, 0.29), 1.61, 0.031, 0.089, a, 'detail')
      }
    }
    if (dist(end, v) > 0.14) partition(b, v, end, h, r.range(0.16, 0.53))
    if (r.chance(0.37)) wall(b, 'paper', lift(u, 2.29), lift(v, 2.29), h - 2.29, 0.2)
  }
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const m = j * nx + i
      const a = [xs[i], y, zs[j]],
        q = [xs[i + 1], y, zs[j]],
        v = [xs[i], y, zs[j + 1]],
        w = [xs[i + 1], y, zs[j + 1]]
      if (!i) seam(a, v, m, -1)
      if (!j) seam(a, q, m, -1)
      seam(q, w, m, i < nx - 1 ? m + 1 : -1)
      seam(v, w, m, j < nz - 1 ? m + nx : -1)
    }
  recordsCuts(b, candidates, doors, y, h)
  return { loops: openings - width + 1, windows }
}

function core(b, s, y, h, ascending) {
  const { x, z, dir, number } = s
  const p = [x, y, z],
    v = dir * 3.52
  if (ascending) stairs(b, [x - v, y, z], [x + v, y + 3.6, z], 2.26, 'ochre', 'skirt')
  const at = local(p, dir > 0 ? 0 : Math.PI)
  for (const side of [-1, 1]) partition(b, at(-3.64, 0, side * 1.23), at(3.64, 0, side * 1.23), 3.6, 0.174)
  const blind = ascending ? 1 : -1
  partition(b, at(blind * 3.6, 0, -1.2), at(blind * 3.6, 0, 1.2), 3.6, 0.13)
  const a = blind === dir ? Math.PI : 0
  b.sign(
    at(-blind * 3.66, 1.63, 1.22),
    a,
    0.71,
    (ascending ? 'UP   ' : 'DN    ') + number,
    'SERVICE',
    'safety',
  )
  b.prop('props/emergency-light', at(-blind * 3.66, 2.29, -1.22), a + Math.PI / 2, 0.78)
  if (ascending) {
    panel(b, x, z, y + h + 1.63)
    b.lamp([x, y + 2.64, z], 0xffd07d, 9, 5)
    b.mark('Staff stair ' + number, p)
  }
}

export function office(b) {
  const r = b.random('lease')
  const nx = r.pick([7, 9]) + b.sizeStep * 2,
    nz = r.pick([5, 6, 7]) + b.sizeStep,
    usual = 3 + Number(b.data.level > 2 || r.chance(0.47)),
    storeys = b.plan?.levels ?? usual
  const span = (n, min, max) => {
    const a = [0]
    for (let j = 0; j < n; j++) a.push(a[j] + r.range(min, max))
    return a.map((x) => x - a.at(-1) * 0.5)
  }
  const xs = span(nx, 11.3, 14.63),
    zs = span(nz, 9.52, 13.37)
  const x0 = xs[0],
    x1 = xs.at(-1),
    z0 = zs[0],
    z1 = zs.at(-1)
  const left = r.chance(0.5)
  const edge = (k) => ((k % 2 === 0) === left ? 0 : nx - 1)
  const cell = (i, j) => ({ i, j, x: (xs[i] + xs[i + 1]) * 0.5, z: (zs[j] + zs[j + 1]) * 0.5 })
  const wings = [
    'Reception',
    ...r.shuffle(['Claims', 'Underwriting', 'Accounts', 'Data entry']).slice(0, storeys - 2),
    'Personnel',
  ]
  while (wings.length < storeys)
    wings.splice(-1, 0, wings[1 + ((wings.length - 2) % 4)] + ' / ' + wings.length)
  const stairsAt = []
  for (let k = 0; k < storeys - 1; k++) {
    const i = edge(k + 1)
    const indexes = [r.int(0, 1), r.int(nz - 2, nz - 1)]
    stairsAt.push(
      indexes.map((j, m) => ({
        ...cell(i === 0 ? r.int(0, 1) : nx - 1 - r.int(0, 1), j),
        dir: r.pick([1, -1]),
        number: (m ? 'B' : 'A') + (k + 1),
      })),
    )
  }
  const descending = r.chance(0.46)
  const entrance = descending ? storeys - 1 : 0,
    destination = descending ? 0 : storeys - 1
  Object.assign(b.data, {
    climate: {
      sky: 0x3b3320,
      fog: 0x776039,
      density: 0.042,
      ambient: 0xffedae,
      bounce: 0xffdb88,
      intensity: 0.56,
    },
    cycle: { initial: 0, period: 68, travel: 3.72, warning: 6, names: ['Main circuit', 'Records circuit'] },
    variant: wings[1] + ' · ' + storeys + ' departments',
    surface: 'carpet',
    spacing: 0.55,
    leaseLoops: [],
  })
  for (let k = 0; k < storeys; k++) {
    const y = k * 3.6,
      h = r.range(2.67, 3.14)
    const down = stairsAt[k - 1] ?? [],
      up = stairsAt[k] ?? []
    const cut = ({ x, z }) => [x - 3.515, x + 3.515, z - 1.16, z + 1.16]
    slab(b, 'ochre', y, x0, x1, z0, z1, down.map(cut))
    slab(b, 'ceiling', y + h, x0, x1, z0, z1, up.map(cut), 'solid')
    b.storey(wings[k], y)
    const { loops, windows } = lease(b, r, xs, zs, y, h)
    b.data.leaseLoops.push(loops)
    const lobbySide = edge(k === storeys - 1 ? k + 1 : k)
    const lobby = cell(lobbySide, r.int(1, nz - 2))
    // Choose the lobby on the original random stream before mounting
    // the outer windows. A counter must never run across the exit door.
    for (const bay of windows) {
      if (k === destination && bay.cell === lobby.j * nx + lobby.i) continue
      clerks(b, bay.start, bay.end, h, bay.thickness, bay.heading)
    }
    for (const [ascending, list] of [
      [false, down],
      [true, up],
    ]) {
      for (const s of list) core(b, s, y, h, ascending)
    }
    const fitout = b.random('ceiling ' + k)
    const special = r.int(1, nz - 2)
    const character = r.pick([
      [0, 0, 3, 3, 6, 7, 1, 5],
      [1, 1, 2, 3, 4, 6, 7],
      [2, 2, 0, 3, 5, 7],
    ])
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const { x, z } = cell(i, j)
        const p = [x, y, z]
        const stair = [...up, ...down].find((s) => s.i === i && s.j === j)
        const end = (k === entrance || k === destination) && lobby.i === i && lobby.j === j
        const area = cell(Math.floor(nx / 2), special)
        const records = i === area.i && j === area.j
        if (end) {
          const s = lobbySide === 0 ? 1 : -1
          const at = local(p, s === 1 ? 0 : Math.PI)
          if (k === entrance) {
            b.start(at(-3.46, 0, 0.67), at(2.42, 0, -0.09))
            partition(b, at(1.84, 0, 0.07), at(1.84, 0, 2.97), h, 0.52)
            const a = s === 1 ? 0 : Math.PI
            // A low bulkhead makes the light above the old desk visible
            // from the lobby. Only short suspension wires enter the void.
            plate(b, 'cream', at(0, h - 0.147, -0.89), 0.56, 0.292, 7.65, a)
            plate(b, 'skirt', at(0, h - 0.304, -0.89), 0.58, 0.031, 7.65, a, false)
            for (const z of [-2.17, -0.74]) pin(b, 'black', at(0, h - 0.32, z), at(0, 2.32, z), 0.012)
            plate(b, 'skirt', at(0, 2.211, -1.46), 0.097, 0.346, 1.71, a)
            b.sign(at(-0.054, 2.211, -1.46), a + Math.PI, 1.61, 'AFTER HOURS', 'NIGHT SHIFT   ·   03', 'service')
            // The clock is fixed to the centre mullion. The narrow
            // observation windows face the same desks as the signs.
            for (const dz of [0.61, 2.364]) {
              const pane = (z, y) => at(1.565, y, dz + z)
              b.quad('clerestory', pane(0.459, 1.21), pane(-0.459, 1.21), pane(-0.459, 2.33), pane(0.459, 2.33),
                'detail', [[-0.459,1.21],[0.459,1.21],[0.459,2.33],[-0.459,2.33]])
              for (const t of [-1, 1]) {
                plate(b, 'veneer', at(1.536, 1.77, dz + t * 0.47), 0.099, 1.24, 0.072, a)
                plate(b, 'veneer', at(1.534, 1.77 + t * 0.572, dz), 0.104, 0.073, 0.936, a)
              }
              for (let j = 0; j < 5; j++)
                plate(b, 'cream', at(1.521, 2.263 - 0.048 * j, dz), 0.051, 0.019, 0.887, a, false)
            }
            for (const dy of [0.84, 1.13]) {
              plate(b, 'veneer', at(1.556, dy, 1.51), 0.068, 0.069, 2.96, a, false)
              plate(b, 'brass', at(1.515, dy, 1.51), 0.024, 0.024, 2.94, a, false)
            }
            for (let j = 0; j < 7; j++)
              plate(b, 'veneer', at(1.556, 0.48, 0.103 + j * 0.47), 0.062, 0.713, 0.065, a, false)
            plate(b, 'brass', at(1.541, 1.36, 0.55), 0.079, 0.217, 0.148, a)
            pin(b, 'signal', at(1.51, 1.36, 0.55), at(1.48, 1.36, 0.55), 0.044)
            column(b, 'paper', at(2.89, 0, -1.97), 0.46, h, 18)
            model(b, 'furniture/cooler', at(1.02, 0, 2.36), (s * Math.PI) / 2, 0.56, 1.27, 0.51)
            for (let m = 0; m < 3; m++)
              column(
                b,
                'plastic',
                at(-0.29 + m * 0.141, 0.008, 0.79 + 0.16 * Math.sin(m * 2.17)),
                0.039,
                0.074,
                10,
                'detail',
              )
            model(b, 'furniture/chair', at(2.11, 0, -2.94), s * Math.PI * 0.38, 0.63, 0.94, 0.64)
            model(b, 'furniture/desk', at(1.42, 0, -3.68), s === 1 ? 0 : Math.PI, 2.16, 0.76, 0.83)
            b.prop('props/instant-camera', at(2.12, 0.76, -3.82), 0.79)
            b.prop('props/public-address-horn', at(1.44, h - 0.45, 0.39), s * Math.PI * 0.5, 0.96)
            for (let i = 0; i < 7; i++)
              box(b, 'paint', at(1.86, 0.76 + i * 0.016, -3.92), 0.23, 0.019, 0.32, i * 0.04, 'detail')
            b.prop('props/wall-clock', at(1.51, 1.85, 1.44), Math.PI * 0.5 * s, 0.99)
            b.effect('clock', at(1.42, 1.87, 1.44))
          } else threshold(b, [(s === 1 ? x0 : x1) + 0.33 * s, y, z], s === 1 ? 0 : Math.PI, 'skirt')
        } else if (records) archive(b, x, y, z, h, r.chance(0.5), xs[i + 1] - xs[i], zs[j + 1] - zs[j])
        else if (!stair) suite(b, r, p, r.pick(character), h)
        for (const dx of [-2.37, 2.37])
          for (const dz of [-2.29, 2.29]) {
            if (r.chance(0.136) && !end) continue
            const g = stair ? dz * 1.52 : dz
            panel(b, x + dx, z + g, y + h, end ? 0 : r.pick([0, 0, 0, 1, 2]))
          }
        if (!stair && !end && !records && fitout.chance(0.44)) {
          const u = fitout.pick([-3.34, 3.34])
          const v = fitout.pick([-2.36, 0.42, 2.66])
          box(b, 'plastic', [x + u, y + h - 0.062, z + v], 0.67, 0.043, 1.21, 0, 'detail')
          for (let j = 0; j < 13; j++)
            box(b, 'skirt', [x + u, y + h - 0.079, z + v + (j - 6) * 0.081], 0.552, 0.018, 0.053, 0, 'detail')
          if (fitout.chance(0.36)) {
            b.effect('transformer', [x + u, y + h - 0.17, z + v])
            // Strips taped to an HVAC return to check the draught.
            b.tint(0xdcd0a7, () => {
              for (const j of [-1, 0, 1]) {
                const length = 0.371 + 0.205 * Math.cos(1.3 * j + x)
                fabric(b, 'unbound', 9, 1, (t, s) => [
                  x + u + 0.06 * t * t,
                  y + h - 0.079 - length * t,
                  z + v + 0.32 * j + (s - 0.5) * 0.061,
                ])
              }
            })
          }
        }
        if (stair) {
          const d = stair.dir * (up.includes(stair) ? -1 : 1)
          const side = x + d * 4.26
          box(b, 'skirt', [side, y + 2.18, z], 0.072, 0.386, 1.43, 0, 'detail')
          b.sign(
            [side + 0.051 * d, y + 2.37, z],
            d > 0 ? 0 : Math.PI,
            1.35,
            up.includes(stair) ? 'UP' : 'DOWN',
            wings[k + (up.includes(stair) ? 1 : -1)],
            'safety',
          )
          for (const s of [-1, 1])
            tube(
              b,
              'trim',
              [
                [side, y + 2.5, z + 0.55 * s],
                [side, y + h, z + 0.55 * s],
              ],
              0.016,
              4,
            )
          b.lamp([side, y + 2.06, z], 0xa5deb2, 6.21, 5.1)
        }
        if (r.chance(0.16) && !end && !stair) {
          box(b, 'black', [x, y + h - 0.017, z], 1.26, 0.015, 0.66, 0, 'detail')
          for (let i = 0; i < 3; i++)
            tube(
              b,
              'root',
              [
                [x - 0.38 + i * 0.15, y + h - 0.021, z],
                [x - 0.33, y + h - 0.42 - i * 0.083, z + 0.17],
                [x + 0.28, y + h - 0.036, z - 0.23],
              ],
              0.013,
              5,
            )
        }
      }
  }
}
