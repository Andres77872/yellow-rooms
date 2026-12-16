import {
  add,
  box,
  column,
  lerp,
  lift,
  local,
  mix,
  polar,
  railing,
  sample,
  smooth,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { fabric } from '../fabric.js'
import { stairs } from '../stairs.js'
import { slab } from '../slab.js'
import { terrain, perimeter } from '../terrain.js'
import { model, switchbox, threshold } from '../kit.js'
import { beam, collar, globe, pin, plate } from '../stock.js'

// The canal sees the backs of the houses. A cold window switches on in
// the same upstairs room on each block when the sprinklers change banks.
function backLots(b, p, a, w, length, h, apex, index) {
  const at = local(p, a),
    rear = a + Math.PI
  const r = b.random('television ' + p)
  const eaves = w + 0.53
  const live = index % 3
  for (const s of [-1, 1]) {
    const z = s * w * 0.539
    for (let y = 0.87; y < h - 1; y += 2.54) {
      const pane = at(-length - 0.11, y, z)
      plate(b, 'paint', at(-length - 0.044, y + 0.741, z), 0.114, 1.68, 1.99, a, false)
      if ((s > 0 && live) || r.chance(0.31)) {
        b.lamp(
          at(-length - 0.55, y + 0.76, z),
          s > 0 ? 0x85cbff : 0xffbd75,
          12,
          7,
          {
            cue: s > 0 ? 'tv' : 'model',
            circuit: s > 0 ? live : 0,
            heading: a + Math.PI / 2,
            span: 1.66,
            size: 0.46,
            pattern: 2,
            direction: [Math.cos(rear), -0.31, Math.sin(rear)],
            cutoff: 0.14,
          },
          () => box(b, 'litWindow', pane, 0.034, 1.48, 1.82, a, 'detail'),
        )
      } else plate(b, 'glass', lift(pane, 0.74), 0.033, 1.48, 1.82, a, false)
      for (const dx of [-0.446, 0, 0.446])
        plate(b, 'paint', at(-length - 0.142, y + 0.743, z + dx), 0.054, 1.51, 0.036, a, false)
      plate(b, 'paint', at(-length - 0.14, y + 0.83, z), 0.059, 0.053, 1.88, a, false)
      plate(b, 'paint', at(-length - 0.09, y - 0.054, z), 0.234, 0.094, 2.08, a)
    }
    const x = -length + 0.39
    const g = eaves * s
    beam(b, 'paint', at(-length - 0.42, h - 0.042, g), at(0.43, h - 0.042, g), 0.162, 0.18)
    beam(b, 'paint', at(-length - 0.42, h, g), at(-length - 0.42, apex, 0), 0.152, 0.168)
    for (let j = 0; j < 9; j++) {
      const u = -length + (length * j) / 8
      beam(b, 'paint', at(u, h - 0.267, w * s), at(u, h - 0.06, g), 0.086, 0.081, false)
    }
    tube(
      b,
      'trim',
      [
        at(x, h, g),
        at(x, h - 0.34, g),
        at(x, h - 0.61, s * (w + 0.08)),
        at(x, 0.073, s * (w + 0.08)),
        at(x, 0.012, s * (w + 0.31)),
      ],
      0.059,
      9,
    )
    for (const dy of [0.66, h - 0.81])
      plate(b, 'trim', at(x, dy, s * (w + 0.081)), 0.151, 0.047, 0.184, a, false)
    const conduit = at(-length - 0.067, 0.62, s * (w - 0.27))
    pin(b, 'trim', lift(conduit, -1.6), lift(conduit, h - 0.56), 0.033)
    plate(b, 'paint', lift(conduit, 0.63), 0.154, 0.518, 0.362, a)
    pin(b, 'trim', lift(conduit, 0.68), polar(conduit, rear, 0.121, 0.68), 0.119)
    globe(b, 'glass', polar(conduit, rear, 0.123, 0.68), 0.109, 0.202, 0.202, a)
    const vent = s > 0 ? 0 : -length
    plate(b, 'paint', at(vent, h + 0.711, 0), 0.155, 0.91, 1.21, a, false)
    for (let j = 0; j < 7; j++)
      plate(b, 'skirt', at(vent + s * 0.096, h + 0.377 + j * 0.108, 0), 0.089, 0.063, 0.99, a, false)
  }
  const x = -length * 0.71
  const roof = at(x, apex, 0)
  plate(b, 'brick', at(x, apex + 0.104, 0.93), 0.711, 1.89, 0.57, a)
  plate(b, 'concrete', at(x, apex + 1.076, 0.93), 0.834, 0.124, 0.681, a)
  if (live === 2) {
    pin(b, 'trim', lift(roof, -0.14), lift(roof, 1.91), 0.037)
    const boom = lift(roof, 1.81)
    const dir = local(boom, a + 0.63)
    pin(b, 'trim', dir(-0.91, 0, 0), dir(0.91, 0, 0), 0.029)
    for (let j = 0; j < 7; j++) {
      const span = 0.74 - j * 0.076
      pin(b, 'trim', dir(-0.81 + j * 0.27, 0, -span), dir(-0.81 + j * 0.27, 0, span), 0.019)
    }
    tube(
      b,
      'black',
      [
        boom,
        lift(roof, 0.14),
        at(-length - 0.54, apex, 0),
        at(-length - 0.141, h + 0.32, 0.962),
        at(-length, h - 0.49, 1.21),
      ],
      0.018,
      6,
    )
  }
}

function boulevard(b, at, rows, road, side) {
  for (const s of [-1, 1]) {
    const lip = (z, u, dy) => at(road(z, side) + (5.68 + u) * s, z, dy)
    const pairs = (a, h, c, v) => rows.map((z) => [lip(z, a, h), lip(z, c, v)])
    strip(b, 'concrete', pairs(0, 0.057, 0.071, 0.146), 'detail')
    strip(b, 'concrete', pairs(0.071, 0.146, 0.28, 0.151), 'detail')
    strip(b, 'concrete', pairs(0.28, 0.151, 0.363, -0.029), 'detail')
    strip(b, 'stone', pairs(0.61, 0.036, 1.93, 0.036), 'detail')
    for (const [i, z] of rows.entries()) {
      if (i % 2) continue
      const a = lip(z, 0.611, 0.043),
        c = lip(z, 1.924, 0.043)
      beam(b, 'skirt', a, c, 0.018, 0.008, false)
      if (i % 20 !== 6) continue
      const q = lip(z, -0.31, 0.074)
      plate(b, 'black', q, 0.433, 0.047, 0.841, 0, false)
      for (let k = -5; k <= 5; k++)
        plate(b, 'trim', add(q, [0, 0.026, k * 0.074]), 0.46, 0.036, 0.039, 0, false)
    }
  }
}

function house(b, p, a, r, i) {
  const at = local(p, a)
  const h = r.pick([3.05, 5.57]),
    w = r.range(3.59, 4.62),
    length = r.range(6.2, 8.38)
  const tint = r.pick([0xf3edbd, 0xcccce0, 0xd6ebee, 0xd7c9bf])
  b.tint(tint, () => box(b, 'siding', at(-length / 2, -1.51, 0), length, h + 1.51, w * 2, a))
  box(b, 'stone', at(-length / 2, -1.41, 0), length + 0.08, 1.71, w * 2 + 0.08, a, 'detail')
  const apex = h + r.range(1.86, 3.16)
  backLots(b, p, a, w, length, h, apex, i)
  for (const sign of [-1, 1]) {
    const e = w + 0.53
    b.quad(
      'shingles',
      at(0.42, h, e * sign),
      at(-length - 0.43, h, e * sign),
      at(-length - 0.43, apex, 0),
      at(0.42, apex, 0),
    )
    tube(b, 'paint', [at(0.42, h, e * sign), at(0.42, apex, 0)], 0.093, 5)
    for (let y = 1; y < h - 1; y += 2.5) {
      const z = w * 0.628 * sign
      box(b, 'paint', at(0.062, y, z), 0.16, 1.62, 1.71, a, 'detail')
      box(b, r.chance(0.18) ? 'bulb' : 'glass', at(0.157, y + 0.094, z), 0.049, 1.43, 1.54, a, 'detail')
      box(b, 'paint', at(0.199, y + 0.08, z), 0.044, 1.46, 0.059, a, 'detail')
      box(b, 'paint', at(0.199, y + 0.83, z), 0.044, 0.072, 1.54, a, 'detail')
      for (const side of [-1, 1])
        box(b, 'skirt', at(0.102, y, z + side * 1.13), 0.071, 1.59, 0.38, a, 'detail')
    }
    column(b, 'paint', at(1.43, -0.23, sign * 1.28), 0.073, 2.87, 8)
    column(b, 'trim', at(0.11, -0.34, sign * (w - 0.23)), 0.045, h + 0.36, 8, 'detail')
  }
  for (const x of [0, -length]) b.tri('siding', at(x, h, -w - 0.5), at(x, h, w + 0.5), at(x, apex, 0))
  box(b, 'paint', at(0.78, 2.59, 0), 1.82, 0.14, 3.33, a)
  box(b, 'concrete', at(0.74, -0.42, 0), 1.74, 0.69, 3.14, a)
  box(b, 'green', at(0.045, 0.27, 0), 0.21, 2.21, 1.03, a, 'detail')
  for (const s of [-1, 1]) {
    plate(b, 'paint', at(0.101, 1.43, s * 0.56), 0.156, 2.39, 0.096, a)
    plate(b, 'trim', at(1.43, 0.484, s * 1.28), 0.239, 0.42, 0.224, a)
    for (const y of [0.87, 1.56, 2.12])
      plate(b, 'green', at(0.157, y, s * 0.22), 0.049, 0.43, 0.33, a, false)
    for (const j of [-1, 1])
      beam(b, 'paint', at(1.43, 2.131, s * 1.28), at(1.43, 2.606, s * 1.28 + j * 0.33), 0.081, 0.079)
  }
  box(b, 'brass', at(0.168, 1.14, 0.39), 0.16, 0.088, 0.089, a, 'detail')
  if (i % 3 !== 1) {
    b.prop('props/porch-lantern', at(0.25, 1.79, 0.99), a - Math.PI / 2)
    b.lamp(at(0.65, 2, 0.87), 0xffbb6d, 9, 7, { circuit: (i % 2) + 1 })
  }
  model(b, 'suburb/mailbox', at(3.89, -0.06, -2.63), a - Math.PI / 2, 0.43, 1.32, 0.57)
  if (i % 3 === 0) model(b, 'suburb/kids_bike', at(1.16, 0.05, 2.39), a, 1.26, 0.82, 0.49)
  if (i % 4 === 0) model(b, 'suburb/gnome', at(2.62, 0, -1.16), a, 0.27, 0.47, 0.28, 'detail')
  // Put the rear of the pole against the siding. The GLB origin is
  // the centre of the complete backboard, 46 cm in front of the post.
  if (i % 3 === 1) b.prop('props/basketball-hoop', at(0.49, 0, w - 0.32), a - Math.PI / 2)
  if (i % 2 === 0) {
    b.prop('props/lawn-sprinkler', at(2.86, 0.06, 2.29), a)
    b.effect('spray', at(2.86, 0.25, 2.29), { circuit: i % 4 === 0 ? 1 : 2 })
  }
  if (i % 3 !== 1) model(b, 'props/hedge', at(3.86, -0.31, 2.37), a + Math.PI / 2, 2.31, 1.39, 0.73)
  if (i % 4 === 1) model(b, 'suburb/doghouse', at(-2.05, 0, signOf(a) * (w + 0.9)), a, 1.36, 1.32, 1.3)
}
const signOf = (a) => (a ? 1 : -1)

function fence(b, at, start, end, gate = false) {
  const distance = Math.hypot(start[0] - end[0], start[1] - end[1])
  const n = Math.ceil(distance / 0.24)
  const points = sample(n, (t) => at(mix(start[0], end[0], t), mix(start[1], end[1], t), -0.1))
  const heading = Math.atan2(end[1] - start[1], end[0] - start[0])
  for (const [i, p] of points.entries()) {
    const post = i % 10 === 0
    const h = post ? 1.36 : 1.18 + 0.028 * Math.cos(i * 16)
    const u = local(p, heading)
    box(b, 'siding', p, post ? 0.146 : 0.192, h, post ? 0.134 : 0.048, heading, 'detail')
    if (!post) b.tri('paint', u(-0.096, h, 0), u(0.096, h, 0), u(0, h + 0.102, 0), 'detail')
  }
  for (const h of [0.38, 0.94])
    tube(
      b,
      gate ? 'red' : 'paint',
      points.map((p) => lift(p, h)),
      0.045,
      4,
    )
  strip(
    b,
    null,
    points.map((p) => [p, lift(p, 1.18)]),
    'rail',
  )
}

function tower(b, p) {
  for (let i = 0; i < 6; i++) {
    const a = (TAU * i) / 6
    const q = polar(p, a, 3.88, -1.4),
      end = polar(p, a, 2.46, 16)
    tube(b, 'trim', [q, end], 0.16, 9, 'solid')
    tube(b, 'iron', [q, polar(p, a + TAU / 6, 2.46, 16)], 0.059, 6)
  }
  b.prop('props/water-tower', lift(p, -0.87), 0, 1.56)
  column(b, 'signal', lift(p, 21.14), 0.21, 0.31, 10, 'detail')
  b.mark('Water tower', p)
}

function verges(b, at, road, depth, homes) {
  const r = b.random('verges')
  for (let i = 0; i < 10200; i++) {
    const z = r.range(-depth + 1, depth - 1),
      margin = r.chance(0.57) ? r.range(4.86, 10.22) : r.range(17.3, 32.68)
    const x = (road(z) + margin * r.pick([-1, 1])) * r.pick([-1, 1])
    if (homes.some(({ p }) => Math.abs(p[0] - x) < 7.42 && Math.abs(p[2] - z) < 6.71)) continue
    const p = at(x, z, -0.013)
    const h = r.range(0.076, 0.24) * (margin > 18 ? 1.56 : 0.85)
    const color = r.pick([0x98ad67, 0xf2c969, 0x779048, 0xd5c277])
    b.tint(color, () => {
      for (let j = 0; j < 3; j++) {
        const a = r.range(0, TAU)
        b.tri('reed', polar(p, a, 0.026), polar(p, a, -0.026), polar(p, a + 1.57, h * 0.51, h), 'detail')
      }
    })
  }
  function branch(p, a, length, radius, n) {
    const u = polar(p, a, length * (n === 4 ? 0.17 : 0.44), length * r.range(0.61, 0.89))
    tube(b, 'bark', [p, u], radius, n > 2 ? 6 : 4, 'detail', false)
    if (n > 0)
      for (let i = 0; i < 3; i++)
        branch(
          u,
          a + (i * TAU) / 3 + r.range(-0.61, 0.63),
          length * r.range(0.51, 0.86),
          radius * 0.59,
          n - 1,
        )
  }
  for (let i = 0; i < 14; i++) {
    const side = i % 2 ? 1 : -1
    const p = at(side * r.range(71.5, 76), r.range(-depth * 0.91, depth * 0.91))
    column(b, null, p, 0.19, 2.8, 7)
    branch(lift(p, -0.084), r.range(0, TAU), r.range(3.64, 5.24), 0.193, 4)
  }
}

// In the cut the mower stops exactly at the chain-link fence. On the
// other side only a narrow band of dry stems survives along each kerb.
function banks(b, at, road, drain, d, crossings) {
  const r = b.random('summer grass')
  const palette = [0x8c894f, 0x777739, 0xb4a75f, 0x787040, 0x959457]
  const plant = (x, z, h) => {
    const [u, y, v] = at(x, z)
    const a = r.range(0, TAU)
    const c = 0.82 * h * Math.cos(a),
      s = 0.82 * h * Math.sin(a)
    b.tint(r.pick(palette), () =>
      b.part('unbound', 'tuft', [c, 0, s, 0, 0, h, 0, 0, -s, 0, c, 0, u, y, v, 1], false),
    )
  }
  b.relief(29, () => {
    for (const s of [-1, 1]) {
      for (let i = 0; i < 72 * d; i++) {
        const z = r.range(-d + 0.53, d - 0.53)
        if (crossings.some((t) => Math.abs(t - z) < 4.31)) continue
        if (i % 5 === 0) {
          const x = road(z, s) + r.pick([-1, 1]) * r.range(7.69, 8.11)
          plant(x, z, r.range(0.076, 0.187))
          continue
        }
        const margin = i % 3 ? r.range(2.62, 9.37) : r.range(8.98, 9.75)
        const x = drain(z) + s * margin
        const patch = 0.44 + 0.56 * Math.cos(z * 0.62 + 1.13 * s + 2.91 * margin) ** 2
        plant(x, z, r.range(0.17, 0.47) * patch)
      }
    }
  })
}

// Repeat the same few suburban rooflines over the crest. The second
// street sits a little higher, so the upper rooms survive the low mist.
function skyline(b, width, depth, grade) {
  const r = b.random('beyond Elm Drive')
  const home = (p, heading) => {
    const at = local(p, heading)
    const w = r.range(3.98, 5.33),
      h = r.pick([3.19, 5.8])
    const apex = h + r.range(1.71, 3.39)
    b.tint(r.pick([0xe3c4a6, 0xccd1de, 0xabb3c4, 0xd3bdbe]), () =>
      plate(b, 'siding', at(-4.5, h - 14, 0), 9, 28, w * 2, heading, false),
    )
    b.tri('siding', at(0, h, -w), at(0, apex, 0), at(0, h, w), 'detail')
    for (const s of [-1, 1]) {
      const z = s * (w + 0.17)
      b.quad('shingles', at(0.32, apex, 0), at(-9.15, apex, 0), at(-9.15, h, z), at(0.32, h, z), 'detail')
      beam(b, 'paint', at(0.32, h, z), at(0.32, apex, 0), 0.181, 0.18, false)
      for (let y = h - 1.31; y > 1; y -= 2.58) {
        const mat = r.chance(0.34) ? 'litWindow' : 'glass'
        plate(b, mat, at(0.04, y, z * 0.54), 0.11, 1.32, 1.74, heading, false)
        plate(b, 'paint', at(0.1, y, z * 0.54), 0.034, 1.34, 0.082, heading, false)
      }
    }
    plate(b, 'brick', at(-6.74, apex, 0.63), 0.69, 2.41, 0.68, heading, false)
  }
  for (const s of [-1, 1]) {
    for (const row of [0, 1]) {
      const shift = row * 19.4 + 9.7
      for (let z = -depth + row * 7.2; z < depth; z += 14.4) {
        home([s * (width / 2 + shift), grade(z) + row * 5.14, z], s > 0 ? Math.PI : 0)
      }
      for (let x = -width / 2 + row * 7.2; x < width / 2; x += 14.4)
        home([x, grade(s * depth) + row * 5.14, s * (depth + shift)], (-s * Math.PI) / 2)
    }
  }
}

// These lots are cut into the hillside before meshing. The front and rear
// doors share a slab with the garden and the upstairs landing really sees
// the dining room below. The radio house has an extra flight into the loft.
function address(b, lot, r) {
  const { p, s, number, goal } = lot
  const a = s === 1 ? Math.PI : 0,
    at = local(p, a)
  const h = 3.39,
    depth = 6.24,
    wide = 6.95
  const stories = goal ? Math.max(3, (b.plan?.levels ?? 5) - 2) : 2
  b.data.homes.push({ p, number, height: h, wide, depth, stories })
  slab(b, 'wood', p[1] + 0.014, p[0] - wide, p[0] + wide, p[2] - depth, p[2] + depth, [], 'detail')
  box(b, 'carpet', at(3, 0.017, -0.37), 5.91, 0.014, 1.76, a, 'detail')
  for (const x of [-3.41, 3.41]) {
    tube(b, 'black', [at(x, h, -0.57), at(x, 2.61, -0.57)], 0.023)
    column(b, 'bulb', at(x, 2.51, -0.57), 0.21, 0.17, 9, 'detail')
  }
  b.prop('props/wall-clock', at(1.32, 1.7, 6.06), a + Math.PI, 0.91)
  model(b, 'furniture/plant', at(-4.91, 0, 2.79), a, 1, 1.71, 0.94)
  b.prop('props/chalk', at(2.61, 0.58, 1.63), a)
  const wallColour = r.pick([0xb3bbaa, 0xd5ac8b, 0x99b1c4, 0xa8a2b4])
  function opening(u, v, dy) {
    box(b, 'siding', at(u, dy, v), 0.18, h, depth - 1.08)
    box(b, 'veneer', at(u, dy, Math.sign(v) * 1.07), 0.27, 2.31, 0.093, a)
  }
  for (const side of [-1, 1]) {
    const x = wide * side
    for (const v of [-1, 1]) b.tint(wallColour, () => opening(x, v * (depth + 1.08) * 0.5, 0))
    box(b, 'paint', at(x, 2.26, 0), 0.21, h - 2.26, 2.17)
    b.tint(wallColour, () => box(b, 'siding', at(x, h, 0), 0.21, h * (stories - 1), depth * 2))
    b.tint(wallColour, () => box(b, 'siding', at(0, 0, side * depth), wide * 2 + 0.15, h * stories, 0.19))
    for (let k = 0; k < stories; k++) {
      const y = h * k
      for (const z of [-3.76, 3.76]) {
        box(b, 'paint', at(x + 0.114 * side, y + 0.91, z), 0.14, 1.68, 2)
        const pane = at(x + 0.194 * side, y + 1.02, z)
        if (r.chance(0.52) || goal) {
          const tint = goal && k > 0 ? 0x9dd5ff : 0xffc078
          b.lamp(
            at(x + 0.62 * side, y + 1.82, z),
            tint,
            11,
            6.7,
            {
              heading: a + Math.PI / 2,
              span: 1.76,
              size: 0.48,
              pattern: 2,
              direction: [Math.cos(a) * side, -0.23, Math.sin(a) * side],
              cutoff: 0.12,
            },
            () => box(b, 'litWindow', pane, 0.043, 1.48, 1.82, 0, 'detail'),
          )
        } else box(b, 'glass', pane, 0.043, 1.48, 1.82, 0, 'detail')
        box(b, 'trim', at(x + 0.226 * side, y + 0.94, z), 0.046, 1.69, 0.061, 0, 'detail')
        box(b, 'paint', at(x + 0.226 * side, y + 1.61, z), 0.052, 0.057, 1.86, 0, 'detail')
        box(b, 'pane', at(x - 0.126 * side, y + 0.84, z), 0.036, 1.69, 1.81, 0, 'detail')
      }
    }
    column(b, 'paint', at(wide + 2.12, -0.08, side * 2.78), 0.097, 2.94, 10)
  }
  box(b, 'shingles', at(wide + 1.48, 2.84, 0), 3.02, 0.19, 6.41)
  b.prop('props/porch-lantern', at(wide + 0.25, 1.85, 1.53), a - Math.PI / 2)
  b.sign(at(wide + 0.145, 1.47, -1.52), a, 0.69, String(number), goal ? 'ON AIR' : 'ELM DRIVE', 'service')
  b.lamp(at(wide + 0.56, 2.19, 1.48), 0xffd69a, goal ? 23 : 15, 8, {
    down: 0.54,
    size: 0.11,
    pattern: goal ? 2 : 0,
  })
  b.mark('No. ' + number, at(wide + 1.03, 0, 0))
  for (let k = 1; k < stories; k++) {
    const y = k * h
    const z = k % 2 ? -4.37 : 4.37,
      dir = k % 2 ? 1 : -1
    const hole = at(0, y, z)
    slab(b, k === 1 ? 'wood' : 'carpet', p[1] + y, p[0] - wide, p[0] + wide, p[2] - depth, p[2] + depth, [
      [p[0] - 3.666, p[0] + 3.666, hole[2] - 1.13, hole[2] + 1.13],
    ])
    stairs(b, at(dir * 3.68, y - h, z), at(-dir * 3.68, y, z), 2.16, 'wood', 'veneer')
    railing(b, 'veneer', [at(3.66, y, z + 1.14), at(-3.66, y, z + 1.14)])
    railing(b, 'veneer', [at(3.66, y, z - 1.14), at(-3.66, y, z - 1.14)])
    railing(b, 'veneer', [at(dir * 3.66, y, z - 1.14), at(dir * 3.66, y, z + 1.14)])
    b.lamp(at(0, y + 1.82, z), 0xffca8c, 12, 7)
  }
  const apex = h * stories
  for (const j of [1, -1]) {
    b.quad(
      'shingles',
      at(-7.49, apex, 6.72 * j),
      at(7.49, apex, 6.72 * j),
      at(7.49, apex + 2.87, 0),
      at(-7.49, apex + 2.87, 0),
    )
    const x = j * wide
    b.tri('siding', at(x, apex, -depth), at(x, apex, depth), at(x, apex + 2.87, 0))
  }
  model(b, 'furniture/sofa', at(3.79, 0, 3.27), a + Math.PI, 2.84, 1.13, 1.18)
  model(b, 'furniture/table', at(3.79, 0, 1.63), a, 1.83, 0.56, 0.79)
  model(b, 'furniture/tv', at(2.83, 0.56, 1.62), a, 0.78, 0.55, 0.34, 'detail')
  model(b, 'furniture/fridge', at(-5.85, 0, 5.37), a, 0.92, 1.98, 0.98)
  model(b, 'furniture/counter', at(-3.02, 0, 5.58), a, 3.81, 0.96, 0.84)
  model(b, 'furniture/table', at(-3.27, 0, 2.72), a, 2.33, 0.82, 1.31)
  for (const j of [-1, 1])
    model(b, 'furniture/chair', at(-3.12 + j * 1.62, 0, 2.71), a + (j * Math.PI) / 2, 0.57, 1.01, 0.62)
  model(b, 'furniture/bookshelf', at(-1.34, 0, -2.78), a, 2.72, 2.31, 0.48)
  box(b, 'brocade', at(2.34, 0.018, 2.17), 5.41, 0.016, 3.59, a, 'detail')
  for (const z of [-1.91, 1.13]) b.lamp(at(-1.3, 2.58, z), 0xffbf85, 15, 9)
  // Place a split bedroom, a family recess and one address-specific
  // activity on the landing. Both stair mouths stay in the outer aisles.
  const decor = b.random('upstairs ' + number)
  const motif = goal ? 'Listening room' : decor.pick(['Sewing room', 'Television room', 'Nursery'])
  const upper = (x, y, z) => at(x, h + y, z)
  for (const dz of [-1, 1]) {
    box(b, 'plaster', upper(0.56, 0, 1.76 * dz), 0.178, 3.34, 1.74, a)
    for (const dy of [0.042, 2.48])
      box(b, 'veneer', upper(0.56, dy, 1.76 * dz), 0.21, 0.12, 1.77, a, 'detail')
  }
  box(b, 'plaster', upper(0.56, 2.34, 0), 0.178, 1.01, 1.82, a)
  box(b, 'brocade', upper(-2.26, 0.006, -0.32), 3.71, 0.012, 3.24, a, 'detail')
  model(b, 'furniture/nightstand', upper(5.31, 0, -1.39), a, 0.82, 0.67, 0.68)
  column(b, 'brass', upper(5.37, 0.67, -1.37), 0.048, 0.37, 8, 'detail')
  column(b, 'bulb', upper(5.37, 1.02, -1.37), 0.24, 0.23, 9, 'detail', 0.14)
  b.lamp(upper(5.33, 1.07, -1.4), 0xffcd89, 5.4, 5)
  if (motif === 'Nursery') {
    model(b, 'suburb/kids_bike', upper(-2.43, 0, -1.74), a + 0.61, 1.47, 0.91, 0.59)
    for (let i = 0; i < 18; i++)
      box(
        b,
        decor.pick(['candy', 'blue', 'lemon', 'green']),
        upper(decor.range(-3.8, -1.3), 0, decor.range(-1.36, 1.16)),
        0.167,
        0.173,
        0.164,
        decor.range(0, TAU),
        'detail',
      )
  } else {
    model(b, 'furniture/table', upper(-2.76, 0, -1.95), a, 2.37, 0.78, 0.87)
    model(b, 'furniture/chair', upper(-2.45, 0, -0.87), a + 0.18, 0.59, 0.99, 0.68)
    if (motif === 'Listening room') {
      b.prop('house/radio', upper(-2.83, 0.78, -1.98), a, 0.89)
      b.effect('transformer', upper(-2.83, 0.93, -1.98))
      tube(b, 'black', [upper(-2.9, 0.8, -2.27), upper(-2.96, 2.26, -2.54), upper(-3.25, 3.42, -2.91)], 0.015)
      b.sign(upper(0.429, 1.69, 1.74), a + Math.PI, 1.12, 'ON AIR', 'ATTIC RELAY', 'theatre')
    } else if (motif === 'Television room') {
      model(b, 'furniture/tv', upper(-2.85, 0.78, -1.96), a, 1.13, 0.81, 0.47, 'detail')
      b.lamp(upper(-2.81, 1.23, -1.44), 0x75d4ff, 8, 5, { circuit: 2 })
    } else {
      for (let j = 0; j < 8; j++)
        column(b, j % 2 ? 'rose' : 'green', upper(-3.41 + j * 0.18, 0.78, -1.9), 0.067, 0.16, 8, 'detail')
      b.prop('props/tape-measure', upper(-2.19, 0.82, -2.18), a)
    }
  }
  b.mark(motif, upper(-2.4, 0, 0.53))
  for (const v of [-1, 1]) {
    for (const z of [-3.76, 3.76]) {
      for (const k of [-1, 1]) {
        box(b, 'wood', upper(wide * v - v * 0.163, 0.73, z + k * 0.98), 0.13, 1.94, 0.097, a, 'detail')
        box(b, 'fabric', upper(wide * v - v * 0.28, 0.53, z + k * 0.91), 0.119, 2.19, 0.29, a, 'detail')
      }
      box(b, 'wood', upper(wide * v - v * 0.213, 0.731, z), 0.243, 0.087, 2.14, a, 'detail')
    }
  }
  if (!goal) {
    box(b, 'ceiling', upper(0, h - 0.054, 0), wide * 2, 0.046, depth * 2, a)
    model(b, 'furniture/rack', upper(-4.1, 0, 5.37), a, 1.97, 1.86, 0.59)
    model(b, 'furniture/washer', upper(-5.72, 0, 5.25), a, 1.11, 1.23, 1.08)
    tube(b, 'black', [upper(3.88, h, 4.09), upper(3.88, 2.36, 4.09)], 0.014)
    column(b, 'bulb', upper(3.88, 2.35, 4.09), 0.132, 0.27, 8, 'detail')
    b.lamp(upper(3.88, 2.21, 4.09), 0xfce4b9, 8.64, 6)
  } else {
    for (let j = 0; j < 24; j++) {
      const x = decor.range(-4.86, 1.74)
      const z = decor.range(-1.61, 1.02)
      box(b, 'plastic', upper(x, h + 0.014, z), 0.21, 0.009, 0.29, decor.next() * TAU, 'detail')
    }
    const wires = sample(55, (t) => at(-4.41 + 7.71 * t, 2 * h + 0.043, Math.sin(t * TAU * 3) * 0.42 - 0.42))
    tube(b, 'black', wires, 0.021, 6)
    for (let j = 0; j < 4; j++)
      model(b, 'furniture/cabinet', upper(-4.91 + j * 1.43, h, 5.19), a, 1.26, 1.77, 0.64)
    b.lamp(upper(0.73, h + 2.24, -0.54), 0xbd3226, 16, 6, { circuit: 2, cue: 'broadcast' })
  }
  model(b, 'furniture/bed', at(4.52, h, 0.47), a, 2.22, 1.18, 2.38)
  model(b, 'furniture/wardrobe', at(-6.19, h, -0.62), a - Math.PI / 2, 2.69, 2.41, 0.67)
  b.lamp(at(1.47, h + 2.64, 0.56), 0xffd7ac, 15, 9)
  if (goal) {
    const y = h * (stories - 1)
    // Additional residential landings use the same alternating staircase
    // as the first bedroom. Keep both ends and the centre aisle clear.
    for (let k = 2; k < stories - 1; k++) {
      const level = h * k
      b.storey('Radio house ' + (k + 1), p[1] + level)
      if (k % 2) {
        model(b, 'furniture/sofa', at(1.63, level, 1.71), a + Math.PI, 2.81, 1.08, 1.26)
        model(b, 'furniture/tv', at(1.71, level, -1.93), a, 1.64, 1.05, 0.67)
      } else {
        model(b, 'furniture/table', at(-1.76, level, 1.63), a, 2.37, 0.77, 1.14)
        b.prop('house/radio', at(-1.65, level + 0.79, 1.62), a)
        b.effect('carrier', at(-1.65, level + 0.79, 1.62))
      }
      b.lamp(at(0.35, level + 2.82, -0.56), 0xffe0a9, 21, 9, { circuit: k % 3 })
    }
    for (let i = 0; i < 7; i++) {
      const x = -5.46 + i * 1.83
      tube(b, 'wood', [at(x, y + 2.82, -depth), at(x, y + 5.71, 0), at(x, y + 2.82, depth)], 0.113, 6)
      if (i % 3) model(b, 'furniture/rack', at(x, y, stories % 2 ? -4.96 : 4.96), a, 1.41, 1.73, 0.87)
    }
    model(b, 'furniture/table', at(-4.31, y, -0.73), a, 2.21, 0.81, 1.07)
    b.prop('house/radio', at(-4.11, y + 0.81, -0.72), a)
    b.effect('pa', at(-4.31, y + 1, -0.73))
    b.lamp(at(-3.71, y + 2.68, -0.82), 0xffd198, 22, 8)
    b.prop('props/radio-mast', at(-4.26, apex + 1.93, -1.42), a, 0.44)
    b.effect('transmission', at(-4.26, apex + 1.93 + 24.2775 * 0.44, -1.42))
    b.effect('carrier', at(-4.11, y + 1.14, -0.72))
    b.lamp(at(-3.72, y + 1.11, -0.72), 0x8bf5c1, 1.75, 3.6, { cue: 'broadcast', size: 0.06 })
    b.lamp(at(-4.26, apex + 1.93 + 24.2775 * 0.44, -1.42), 0xff3214, 15, 11, { cue: 'mast', size: 0.14 })
    threshold(b, at(-wide + 0.27, y, -2.68), a, 'wood')
    b.storey('Radio house', p[1] + h)
    b.storey('Attic', p[1] + y)
  }
}
// A concrete relief crossing over the storm drain. In the flood channel
// the player can see the fence motor before climbing out of the water.
// The side grille follows the same irrigation circuit as the rear gates.
function stormCut(b, at, drain, side, slot, design) {
  const half = design.range(4.29, 8.06)
  const z = slot + half + 5.3,
    height = design.range(2.18, 3.01)
  const cross = (t) => {
    const d = z + half * t,
      x = drain(d)
    const y = at(x, d, height)[1]
    return [
      [x - 8.17, y, d],
      [x + 8.17, y, d],
    ]
  }
  const roof = sample(18, (t) => cross(t * 2 - 1))
  strip(b, 'concrete', roof)
  strip(
    b,
    'asphalt',
    roof.map((pair) => pair.map((p) => lift(p, 0.37))),
    'detail',
  )
  for (const j of [0, 1]) {
    const edge = roof[j * 18],
      z = edge[0][2],
      x = drain(z)
    strip(
      b,
      'stone',
      edge.map((p) => [p, lift(p, 0.68)]),
    )
    const y = edge[0][1]
    for (const s of [-1, 1]) {
      const post = at(x + s * 3.51, z, -0.17)
      box(b, 'concrete', post, 1.09, y - post[1] + 0.037, 0.88)
      for (const off of [-0.31, 0.31]) tube(b, 'rust', [add(post, [off, 0, 0]), [post[0] + off, y, z]], 0.071)
    }
    b.sign(
      [x, y + 0.32, z + (j ? 0.063 : -0.063)],
      j ? Math.PI * 0.5 : -Math.PI * 0.5,
      1.92,
      'NO SWIMMING',
      'STORM RELIEF',
      'warning',
    )
    b.effect('drips', [x - 1.64, y - 0.037, z], { height: height, width: 1.24 })
    b.lamp([x, y - 0.31, z], j ? 0x75aec2 : 0xe79947, 8.42, 6)
  }
  for (const s of [-1, 1])
    for (let j = 0; j < 3; j++) {
      const pipe = roof.map(([a, c]) => add(lerp(a, c, 0.5), [s * (2.29 + 0.18 * j), -0.173, 0]))
      tube(b, 'rust', pipe, 0.072, 8)
    }
  b.mark('Storm relief', at(drain(z), z))
  const bank = (t) => at(drain(t) + side * 9.48, t)
  const gates = sample(11, (t) => lift(bank(slot + 5.94 * (t - 0.5)), -0.27))
  for (const point of [gates[0], gates.at(-1)]) {
    box(b, 'iron', point, 0.39, 4.76, 0.37)
    box(b, 'hazard', lift(point, 1.34), 0.4, 0.27, 0.38, 0, 'detail')
  }
  b.motion({ delta: [0, 2.74, 0] }, () => {
    strip(
      b,
      'mesh',
      gates.map((p) => [p, lift(p, 2.12)]),
      'rail',
    )
    for (const u of [0.18, 1.98])
      tube(
        b,
        'red',
        gates.map((p) => lift(p, u)),
        0.066,
        6,
      )
  })
  const relay = gates.at(-1)
  b.sign(
    add(relay, [-0.22 * side, 2.01, 0]),
    side === 1 ? Math.PI : 0,
    1.26,
    side === 1 ? 'EAST BANK' : 'WEST BANK',
    'PUMP 02',
    'warning',
  )
  switchbox(b, add(relay, [-0.23 * side, 1.48, 0]), side === 1 ? Math.PI : 0, 'Open the irrigation gate')
  b.effect('winch', lift(relay, 3.14))
  b.lamp(add(relay, [-0.81 * side, 2.66, 0]), 0xf1c15c, 16, 7, { circuit: 1 })
  b.mark('Irrigation gate', bank(slot))
}

export function suburb(b) {
  const r = b.random('covenant')
  const n = r.int(8, 10) + 2 * b.sizeStep,
    d = n * 9.47 + 21.46,
    phase = r.range(0, TAU),
    spawn = r.pick([-1, 1])
  const road = (z, s) =>
    s * (33.32 + 2.86 * Math.sin(z * 0.062 + s * phase) + 1.46 * Math.sin(0.133 * z + s * 0.46))
  const drain = (z) => 2.36 * Math.sin(z * 0.063 + phase)
  const high = r.range(7.87, 12.39)
  const grade = (z) => high * Math.sin((z / d) * 1.17)
  const startZ = d - 31.17
  const target = r.int(n - 3, n - 1)
  const low = -d + 27.42
  const outer = []
  const green = (s, i) => (i - (n - 1) * 0.5) * 18.94 + s * 1.64
  for (const s of [-1, 1]) {
    for (let i = 0; i < n; i++) {
      const z = green(s, i)
      if ((s === -spawn && i === target) || r.chance(0.33)) {
        outer.push({
          s,
          p: [s * 55.89, grade(z) + s * 0.28, z],
          number: 731 + i * 2 + Number(s > 0),
          goal: s === -spawn && i === target,
          i,
        })
      }
    }
  }
  const goal = outer.find((v) => v.goal)
  const sculpt = (x, z) => {
    const a = Math.abs(x - drain(z))
    const relief = 0.49 * Math.cos(x * 0.094 + z * 0.055) + 0.29 * Math.sin(z * 0.17 + phase)
    let h = grade(z) + relief - 3.11 * (1 - smooth((a - 2.34) / 7.54))
    for (const lot of outer) {
      const [u, y, v] = lot.p
      const pad = Math.max(Math.abs(x - u) - 9.26, Math.abs(z - v) - 7.27)
      if (pad < 3.02) h = mix(y, h, smooth(pad / 3.02))
    }
    return h
  }
  Object.assign(b.data, {
    climate: {
      sky: 0x454066,
      mist: [-3.2, 0.0021, 0.34],
      weather: [167, 0.64, 1.18, 0],
      sunDisk: 0.009,
      horizon: 0xe39a88,
      fog: 0x926b83,
      density: 0.014,
      ambient: 0xbaafd2,
      bounce: 0xbba19d,
      intensity: 0.53,
      sun: 0xff995c,
      sunPower: 5.14,
      direction: [-0.71, 0.24, -0.56],
      clouds: true,
    },
    surface: 'concrete',
    spacing: 0.614,
    variant: n * 4 + ' lots · ' + outer.length + ' open homes',
    cycle: { initial: 0, period: 57, travel: 4.7, warning: 6, names: ['South gardens', 'North gardens'] },
    address: goal.number,
    homes: [],
    turnaround: low + 10.42,
    drop: -34,
  })
  // The channel and turnaround are subdivisions of the continuous
  // street surface. Keep the two upper destinations even on a short map.
  if ((b.plan?.levels ?? 5) >= 5) b.storey('Storm channel', grade(low) - 3.11)
  if ((b.plan?.levels ?? 5) >= 4) b.storey('Turnaround', grade(low))
  b.storey('Elm Drive', grade(startZ))
  const width = 156 - 4 * Math.max(0, 5 - (b.plan?.levels ?? 5))
  const at = terrain(b, width, 2 * d, 1.18, sculpt, 'grass')
  perimeter(b, at, width - 2, Math.floor(d * 2) - 1, 'green', 1.73)
  const maintenance = b.random('storm crossing')
  const gap = low + maintenance.range(37, 45)
  stormCut(b, at, drain, -spawn, gap, maintenance)
  const rows = sample(Math.ceil(d * 2), (t) => mix(-d, d, t))
  const creek = rows.map((z) => [at(drain(z) - 2.21, z, 0.087), at(drain(z) + 2.21, z, 0.087)])
  strip(b, 'water', creek, 'detail')
  for (let z = -d + 9.3; z < d; z += 18.74)
    b.effect('vapour', at(drain(z), z, 0.62), { radius: 10.16, height: 1.41, density: 0.067 })
  // Clumps follow the edge of the concrete cut, not the street grid.
  // Keep the middle of the culvert and the footpaths legible.
  const growth = b.random('reed beds')
  for (const z of rows)
    for (const s of [-1, 1]) {
      if (Math.abs(z - low) < 5.2 || Math.abs(z - gap) < 4.78 || growth.chance(0.43)) continue
      const x = drain(z) + s * (2.75 + growth.next() + 0.58 * Math.sin(z * 0.17 + s))
      const size = growth.range(0.26, 0.97)
      for (let j = 0; j < 13; j++) {
        const root = at(x + growth.range(-0.91, 0.91), z + growth.range(-0.8, 0.8), -0.071)
        const a = growth.range(0, TAU),
          blade = size * growth.range(0.58, 1.2)
        b.tint(growth.pick([0x757037, 0x85944f, 0x556031, 0xb19c59]), () => {
          const at = local(root, a)
          fabric(b, 'unbound', 4, 1, (t, f) =>
            at(0.37 * blade * t * t, blade * t, (f - 0.5) * (0.079 - 0.077 * t)),
          )
          if (j === 0) {
            const tip = at(0, blade * 1.11, 0)
            tube(b, 'reed', [root, tip], 0.011, 4)
            column(b, 'bark', tip, 0.026, 0.18, 6, 'detail', 0.015)
          }
        })
      }
    }
  for (const s of [-1, 1]) {
    boulevard(b, at, rows, road, s)
    skinRoad(
      b,
      rows.map((z) => sample(12, (t) => at(road(z, s) + (t - 0.5) * 11.7, z, 0.049))),
    )
    // Chain-link banks interrupt the direct view across the drainage cut.
    // Openings lead to a pedestrian span and a low culvert at the bend.
    const cut = s === spawn ? startZ - 28 : low + 19
    for (const z of rows.filter((z, i) => i < rows.length - 1)) {
      if (s === -spawn && Math.abs(z + 0.5 - gap) < 2.72) continue
      if (Math.abs(z - low) < 4.81 || Math.abs(z - low - 26.61) < 3.21 || Math.abs(z - cut) < 2.11) continue
      const p = at(drain(z) + s * 9.48, z),
        q = at(drain(z + 0.999) + s * 9.48, z + 1.25)
      b.quad('mesh', lift(p, -0.36), lift(q, -0.36), lift(q, 1.72), lift(p, 1.72), 'rail')
      tube(b, 'iron', [lift(p, 1.73), lift(q, 1.73)], 0.041, 5)
      if (Math.floor(z) % 4 === 0) column(b, 'iron', lift(p, -0.23), 0.067, 2.02, 6)
    }
    const poles = []
    for (let i = 0; i < n; i++) {
      const z = green(s, i),
        x = road(z, s)
      const addressable = outer.find((v) => v.i === i && v.s === s)
      if (addressable) address(b, addressable, r)
      else house(b, at(s * 47.45, z), s > 0 ? Math.PI : 0, r, i)
      if (i === 0 || i === 1) {
        model(
          b,
          'props/corner-store',
          at(x - 10.21 * s, z),
          s > 0 ? -Math.PI / 2 : Math.PI / 2,
          7.1,
          3.61,
          5.37,
        )
        b.lamp(at(x - 7.11 * s, z, 2.78), 0x8fdbd9, 19.6, 9)
      } else house(b, at(s * 21.13, z), s > 0 ? 0 : Math.PI, r, i + 1)
      const pole = at(x + 6.21 * s, z - 4.93, -0.14)
      column(b, 'veneer', pole, 0.136, 7.97, 9, 'solid', 0.079)
      box(b, 'wood', lift(pole, 7.31), 2.76, 0.11, 0.13, 0, 'detail')
      for (const dx of [-1.14, 0.15, 0.89]) {
        const head = add(pole, [dx, 7.42, 0])
        pin(b, 'trim', lift(head, -0.21), lift(head, 0.13), 0.042)
        for (const dy of [-0.044, 0.02, 0.087])
          collar(b, 'porcelain', lift(head, dy), [0, 1, 0], 0.09, 0.049)
      }
      const can = add(pole, [s * 0.312, 5.868, 0])
      pin(b, 'trim', lift(can, -0.42), lift(can, 0.43), 0.245, true)
      for (const dy of [-0.42, 0.13, 0.42]) collar(b, 'steel', lift(can, dy), [0, 1, 0], 0.263, 0.051)
      for (const dx of [-1.14, 0.89])
        tube(b, 'black', [add(pole, [dx, 7.38, 0]), add(pole, [dx, 6.77, -0.36]),
          add(can, [dx * 0.103, 0.44, 0])], 0.024, 7)
      tube(b, 'trim', [lift(pole, 6.01), add(pole, [-s * 1.69, 6.42, 0])], 0.054)
      b.lamp(
        add(pole, [-s * 1.69, 6.04, 0]),
        0xffbc7d,
        37,
        15,
        { circuit: 1, span: 0.46, down: 0.73, size: 0.16 },
        () => box(b, 'sodium', add(pole, [-s * 1.69, 6.31, 0]), 0.51, 0.14, 0.28, 0, 'detail'),
      )
      poles.push(lift(pole, 7.38))
      const edge = z - 9.47
      fence(b, at, [s * 42.4, edge], [s * 68.66, edge])
      const rear = 67.19 * s,
        centre = z + 3.2
      fence(b, at, [rear, edge], [rear, centre - 1.03])
      fence(b, at, [rear, centre + 1.03], [rear, z + 9.47])
      const hinge = at(rear, centre - 1.03)
      b.motion({ pivot: hinge, spin: (s * Math.PI) / 2, reverse: i % 2 === 0 }, () =>
        fence(b, at, [rear, centre - 1.03], [rear, centre + 1.03], true),
      )
      if (i % 2 === 0)
        switchbox(b, at(rear - s * 0.14, centre - 1.18, 0.94), s === 1 ? Math.PI : 0, 'Switch the sprinklers')
      if (r.chance(0.58))
        model(b, 'props/sedan', at(x + 4.01 * s, z, -0.061), r.range(-0.24, 0.21), 2.07, 1.41, 4.76)
      if (i % 3 === 0) model(b, 'props/trampoline', at(s * 71.73, z), 0, 3.72, 0.89, 3.72)
      else if (i % 3 === 1) model(b, 'props/above-ground-pool', at(s * 71.28, z), 0, 4.34, 1.12, 4.34)
      else model(b, 'props/garden-shed', at(s * 71.64, z), Math.PI * 0.5, 6.38, 3.31, 3.34)
      if (i % 2 && i !== target) model(b, 'props/swing-set', at(s * 43.88, z + 6.27), 0.28, 3.21, 2.31, 1.73)
      b.prop('suburb/mailbox', at(s * 42.9, z - 2.61), s * Math.PI * 0.5, 1.07)
      b.prop('suburb/kids_bike', at(s * 43.41, z - 1.21), s * Math.PI * 0.5, 0.82)
    }
    for (let i = 1; i < poles.length; i++)
      for (const dx of [-1.14, 0.15, 0.89]) {
        const sag = sample(22, (t) => add(lerp(poles[i - 1], poles[i], t), [dx, -4.19 * t * (1 - t), 0]))
        tube(b, 'black', sag, 0.029, 5)
      }
    const cap = road(low, s)
    for (let i = 0; i < 43; i++) {
      const a = (TAU * i) / 43,
        u = (TAU * (i + 1)) / 43
      const point = (t, d) => at(cap + d * Math.cos(t), low - 5 + d * Math.sin(t), 0.078)
      strip(
        b,
        'asphalt',
        sample(9, (t) => [point(a, t * 11.41), point(u, t * 11.41)]),
        'detail',
      )
    }
    b.prop('props/road-sign', at(s * 25.11, low - 4.67), (s * Math.PI) / 2)
    model(b, 'street/bench', at(s * 23.81, low + 4.81), (s * Math.PI) / 2, 1.97, 0.82, 0.65)
  }
  for (const z of [low, low + 26.61]) {
    const path = sample(28, (t) => {
      const x = drain(z) + mix(-12.87, 12.87, t)
      const p = at(x, z)
      p[1] =
        mix(at(drain(z) - 12.87, z)[1], at(drain(z) + 12.87, z)[1], t) + 1.49 * Math.sin(t * Math.PI) ** 2
      return p
    })
    const edge = z === low ? 2.87 : 1.61
    strip(
      b,
      z === low ? 'asphalt' : 'wood',
      path.map((p) => [add(p, [0, 0, -edge]), add(p, [0, 0, edge])]),
      'floor',
    )
    for (const s of [-1, 1]) {
      const rail = path.map((p) => add(p, [0, 0, edge * s]))
      railing(b, 'trim', rail)
      strip(
        b,
        'concrete',
        rail.map((v) => [lift(v, -0.52), v]),
      )
    }
    b.mark(z === low ? 'Bus turnaround' : 'Footbridge', path[14])
    b.lamp(lift(path[14], 3.17), 0xffc672, 29, 12)
  }
  verges(b, at, (z) => road(z, spawn), d, outer)
  banks(b, at, road, drain, d, [low, low + 26.61, gap])
  skyline(b, width, d, grade)
  tower(b, at(-spawn * 47.74, d - 14.78))
  b.start(
    at(road(startZ, spawn) - 1.3 * spawn, startZ),
    at(road(startZ - 18, spawn) + 1.7 * spawn, startZ - 18),
  )
}

function skinRoad(b, rows) {
  for (let i = 0; i < 12; i++) {
    strip(
      b,
      i === 0 || i === 11 ? 'concrete' : 'asphalt',
      rows.map((r) => [r[i], r[i + 1]]),
      'detail',
    )
  }
}
