import {
  add,
  angle,
  box,
  column,
  dir,
  lerp,
  lift,
  mix,
  polar,
  sample,
  side,
  skin,
  smooth,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { model, switchbox, threshold } from '../kit.js'
import { fabric } from '../fabric.js'
import { beam, collar, globe, pin, plate } from '../stock.js'

const pads = ['foam', 'candy', 'lemon', 'blue']
const colours = [0xd84135, 0xf1ad29, 0x438caa, 0xede8cf, 0x298164]

function bunting(b, p, q, drop) {
  const length = Math.hypot(q[0] - p[0], q[2] - p[2])
  const n = Math.ceil(length / 0.684)
  const cord = sample(n, (t) => lift(lerp(p, q, t), -4 * t * (1 - t) * drop))
  tube(b, 'rope', cord, 0.019, 6)
  for (let i = 0; i < n; i++) {
    if (i % 17 === 11) continue
    const a = cord[i],
      z = cord[i + 1]
    b.tint(colours[i % 5], () =>
      fabric(b, 'unbound', 5, 1, (t, u) => {
        const f = 0.5 + (u - 0.5) * 0.87 * (1 - t * 0.992)
        return lift(lerp(a, z, f), -0.613 * t)
      }),
    )
  }
}

// The bright entrance arch is repeated on the far wall. Its aperture is
// the cross section of the real slide. No part dips inside the skin.
function sunArch(b, p, row, heading) {
  const front = dir(heading)
  const sideAxis = side(front)
  const middle = lift(p, 0.86)
  const band = (factor) => row.map((v) => lerp(middle, v, factor))
  const outer = band(1.32)
  strip(
    b,
    'candy',
    row.map((v, i) => [v, outer[i]]),
    'detail',
  )
  for (const [factor, mat] of [
    [1.01, 'lemon'],
    [1.29, 'blue'],
  ])
    tube(b, mat, band(factor), 0.093, 12)
  for (let j = 2; j < outer.length - 2; j++) {
    const inner = lerp(middle, outer[j], 0.89)
    globe(b, j % 2 ? 'paint' : 'lemon', add(inner, front, 0.032), 0.156, 0.156, 0.156)
    const tip = lerp(middle, outer[j], j % 2 ? 1.23 : 1.36)
    beam(b, j % 2 ? 'lemon' : 'candy', outer[j], tip, 0.144, 0.152, false)
    globe(b, 'lemon', tip, 0.171, 0.171, 0.171)
  }
  for (const s of [-1, 1]) {
    const centre = add(lift(p, 2.37), sideAxis, 0.657 * s)
    globe(b, 'paint', centre, 0.711, 0.821, 0.57, heading + Math.PI / 2)
    const eye = add(add(centre, front, 0.239), sideAxis, -s * 0.038)
    globe(b, 'black', eye, 0.312, 0.39, 0.151, heading + Math.PI / 2)
    globe(b, 'paint', add(lift(eye, 0.07), front, 0.076), 0.043, 0.081, 0.05, heading)
    const foot = outer[s < 0 ? 0 : outer.length - 1]
    pin(b, 'blue', [foot[0], p[1] - 0.107, foot[2]], lift(foot, 0.226), 0.153)
  }
}

function partyRoof(b, half, start, end, roof) {
  const n = Math.ceil((end - start) / 7.73)
  const station = (i) => mix(start, end, (i + 0.5) / n)
  for (const s of [-1, 1]) {
    const x = s * 0.37 * half
    pin(b, 'trim', [x, roof - 0.55, start], [x, roof - 0.55, end], 0.198)
    for (let i = 0; i < n; i++) {
      const z = station(i)
      collar(b, 'lemon', [x, roof - 0.55, z], [0, 0, 1], 0.247, 0.139)
      pin(b, 'trim', [x, roof, z], [x, roof - 1.126, z], 0.066)
      collar(b, 'blue', [x, roof - 1.23, z], [0, 1, 0], 0.41, 0.26)
      const shade = [x, roof - 1.489, z]
      b.lamp(
        shade,
        (i + s) % 3 ? 0xffdeae : 0x91d3ff,
        63,
        16,
        { down: 0.88, size: 0.32, cue: 'chase', order: i * 0.64 + s },
        () => column(b, 'bulb', lift(shade, 0.062), 0.361, 0.121, 14, 'detail'),
      )
    }
  }
  for (let i = 0; i < n; i++) {
    const z = station(i)
    const chord = (x, dy) => [x, roof - dy, z]
    plate(b, 'trim', chord(0, 0.089), half * 2, 0.177, 0.156)
    plate(b, 'green', chord(0, 0.939), half * 2, 0.208, 0.216)
    for (let k = -18; k < 18; k++)
      beam(
        b,
        'trim',
        chord((k * half) / 18, k % 2 ? 0.94 : 0.09),
        chord(((k + 1) * half) / 18, k % 2 ? 0.09 : 0.94),
        0.087,
        0.082,
        false,
      )
    if (i % 2) continue
    for (const s of [-1, 1]) bunting(b, chord(0, 1.012), chord(s * half, 1.012), 1.01 + 0.23 * s)
  }
}

function birthday(b, p, i) {
  const at = (x, y, z) => add(p, [x, 0.67 + y, z])
  // Each table is set but nobody has cut the cake. The last row has
  // the same candles, blown out.
  for (let j = -1; j <= 1; j++)
    for (const s of [-1, 1]) {
      const q = at(j * 0.72 - 0.062, 0.009, s * 0.414)
      collar(b, 'cream', q, [0, 1, 0], 0.139, 0.019)
      collar(b, pads[i % 4], lift(q, 0.011), [0, 1, 0], 0.104, 0.013)
      plate(b, 'paint', at(j * 0.72 + 0.161, 0.004, s * 0.27), 0.106, 0.009, 0.145, 0.18, false)
    }
  const cake = at(0.016, 0.013, 0)
  collar(b, 'porcelain', lift(cake, -0.003), [0, 1, 0], 0.254, 0.021)
  for (const [k, mat] of ['candy', 'cream', 'rose', 'plastic'].entries())
    collar(b, mat, lift(cake, 0.034 + k * 0.052), [0, 1, 0], 0.221 - 0.009 * k, 0.053)
  for (let j = 0; j < 7; j++) {
    const foot = polar(cake, (j * TAU) / 7, 0.113, 0.191)
    pin(b, pads[j % 4], foot, lift(foot, 0.147), 0.015)
    if (i < 5) globe(b, 'bulb', lift(foot, 0.169), 0.028, 0.064, 0.028)
  }
  if (i < 5) b.lamp(lift(cake, 0.37), 0xff9736, 0.59, 2.81, { flicker: 0.078, size: 0.131 })
}

function slide(b, x, z0, z1, h, turns, bend, base = 0) {
  const center = (t) => [
    x + bend * Math.sin(Math.PI * t * turns) * Math.sin(t * Math.PI),
    base + h * (1 - smooth((t - 0.047) / 0.906)),
    mix(z0, z1, t),
  ]
  const rows = sample(82, (t) => {
    const p = center(t),
      s = side(dir(angle(center(t - 0.001), center(t + 0.001))))
    const w = 1.14 + 0.19 * Math.sin(TAU * t * 2),
      top = 1.46 + 0.78 * Math.cos(t * Math.PI) ** 4
    const at = (x, y) => add(lift(p, y), s, x)
    const shell = sample(18, (u) => {
      const a = TAU * (0.58333 - 0.66666 * u)
      return at(-w * Math.cos(a), 0.128 + (top - 0.128) * (0.33334 + 0.66666 * Math.sin(a)))
    })
    const floor = sample(8, (u) => {
      const X = mix(-0.866, 0.866, u)
      return at(w * X, 0.171 * X * X)
    })
    return { p, shell, floor }
  })
  skin(
    b,
    (i) => pads[Math.floor(i / 11) % 4],
    rows.map((v) => v.shell),
  )
  skin(
    b,
    'lemon',
    rows.map((v) => v.floor),
    'floor',
  )
  for (let i = 0; i < rows.length; i += 5) {
    const { shell, floor } = rows[i]
    tube(b, 'skirt', [...shell, ...floor], 0.055, 7, 'detail')
    for (let j = 1; j < shell.length - 1; j += 3)
      globe(b, 'trim', shell[j], 0.117, 0.118, 0.141, 0)
  }
  if (Math.abs(x) < 2) sunArch(b, rows[0].p, rows[0].shell, Math.PI / 2)
  b.data.slides.push(rows.map((row) => row.p))
  b.data.probes.push({ type: 'slide', p: rows[42].p })
}

function net(b, a, c, w, drop) {
  const s = side(dir(angle(a, c)))
  const path = sample(36, (t) => {
    const p = lerp(a, c, t)
    const f = smooth((t - 0.047) / 0.906)
    p[1] = mix(a[1], c[1], f) - drop * (f - f * f) * 4
    return p
  })
  const pairs = path.map((p) => [add(p, s, -w / 2), add(p, s, w / 2)])
  strip(b, 'rope', pairs, 'floor')
  for (const i of [0, 1]) {
    const edge = pairs.map((q) => q[i])
    strip(
      b,
      'rope',
      edge.map((p) => [p, lift(p, 1.24)]),
      'rail',
    )
    // Keep the padding within the guard. The first bridge is also the
    // ceiling of a passage through the party hall.
    for (const h of [0.088, 1.152])
      tube(
        b,
        'foam',
        edge.map((p) => lift(p, h)),
        0.082,
        7,
      )
    // Laced ends and a second, bias weave around each guard. Tie every
    // strand to the same sagging section as the support beneath the feet.
    for (let j = 0; j < edge.length - 2; j += 2) {
      const p = edge[j], q = edge[j + 2]
      pin(b, 'rope', lift(p, 0.078), lift(q, 1.149), 0.021)
      pin(b, 'rope', lift(q, 0.078), lift(p, 1.149), 0.021)
      if (j % 6) continue
      pin(b, 'lemon', lift(p, 0.081), lift(p, 1.17), 0.074)
      for (const y of [0.197, 1.052]) collar(b, 'blue', lift(p, y), [0, 1, 0], 0.091, 0.082)
    }
  }
  for (let i = 0; i < pairs.length; i += 4)
    tube(
      b,
      'candy',
      pairs[i].map((p) => lift(p, 0.036)),
      0.045,
    )
}

function frame(b, p, width, h, colour, pitch = 2.66, crossing = false) {
  const a = width * 0.5
  for (const dx of [-a, a])
    for (const dz of [-a, a]) {
      const q = add(p, [dx, 0, dz])
      column(b, colour, q, 0.166, h, 10)
      for (let y = 0.1; y < h; y += 2.7) column(b, 'black', lift(q, y), 0.174, 0.13, 9, 'detail')
      for (let y = 0.1; y < h; y += pitch) {
        collar(b, 'trim', lift(q, y), [0, 1, 0], 0.191, 0.058)
        plate(b, 'black', add(q, [0.153, y, 0]), 0.137, 0.134, 0.12, 0, false)
      }
    }
  // The ends of the party hall carry sloping nets across this row.
  // A horizontal tie between every pair of posts would cross those nets.
  for (let y = 0; y < h; y += pitch) {
    if (crossing && y > 0 && y + pitch < h) continue
    for (const sign of [-1, 1]) {
      tube(b, colour, [add(p, [-a, y, sign * a]), add(p, [a, y, sign * a])], 0.097)
      tube(b, colour, [add(p, [sign * a, y, -a]), add(p, [sign * a, y, a])], 0.097)
    }
  }
}

// Two banks of soft play straddle the party hall. Each transfer has an
// adult-height net, an undulating crawl tube and a shared trampoline stop.
// The tube entrance is offset from the net landing on every other bank.
function crawl(b, p, q, r) {
  const a = angle(p, q),
    s = side(dir(a)),
    bend = r.range(-1.96, 1.96)
  const rows = sample(57, (t) => {
    const v = lerp(p, q, t),
      u = Math.sin(t * Math.PI) ** 2
    v[1] = mix(p[1], q[1], smooth((t - 0.066) / 0.868)) - 0.22 * u
    const point = add(v, s, bend * u)
    const roof = 1.26 + 0.86 * (1 - u) ** 4
    return {
      floor: [add(point, s, -0.89), add(point, s, 0.89)],
      shell: sample(16, (f) => {
        const turn = Math.PI * f
        return add(lift(point, roof * Math.sin(turn)), s, -0.927 * Math.cos(turn))
      }),
    }
  })
  skin(
    b,
    // Sections of mesh allow real glimpses between the tube and the
    // party hall without opening the physical crawl passage.
    (i, j) => (i > 7 && i < 49 && i % 12 < 5 && (j < 5 || j > 10) ? 'mesh' : pads[Math.floor(i / 8) % 4]),
    rows.map((v) => v.shell),
  )
  strip(
    b,
    'foam',
    rows.map((v) => v.floor),
    'floor',
  )
  for (let i = 0; i < rows.length; i += 5) tube(b, 'green', rows[i].shell, 0.047, 7)
  for (const clip of [9, 21, 33, 45]) {
    const middle = rows[clip].shell[8]
    const stripe = rows[clip].shell.slice(6, 11)
    b.lamp(
      lift(middle, -0.22),
      clip < 30 ? 0x8fecc7 : 0xff7434,
      1.53,
      3.7,
      { circuit: clip < 24 ? 1 : 2, cue: 'chase', order: -clip * 0.16, size: 0.14 },
      () =>
        tube(
          b,
          clip < 24 ? 'tube' : 'reserve',
          stripe.map((v) => lift(v, -0.025)),
          0.019,
          5,
        ),
    )
  }
  b.mark('Crawl tube', p)
  b.lamp(lift(rows[27].floor[0], 0.6), 0xff8055, 4, 8)
}

// Punching cylinders ride the same counterweight as the starting sling.
// The short row can be crawled under. Full-height rows send the player
// round alternate ends of the bank. All cylinders have round contacts.
function swingRow(b, p, s, crawl, colour, index) {
  const at = (x, y, z = 0) => add(p, [x, y, z])
  for (const j of [-1, 1]) {
    column(b, 'lemon', at(j * 5.18, 0), 0.107, 3.22, 9)
    const q = at(j * 5.18, 3.16)
    tube(b, 'green', [q, at(j * 4.67, 2.71)], 0.061, 6)
  }
  box(b, 'iron', at(0, 3.08), 10.53, 0.16, 0.22, 0, 'detail')
  const base = crawl ? 1.197 : 0.196
  const height = 2.46 - base
  b.motion({ joint: 'punch rollers ' + s, delta: [s * 3.48, 0, 0] }, () => {
    const x = -s * 1.74
    box(b, 'skirt', at(x, 2.88), 6.16, 0.19, 0.34, 0, 'detail')
    for (let i = -3; i <= 3; i++) {
      const u = x + i * 0.928
      const pad = i % 2 ? colour : 'candy'
      const foot = at(u, base)
      column(b, pad, foot, 0.442, height, 14)
      column(b, 'black', at(u, 2.46), 0.052, 0.47, 7, 'detail')
      for (const y of [0.096, height - 0.168]) column(b, 'lemon', lift(foot, y), 0.447, 0.071, 14, 'detail')
      column(b, 'blue', lift(foot, 0.46 * height), 0.448, 0.15, 14, 'detail')
    }
  })
  const open = at(s * 3.83, 0)
  b.data.probes.push({ type: 'punch row', p: at(-s * 3.596, 0), open, crawl })
  if (!index) {
    const label = crawl ? 'DUCK' : 'PASS'
    b.mark('Punch bags', p)
    box(b, 'blue', at(0, 3.19), 2.36, 0.68, 0.187, 0, 'detail')
    for (const j of [-1, 1]) {
      b.sign(at(0, 3.52, j * 0.11), (j * Math.PI) / 2, 2.27, label, 'MOVING BAGS', 'warning')
      switchbox(b, at(-s * 5.18, 1.16, j * 0.136), (j * Math.PI) / 2, 'Move the punch bags')
    }
  }
}

function partyCircuit(b, d, r) {
  const edge = -d - 7.46,
    end = edge - r.range(84.71, 98.3) - 12 * b.sizeStep,
    length = edge - end
  const step = 3.55,
    usual = r.int(3, 5) + Number(b.data.level > 4),
    levels = b.plan?.levels ? b.plan.levels - 2 : usual
  const roof = step * levels + 5.4
  const cx = 22.87,
    half = 5.4
  const pal = r.shuffle([...pads])
  b.storey('Ball pit', 0)
  box(b, 'carpet', [0, -0.31, edge - length * 0.5], 62, 0.31, length + 0.21, 0, 'floor')
  box(b, 'black', [0, roof, edge - length * 0.5], 62, 0.42, length + 0.31)
  partyRoof(b, 31, end, edge, roof)
  box(b, 'candy', [0, 0, end], 62, roof, 0.22)
  box(b, 'lemon', [0, 4.4, edge], 62, roof - 4.4, 0.22)
  for (const s of [-1, 1]) {
    box(b, 'foam', [s * 30.96, 0, edge - length * 0.5], 0.33, roof, length)
    box(b, 'candy', [s * 21.7, 0, edge], 18.64, 4.61, 0.38)
    for (let i = 0; i < 8; i++) {
      const p = [s * 13.71, 0, edge - 7.56 - i * 9.76]
      frame(b, p, 5.72, 15.14, r.pick(pads), step, Math.min(edge - p[2], p[2] - end) < 26)
      const hanger = (i % 2 ? 3 : 1) * step
      tube(b, 'black', [add(p, [0, hanger, -2.86]), add(p, [0, hanger, 2.86])], 0.056, 5)
      b.prop('props/bubble-pod', lift(p, hanger - 1.31), s * Math.PI * 0.5, 0.76)
    }
    for (let j = 0; j < 6; j++) {
      const z = edge - 10.23 - j * 10.1
      const p = [s * r.range(5.63, 8.42), 0, z]
      model(b, 'playplace/child_table', p, 0, 2.32, 0.67, 1.21)
      birthday(b, p, j)
      for (const x of [-0.72, 0, 0.72])
        for (const dz of [-1.07, 1.07]) {
          if (r.chance(0.08)) continue
          model(b, 'playplace/child_chair', add(p, [x, 0, dz]), dz > 0 ? Math.PI : 0, 0.47, 0.62, 0.46)
          column(b, r.pick(pads), add(p, [x + 0.249, 0.67, dz * 0.393]), 0.078, 0.15, 7, 'detail')
        }
      if (j % 2 === 1) {
        b.prop('props/birthday-banner', lift(p, 2.86), r.range(-0.27, 0.27), 1.78)
        b.lamp(lift(p, 2.72), 0xffc65a, 19, 8)
      }
    }
  }
  for (let j = 0; j < 6; j++) {
    const z = edge - ((j + 1) * length) / 7
    const x = r.pick([-1, 1])
    box(b, j % 2 ? 'blue' : 'candy', [x * 2.14, 0, z], 6.66, 1.48, 0.83)
    tube(
      b,
      'rope',
      [
        [x * 2.34, 1.48, z],
        [x * 2.71, roof, z],
      ],
      0.089,
    )
    if (j % 2 === 0) model(b, 'playplace/mascot', [x * 1.37, 1.51, z], r.next(), 1.34, 1.77, 0.71, 'detail')
    else b.prop('props/foam-roller', [x * 2.32, 1.5, z], -0.17)
    b.lamp([x * 2.11, 4.01, z], j % 2 ? 0xffbb5b : 0x85bcff, 34, 9, {
      cue: 'chase',
      order: -j * 0.48,
      down: 0.75,
      size: 0.15,
    })
  }
  b.prop('props/fortress-gate', [0, 0, edge - 2.71], 0, 1.38)
  // Leave a real opening between the padded turrets, with a walkable
  // bypass on either side. A single rectangular proxy would seal it.
  for (const side of [-1, 1]) column(b, null, [side * 2.227, 0, edge - 2.71], 0.935, 5.78, 24)
  const initial = r.pick([1, -1])
  const make = (k, z, x = 0) => [x, step * k, z]
  const shade = ['Play kitchen', 'Foam works', 'Trampolines', 'Party loft', 'Top bunk', 'Lookout']
  let last
  for (let k = 1; k <= levels; k++) {
    const s = k % 2 ? initial : -initial
    const x = s * cx
    const y = step * k
    const color = pal[k % 4]
    const z = k % 2 ? end + 10.42 : edge - 10.42,
      into = k % 2 ? 1 : -1
    b.storey(shade[k - 1] ?? 'Play frame ' + k, y)
    const slot = make(k, edge - length * 0.5, x)
    box(b, color, lift(slot, -0.28), 2 * half, 0.28, length - 9.73, 0, 'floor')
    for (const j of [-1, 1]) {
      const side = slot[0] + j * (half - 0.19)
      for (let m = 0; m < length - 10; m += 5.77) {
        const at = [side, y, edge - 5.81 - m]
        if (Math.min(m, length - 10 - m) < 23) continue
        column(b, 'lemon', at, 0.138, 6.97, 10)
        if (m % 7 < 3) b.prop('props/hanging-strap', lift(at, 2.42), 0, 1.23)
      }
    }
    for (let j = 0; j < 6; j++) {
      const p = make(k, mix(end + 23, edge - 23, j / 5), x + r.range(-1.9, 1.9))
      const direction = j % 2 ? 1 : -1
      if (j % 3 === 1) {
        model(b, 'props/foam-roller', p, 0, 3.14, 0.97, 0.94)
        model(b, 'playplace/punch_bag', add(p, [direction * 2.77, 0.14, 0.81]), 0, 0.86, 1.74, 0.78)
      } else if (j % 3 === 2) {
        for (let i = -1; i <= 1; i++)
          model(b, 'playplace/arcade', add(p, [0, 0, i * 1.37]), (direction * Math.PI) / 2, 1.08, 1.87, 1.15)
      } else {
        b.effect('balls', lift(p, 0.11), { width: 3.2, depth: 3.42, count: 187 })
        for (const a of [-1, 1]) box(b, color, add(p, [a * 1.73, 0, 0]), 0.26, 0.67, 3.98)
        b.prop('props/bubble-pod', lift(p, 2.44), 0, 0.93)
      }
      b.lamp(lift(p, 3.17), j % 2 ? 0xf5dc95 : 0xa0d6ff, 28, 8)
    }
    const course = b.random('punch route ' + k)
    const rows = course.pick([
      [0, 3],
      [1, 4],
      [0, 2, 4],
      [1, 3, 4],
    ])
    const hand = course.pick([-1, 1])
    const duck = course.int(0, rows.length)
    for (const [index, j] of rows.entries()) {
      const p = make(k, mix(end + 23, edge - 23, (j + 0.5) / 5), x)
      swingRow(b, p, index % 2 ? -hand : hand, index === duck, color, index)
    }
    const low = make(k - 1, z, -s * (cx - half + 0.18))
    const high = make(k, z, s * (cx - half + 0.18))
    const middle = [r.range(-4.12, 4.12), y - step * 0.5, z + into * r.range(0.39, 1.84)]
    column(b, pal[(k + 1) % 4], lift(middle, -0.23), 3.23, 0.23, 16, 'floor')
    b.prop('props/birthday-banner', lift(middle, 2.68), Math.PI * 0.5, 1.13)
    b.mark('Birthday ' + k, middle)
    const colours = b.random('balloons ' + k)
    for (let j = 0; j < 7; j++) {
      const base = polar(middle, (j < 4 ? 1 : -1) * Math.PI * 0.5 + colours.range(-0.27, 0.27), 2.65)
      const tip = add(base, [
        colours.range(-0.31, 0.31),
        colours.range(2.48, 3.86),
        colours.range(-0.24, 0.24),
      ])
      b.effect('balloon', base, { tip, colour: colours.pick(pads) })
    }
    b.lamp(lift(middle, 2.27), 0xffcb79, 22, 10)
    for (const p of [low, high]) net(b, p, polar(middle, angle(middle, p), 2.77), 2.29, 0.51)
    const dz = into * r.range(8.43, 10.35)
    crawl(b, add(low, [0, 0, dz]), add(high, [0, 0, dz]), r)
    b.sign(lift(high, 2.39), s < 0 ? 0 : Math.PI, 1.71, 'PARTY   ' + (k + 1), 'NO SHOES', 'blue')
    for (const p of [high, low]) column(b, 'lemon', polar(p, Math.PI * 0.5, 1.63), 0.118, 3.21, 8)
    last = make(k, k % 2 ? edge - 7.26 : end + 7.26, x)
  }
  if (levels >= 2) {
    // A return tube snakes down the outside of the climbing frame. It lands
    // two storeys below the sign, behind the earlier arcade cabinets.
    const chuteZ = levels % 2 ? edge - 12.1 : end + 11.96
    const landingZ = levels % 2 ? end + 13.83 : edge - 14.52
    const out = Math.sign(last[0])
    for (const [z, k] of [
      [chuteZ, levels],
      [landingZ, levels - 2],
    ]) {
      box(b, 'lemon', [out * 29.15, step * k - 0.18, z], 2.84, 0.18, 4.26, 0, 'floor')
      b.lamp([out * 29.17, step * k + 2.59, z], 0xf2b86b, 11, 6)
    }
    slide(b, 29.43 * out, chuteZ, landingZ, step * 2, r.int(2, 4), 0.31, step * (levels - 2))
    b.mark('Return slide', [29.21 * out, step * levels, chuteZ])
  }
  threshold(b, last, levels % 2 ? -Math.PI / 2 : Math.PI / 2, 'lemon')
}

export function playplace(b) {
  const r = b.random('soft play')
  const h = r.range(5.1, 6.63),
    d = r.range(12.62, 16.84),
    s = r.pick([1, -1])
  Object.assign(b.data, {
    variant: s > 0 ? 'Double bend' : 'Drop chute',
    surface: 'carpet',
    slides: [],
    climate: {
      sky: 0x211e1f,
      fog: 0x362d23,
      density: 0.046,
      ambient: 0xf8d3a5,
      bounce: 0xd6996e,
      intensity: 0.37,
    },
    cycle: { initial: 0, period: 36, travel: 4.12, warning: 5, names: ['Upper net', 'Ball pit'] },
  })
  box(b, 'foam', [0, -0.32, 0], 42, 0.32, 2 * d + 15, 0, 'floor')
  box(b, 'black', [0, 13.29, 0], 42, 0.21, 2 * d + 15.21)
  partyRoof(b, 21, -d - 7.46, d + 7.46, 13.29)
  for (const side of [-1, 1]) {
    box(b, 'blue', [side * 21, 0, 0], 0.38, 13.3, 2 * d + 15)
    if (side === 1) box(b, 'plaster', [0, 0, d + 7.4], 42, 13.3, 0.29)
    else for (const x of [-1, 1]) box(b, 'plaster', [x * 12.31, 0, -d - 7.4], 17.41, 13.31, 0.29)
    for (let j = -3; j <= 3; j++) {
      const x = side * r.range(15.7, 17.48),
        z = j * 5.51
      frame(b, [x, 0, z], 5.38, 12.17, r.pick(pads))
      if (j % 2) {
        for (let y = 2.6; y < 11; y += 2.67) box(b, r.pick(pads), [x, y, z], 5.31, 0.28, 5.31, 0, 'detail')
      }
      b.lamp([x, 8.12, z], side > 0 ? 0xffaa47 : 0x6099cc, 14, 10)
    }
    // Stacks of blind transits seen beyond the playable cage.
    for (let j = 0; j < 3; j++) {
      const path = sample(36, (t) => [
        side * (13.11 + 1.12 * Math.cos(t * TAU * 2)),
        9.4 - j * 2 + 0.66 * Math.sin(t * TAU),
        d * (1 - 2 * t),
      ])
      tube(b, pads[j], path, 0.81, 14)
      for (let k = 0; k <= 36; k += 3) {
        const q = path[k]
        collar(b, 'blue', q, [0, 0, 1], 0.871, 0.134)
        if (k % 9 === 0)
          for (const dx of [-0.61, 0.61])
            pin(b, 'trim', add(q, [dx, 0.52, 0]), [q[0] + dx, 13.31, q[2]], 0.046)
      }
    }
  }
  const start = [0, h, d]
  box(b, 'blue', [0, h - 0.42, d], 18.11, 0.42, 6.12, 0, 'floor')
  for (const x of [-8.94, 8.94])
    for (const z of [d - 3, d + 3]) column(b, 'lemon', [x, 0, z], 0.18, h + 3.4, 12)
  slide(b, -s * 0.87, d - 2.75, -d + 2.04, h, s === 1 ? 2 : 1, s * 3.32)
  const half = h * 0.51
  for (const side of [-1, 1]) {
    const x = side * 7.55
    box(b, 'candy', [x, half - 0.32, 0], 3.89, 0.32, 4.82, 0, 'floor')
    net(b, [x, h, d - 2.77], [x, half, 2.18], 1.97, 0.38)
    net(b, [x, half, -2.17], [x, 0, -d + 1.85], 1.71, 0.57)
    for (let j = -1; j <= 1; j++)
      model(
        b,
        'playplace/punch_bag',
        [x + j * 1.18, half + 0.53, 0.12],
        0,
        0.52,
        1.55,
        0.52,
        j === 0 ? 'detail' : 'solid',
      )
    b.lamp([x, half + 1.46, 1.69], 0xffba77, 12, 7, { circuit: side > 0 ? 1 : 2 })
  }
  // The sling rides down under load. Its counterweight rises outside the net.
  const basket = [-s * 10.96, half, 0]
  b.motion({ delta: [0, -half, 0], weight: true, carry: true }, () => {
    box(b, 'lemon', lift(basket, -0.32), 3.26, 0.333, 3.26, 0, 'floor')
    b.data.probes.push({ type: 'sling', p: lift(basket, 0.013), group: b.group })
    for (let i = 0; i < 4; i++) {
      const q = polar(basket, Math.PI / 4 + (i * Math.PI) / 2, 2.09)
      // A passenger can leave the sling diagonally between the ropes.
      // Keep them in the same moving contact group as the basket.
      tube(b, 'skirt', [q, lift(q, 13)], 0.053, 8, 'solid')
    }
  })
  b.motion({ delta: [0, half, 0] }, () => column(b, 'blue', [-s * 13.2, 1.23, 0], 0.44, 2.21, 12))
  switchbox(b, [s * 8.67, h + 1.11, d - 2.59], Math.PI / 2, 'Lower the sling')
  for (let i = 0; i < 5; i++)
    model(b, 'playplace/arcade', [11.65, 0, 5.21 + i * 1.44], Math.PI / 2, 0.96, 1.89, 0.88)
  model(b, 'playplace/mascot', [-4.27, 0, -d - 3.12], 0, 1.51, 2.22, 1.09)
  model(b, 'props/height-chart', [2.78, h, d - 2.54], 0, 0.57, 1.82, 0.11)
  b.prop('props/bubble-pod', [-13.11, 6.49, -2.88], Math.PI / 2, 1.22)
  b.prop('props/birthday-banner', [0.19, 3.13, -d - 6.66], 0, 2.13)
  b.sign([-s * 0.87, h + 3.34, d - 2.676], Math.PI / 2, 1.89, 'ONE AT A TIME', 'CROUCH TO SLIDE', 'warning')
  plate(b, 'blue', [-s * 0.87, h + 3.34, d - 2.77], 2.03, 0.619, 0.151, 0, false)
  for (const j of [-1, 1])
    column(b, 'brass', [-s * 0.87 + j * 0.57, h + 2.05, d - 2.78], 0.036, 1.29, 8, 'detail')
  model(b, 'props/prize-wall', [-8.66, 0, -d - 6.81], 0, 4.89, 4.12, 0.74)
  for (let j = -1; j <= 1; j++) {
    b.effect('balls', [j * 6.7, 0.071, -d], { width: 6.9, depth: 5.3, count: 490 })
    b.lamp([j * 6, 4, -d], 0xffbc61, 24, 10)
    b.lamp([j * 6, h + 2.21, d], 0xffd8a4, 18, 11)
  }
  partyCircuit(b, d, b.random('party'))
  b.storey('Slide deck', h)
  b.start(add(start, [-s * 0.94, 0, 1.64]), [-s * 0.74, h, d - 7])
  b.data.spawn.pitch = -0.19
}
