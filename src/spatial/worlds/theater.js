import {
  add,
  box,
  column,
  deck,
  lift,
  lerp,
  local,
  mix,
  polar,
  railing,
  sample,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { stairs } from '../stairs.js'
import { model, switchbox, threshold } from '../kit.js'
import { beam, collar, globe, pin, plate } from '../stock.js'
import { loom } from './latticeSteel.js'

const o = [0, 0, 0],
  stage = 1.44
const house = (a, r, y) => polar(o, a - Math.PI / 2, r, y)
const turn = Math.PI * 0.5

// Three tiers of empty boxes. The front half of each loge projects into
// the house. The curtains, chair backs and lamp all face the auditorium.
function loge(b, p, a, side) {
  const yaw = a + (side > 0 ? Math.PI : 0)
  const at = local(p, yaw)
  const curve = sample(24, (t) => {
    const x = 2.14 * Math.sin(t * Math.PI)
    const z = 2.14 * Math.cos(t * Math.PI)
    return at(x, 0.84, z)
  })
  for (const dy of [0.048, 2.56]) {
    const row = curve.map((q) => lift(q, dy))
    tube(b, 'brass', row, 0.091, 8)
    if (dy < 1) continue
    const crown = at(0, 2.56 + 0.81, 0)
    for (let j = 1; j < row.length; j++) b.tri('veneer', crown, row[j - 1], row[j], 'detail')
  }
  strip(
    b,
    'curtain',
    curve.map((v, j) => {
      const pleat = 0.047 * Math.cos(j * Math.PI)
      const end = lerp(v, at(0, 0.84, 0), pleat)
      return [lift(v, 2.57), lift(end, 1.97 + 0.37 * Math.abs(Math.cos((j * Math.PI) / 8)))]
    }),
    'detail',
  )
  for (let j = 1; j < 24; j++) {
    const q = curve[j]
    if (j % 8 === 0) {
      pin(b, 'brass', q, lift(q, 2.61), 0.061)
      for (const y of [0.61, 1.98]) collar(b, 'brass', lift(q, y), [0, 1, 0], 0.131, 0.118)
    } else {
      const t = (j * Math.PI) / 24
      globe(b, 'brass', at(2.237 * Math.sin(t), 0.421, 2.237 * Math.cos(t)), 0.086, 0.28, 0.082)
    }
  }
  for (const s of [-1, 1]) {
    const seat = at(0.73, 0.832, 0.544 * s)
    b.prop('props/auditorium-seat-up', seat, yaw - turn, [0.82, 1.154, 0.66])
    const base = at(0.24, 0.91, s * 2.034)
    pin(b, 'brass', base, lift(base, 2.47), 0.088)
    for (let j = 0; j < 6; j++)
      pin(
        b,
        'curtain',
        at(0.114 + j * 0.047, 0.89, s * (2.02 - j * 0.062)),
        at(0.177 + j * 0.091, 3.29, s * (2.02 - j * 0.083)),
        0.084,
      )
  }
}

function proscenium(b) {
  for (const s of [-1, 1]) {
    const x = 8.71 * s
    for (let j = -2; j <= 2; j++) {
      const foot = [x + 0.134 * j, stage, -6.54]
      pin(b, j % 2 ? 'brass' : 'veneer', foot, lift(foot, 10.49), 0.093)
    }
    for (const dy of [0.31, 0.62, 8.79, 9.31, 9.52, 10.42])
      collar(b, 'brass', [x, stage + dy, -6.31], [0, 1, 0], 0.427, 0.179)
  }
  const joint = (t, y) => [mix(-8.71, 8.71, t), stage + y, -6.49]
  const swag = sample(144, (t) => {
    const h = 8.41 + 1.12 * Math.cos(t * Math.PI * 5) ** 2
    const fold = 0.139 + 0.111 * Math.cos(t * TAU * 56)
    return [add(joint(t, h), [0, 0, -fold]), joint(t, 10.39)]
  })
  strip(b, 'curtain', swag, 'detail')
  tube(
    b,
    'brass',
    swag.map((pair) => pair[0]),
    0.054,
    8,
  )
  for (let j = 0; j < 6; j++) {
    const p = swag[Math.round((j / 5) * 144)][0]
    pin(b, 'brass', lift(p, -0.55), p, 0.041)
    globe(b, 'brass', lift(p, -0.61), 0.28, 0.49, 0.27)
  }
  for (const y of [10.39, 10.98]) beam(b, 'brass', joint(0, y), joint(1, y), 0.48, 0.135)
  beam(b, 'veneer', joint(0, 10.67), joint(1, 10.67), 0.36, 0.59)
  for (let j = 0; j < 45; j++)
    globe(b, 'brass', add(joint((j + 0.5) / 45, 10.69), [0, 0, -0.193]), 0.22, 0.298, 0.15)
}

// A row of Fresnel housings. A second cord loops down to every yoke.
function lightingBar(b, x, y, z, width, n) {
  const edge = (t, dy = 0) => [x + width * (t - 0.5), y + dy, z]
  for (const dy of [0, 0.38]) pin(b, 'steel', edge(0, dy), edge(1, dy), 0.069)
  for (let i = 0; i <= n; i++) {
    const socket = edge(i / n)
    if (i % 4 === 0 || i === n) pin(b, 'steel', socket, [socket[0], 18, z], 0.042)
    if (i === n) break
    beam(b, 'steel', socket, edge((i + 1) / n, 0.38), 0.074, 0.071, false)
    const q = edge((i + 0.5) / n)
    const at = local(q, 0)
    const c = at(0, -0.441, 0)
    for (const s of [-1, 1]) pin(b, 'trim', at(s * 0.209, 0, 0), at(s * 0.209, -0.504, 0), 0.031)
    pin(b, 'trim', at(-0.247, -0.443, 0), at(0.247, -0.443, 0), 0.067)
    const lens = at(0, -0.719, 0.185)
    pin(b, 'black', at(0, -0.213, -0.16), lens, 0.204, true)
    pin(b, i % 4 ? 'glass' : 'bulb', lens, at(0, -0.74, 0.199), 0.163)
    loom(b, at(-0.31, 0.011, -0.031), c, 0.27, 0.023, false)
  }
}

function curtain(b, p, w, h, heading) {
  const at = local(p, heading)
  const folds = sample(Math.ceil(w * 11), (t) => {
    const d = 0.15 * Math.sin(t * w * 13) + 0.048 * Math.cos(t * w * 18.6)
    return [at(w * t, 0.038 + 0.05 * Math.cos(t * 17), d), at(w * t, h, d * 0.78)]
  })
  strip(b, 'curtain', folds)
  tube(
    b,
    'brass',
    folds.map(([q]) => lift(q, 0.24)),
    0.027,
    5,
  )
}

// The audience sees one sitting room on the revolve. Backstage, six more
// copies of its wall are waiting on fly lines, all with the same painting.
function backcloth(b) {
  for (const y of [0.15, 6.73, 11.39, 15.78]) plate(b, 'iron', [0, stage + y, 14.61], 25.11, 0.21, 0.49)
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 4.08
    const height = stage + [1.14, 0.39, 0.62, 0.39, 1.14, 0.39][i]
    const at = (u, y, z = 0) => [x + u, height + y, 14.29 - z]
    const peak = 4.69
    plate(b, 'veneer', at(0, peak / 2), 3.94, peak, 0.14)
    plate(b, 'plaster', at(0, 2.79, 0.093), 3.66, 3.31, 0.071)
    for (const h of [0.12, 1.07, 3.59, 4.48]) plate(b, 'wood', at(0, h, 0.127), 4.01, 0.103, 0.133)
    for (const s of [-1, 1]) {
      const top = at(s * 1.53, peak)
      pin(b, 'iron', top, [top[0], 18, top[2]], 0.033)
      pin(b, 'brass', lift(top, -0.15), lift(top, 0.14), 0.074)
      plate(b, 'wood', at(s * 1.85, peak / 2, 0.139), 0.11, peak, 0.16)
      for (let k = 0; k < 3; k++) plate(b, 'wood', at(s * (k + 0.5) * 0.599, 0.55, 0.086), 0.082, 0.85, 0.099)
    }
    plate(b, 'brass', at(0, 2.41, 0.171), 2.17, 1.48, 0.109)
    b.quad(
      'landscape',
      at(-1, 1.74, 0.23),
      at(1, 1.74, 0.23),
      at(1, 3.08, 0.23),
      at(-1, 3.08, 0.23),
      'detail',
      [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ],
    )
    const socket = at(0, 3.63, 0.49)
    pin(b, 'brass', at(0, 3.63), socket, 0.046)
    plate(b, 'brass', socket, 1.32, 0.15, 0.22)
    b.lamp(
      lift(socket, -0.23),
      i === 2 ? 0xa7bbf7 : 0xffc88a,
      8.2,
      6.14,
      { down: 0.77, span: 1.07, cue: 'aisle', size: 0.097 },
      () => box(b, 'bulb', lift(socket, -0.103), 1.19, 0.04, 0.11, 0, 'detail'),
    )
  }
  for (const s of [-1, 1]) {
    const anchor = [s * 5.54, 7.77, 7.77]
    pin(b, 'iron', anchor, [anchor[0], 13.16, anchor[2]], 0.025)
    collar(b, 'black', anchor, [0, 1, 0], 0.27, 0.18)
    b.lamp(lift(anchor, -0.29), s > 0 ? 0xffb875 : 0xa4b8e0, 64, 12.3, { down: 0.79, size: 0.26 }, () =>
      column(b, 'bulb', lift(anchor, -0.21), 0.16, 0.13, 12, 'detail'),
    )
  }
}

function stagecraft(b) {
  proscenium(b)
  for (const z of [-3.48, 2.97, 7.77]) lightingBar(b, 0, 13.16, z, 18.63, 17)
  const rim = sample(72, (t) => [polar(o, t * TAU, 5.04, stage), polar(o, t * TAU, 8.74, stage)])
  strip(b, 'wood', rim, 'floor')
  strip(
    b,
    'black',
    rim.map(([, p]) => [p, lift(p, -3.56)]),
    'detail',
  )
  b.motion({ spin: turn, carry: true }, () => {
    column(b, 'wood', [0, stage - 0.25, 0], 5.13, 0.26, 60, 'floor')
    for (const s of [-1, 1]) {
      box(b, 'veneer', [s * 2.61, stage + 0.01, 2.15], 3.62, 3.89, 0.18)
      box(b, 'plaster', [s * 2.61, stage + 0.01, 2.02], 3.42, 3.77, 0.09, 0, 'detail')
      const x = s * 2.61
      for (const h of [0.129, 0.921, 3.639])
        plate(b, 'veneer', [x, stage + h, 1.947], 3.42, 0.082, 0.081)
      for (let j = -2; j <= 2; j++)
        plate(b, 'veneer', [x + j * 0.79, stage + 0.515, 1.955], 0.076, 0.78, 0.065)
      plate(b, 'brass', [x, stage + 2.212, 1.943], 1.784, 1.301, 0.089)
      const pic = (u, h) => [x + u, stage + h, 1.892]
      b.quad('landscape', pic(-0.821, 1.635), pic(0.821, 1.635), pic(0.821, 2.789), pic(-0.821, 2.789), 'detail',
        [[0, 0], [1, 0], [1, 1], [0, 1]])
      for (let i = 0; i < 4; i++)
        box(b, 'wood', [s * (1.16 + 0.96 * i), stage + 0.01, 2.29], 0.063, 3.83, 0.078, 0, 'detail')
    }
    b.data.probes.push({ type: 'revolve', group: b.group, p: [-1.41, stage + 0.01, -1.73] })
  })
  for (const s of [-1, 1]) {
    b.motion({ delta: [-s * 5.84, 0, 0] }, () => {
      const x = s < 0 ? -12 : 5.94
      curtain(b, [x, stage, -6.04], 6.06, 12.76, 0)
    })
    const x = s * 8.71
    deck(b, 'wood', [s * 9.13, stage, 8.64], [s * 9.13, stage, -7.79], 7.21, 0)
    box(b, 'black', [s * 12.67, stage, 0], 0.27, 19, 21)
    for (let j = 0; j < 4; j++) {
      const z = -4.32 + j * 3.27
      curtain(b, [s * 9.05, stage, z], 2.82, 15.1, s > 0 ? 0 : Math.PI)
      for (let k = 0; k < 7; k++) {
        const p = [x + s * (1.2 + k * 0.27), stage, z - 0.63]
        tube(b, 'root', [p, lift(p, 12.41), [0, 14.33, z]], 0.023, 5)
      }
    }
    switchbox(b, [s * 8.01, stage + 1.29, -3.94], Math.PI / 2, 'Move the scenery')
    b.sign([s * 8.02, stage + 1.72, -4.04], Math.PI / 2, 0.77, 'FLY RAIL', '', 'warning')
    model(b, 'theater/road_case', [x, stage, -1.76], 0.33, 1.16, 0.97, 0.7)
    b.prop('props/counterweight-arbor', [s * 10.73, stage + 0.19, -3.69])
    model(b, 'props/follow-spot', [s * 9.41, stage, 2.13], Math.PI + s * 0.21, 0.86, 1.84, 1.17)
    column(b, 'brass', [x, stage, -6.31], 0.26, 12.17, 12)
    b.lamp([x, stage + 3.41, -3.72], 0xffad6c, 26, 9)
  }
  box(b, 'wood', [0, stage - 0.18, 10.59], 25.3, 0.18, 8.81, 0, 'floor')
  box(b, 'black', [0, stage, 14.92], 25, 17, 0.22)
  backcloth(b)
  for (const side of [-1, 1]) {
    const p = [side * 10.74, stage + 0.18, 10.82]
    box(b, 'iron', p, 0.23, 0.45, 0.14, 0, 'detail')
    box(b, 'signal', lift(p, 0.27), 0.26, 0.104, 0.2, 0, 'detail')
    b.lamp(lift(p, 0.42), 0xff8a42, 5.31, 5)
  }
  for (let i = -3; i <= 3; i++)
    tube(
      b,
      'trim',
      [
        [-12, 13.8, i * 1.81],
        [12, 13.8, i * 1.81],
      ],
      0.084,
      7,
    )
  model(b, 'theater/ghost_light', [-4.72, stage, -3.23], 0, 0.62, 1.83, 0.58)
  column(b, 'bulb', [-4.72, stage + 1.79, -3.23], 0.097, 0.21, 8, 'detail')
  b.lamp([-4.68, stage + 1.93, -3.07], 0xffbf75, 18, 7)
  model(b, 'theater/prompt_desk', [5.15, stage, -3.21], 0.26, 1.21, 1.37, 0.94)
  b.prop('props/stage-batten', [0, 10.08, -6.02], 0, 1.67)
  b.mark('Wings', [8, stage, 0])
}

function auditorium(b, r, n, arc) {
  const step = r.range(1.18, 1.45)
  const incline = r.range(0.24, 0.36)
  const run = 14 + n * step
  const row = (t) => 14 + t * step
  const floorY = (d) => Math.max(0, Math.min(n, (d - 14) / step)) * incline
  const fan = (d, y = floorY(d)) => sample(48, (t) => house((t * 2 - 1) * arc, d, y))
  const rings = [fan(11.9), ...Array.from({ length: n + 1 }, (_, i) => fan(row(i))), fan(run + 3.39)]
  for (let i = 1; i < rings.length; i++)
    strip(
      b,
      'brocade',
      rings[i].map((p, k) => [rings[i - 1][k], p]),
      'floor',
    )
  for (let i = 0; i < n; i++) {
    const d = row(i + 0.51),
      y = floorY(d)
    const count = Math.floor((arc * d - 3.48) / 3.49)
    for (const s of [-1, 1]) {
      for (let k = 0; k < count; k++) {
        const a = (s * (3.21 + k * 3.48)) / d
        model(b, 'theater/seat_row', house(a, d, y - 0.05), a, 3.48, 1.19, 0.81)
        for (let j = -2; j <= 2; j++) {
          const seat = local(house(a, d, y), a)
          plate(b, 'brass', seat(0.683 * j, 0.932, -0.279), 0.106, 0.053, 0.012, a, false)
        }
      }
      if (i % 3 === 0) {
        const p = house((s * 1.4) / d, d, y)
        b.lamp(lift(p, 0.177), 0xff953c, 0.48, 2.16, { span: 0.15, size: 0.041, cue: 'aisle' }, () =>
          box(b, 'signal', lift(p, 0.06), 0.18, 0.049, 0.061, 0, 'detail'),
        )
      }
    }
  }
  for (const s of [-1, 1]) {
    const side = sample(30, (t) => house(s * arc, mix(15, run + 3.5, t), -3))
    strip(
      b,
      'curtain',
      side.map((q) => [q, lift(q, 23)]),
    )
    for (const y of [5.04, 9.47, 13.82]) {
      for (let d = 15; d < run; d += 6.2) {
        const p = house(s * arc, d, Math.max(y, floorY(d + 2.32) + 2.53))
        column(b, 'veneer', p, 2.23, 0.83, 16, 'detail')
        loge(b, p, s * arc, s)
        for (const h of [0.12, 0.78, 1.46])
          tube(
            b,
            'brass',
            sample(16, (t) => polar(p, t * TAU, 2.25, h)),
            0.044,
            6,
          )
        for (let i = 0; i < 18; i++)
          tube(
            b,
            'brass',
            [polar(p, (i * TAU) / 18, 2.22, 0.76), polar(p, (i * TAU) / 18, 2.22, 1.47)],
            0.017,
            4,
          )
        const lamp = add(p, [-s * 1.73, 1.81, 1.21])
        b.lamp(lift(lamp, 0.15), 0xffa561, 10, 6, { circuit: 1, cue: 'aisle', size: 0.088 }, () =>
          column(b, 'bulb', lamp, 0.092, 0.28, 8, 'detail'),
        )
      }
    }
  }
  const end = run + 3.39
  lightingBar(b, 0, 15.61, -15, 17.9, 14)
  lightingBar(b, 0, 16.04, -run + 1.13, 19.12, 15)
  // Leave the rear open to the ticket lobby. Its doors are offset from the central aisle.
  box(b, 'black', [0, 18, -16], 88, 0.29, 76)
  for (const a of [0, arc * 0.76, -arc * 0.76]) {
    const p = house(a, 8.61, stage),
      q = house(a, 12.06, 0)
    deck(b, 'wood', p, q, a === 0 ? 2.18 : 1.87, 0)
    tube(b, 'brass', [lift(p, 0.039), lift(q, 0.039)], 0.023, 6)
  }
  for (const sign of [-1, 1]) {
    const wing = [sign * 7.68, stage, -7.62],
      pit = house(sign * 0.38, 13.48, 0)
    deck(b, 'wood', wing, pit, 1.74, 0)
    b.lamp(lift(pit, 1.18), 0xff944c, 3, 4)
  }
  b.lamp([0, 9.37, -15], 0xffd4a1, 142, 24, { circuit: 1, down: 0.88, size: 0.36 })
  b.lamp([0, 13, -run], 0xe7b99a, 113, 22, {
    down: 0.91,
    direction: [0, -0.86, 0.51],
    cutoff: 0.53,
    size: 0.42,
  })
  // One pan/tilt lantern, with the same cone in the air and on the scenery.
  const follow = [2.6, 12.73, -4.84]
  column(b, 'black', lift(follow, 0.11), 0.42, 0.77, 12, 'detail')
  b.lamp(follow, 0xffedd2, 1380, 21, { follow: true, priority: 6.6, size: 0.164 }, () =>
    column(b, 'fluoro', lift(follow, 0.082), 0.342, 0.041, 12, 'detail'),
  )
  b.effect('shaft', follow, { height: 12.73, radius: 0.31, follow: true })
  b.effect('vapour', [0, stage + 2.11, -6.04], { radius: 8.97, height: 2.56, density: 0.057 })
  company(b, b.random('call sheet'), end, n * incline, arc)
}

// Follow a performance backwards. Audience doors open into the foyer. The
// dress circle looks back down on the turntable. From the lighting bridges
// the wings lead into wardrobe, then under the stage to the scene dock.
// The fly ropes carry two scenery wagons past the bridges. When a flat
// drops across one catwalk the other remains available via the crossover.
function flyTower(b, width, pro, cross) {
  const z0 = 9.07
  const rigs = b.random('hanging stage')
  const back = cross - 6.19
  const span = 43.29 - back
  const bottom = Math.min(b.data.drop - 4, -15 - 4.76 * Math.max(0, (b.plan?.levels ?? 5) - 5))
  plate(b, 'black', [0, bottom, back + span / 2], width * 2 + 16, 0.54, span)
  plate(b, 'black', [0, 18.67, 32.51], width * 2 + 16, 0.33, 21.2)
  for (const s of [-1, 1]) {
    const x = s * width
    const outside = s * (width + 6.92)
    const layer = (z, y = 0) => [outside, y, z]
    plate(b, 'concrete', [outside + s * 0.63, (20 + bottom) / 2, back + span / 2],
      0.42, 20 - bottom, span)
    for (let z = cross - 5.86; z <= 42; z += 6.17) {
      box(b, 'veneer', layer(z, bottom), 0.76, 20 - bottom, 0.32, 0, 'detail')
      const x0 = outside - s * 0.91
      for (const y of [-4.01, 2.37, 13.94]) {
        plate(b, 'iron', [x0, y, z + 3.08], 1.91, 0.26, 6.19)
        beam(b, 'trim', layer(z, y - 2.14), [x0 - s * 0.74, y, z], 0.163, 0.16)
        for (let k = 0; k < 4; k++) {
          const p = [x0 - s * 0.841, y, z + k * 1.543]
          pin(b, 'steel', p, lift(p, 1.19), 0.061)
          for (const dy of [0.51, 1.17])
            pin(b, 'steel', lift(p, dy), add(p, [0, dy, 1.543]), 0.039)
        }
      }
      for (let i = 0; i < 8; i++) {
        const u = [outside - s * 0.46, bottom, z + i * 0.157]
        pin(b, 'root', u, [u[0], 18.63, u[2]], 0.054)
      }
      const socket = [x0 - s * 0.55, 2.17, z + 2.94]
      b.lamp(lift(socket, -0.19), z < 17 ? 0xc29063 : 0x7295cc, 29, 12,
        { down: 0.55, span: 1.51, heading: turn, size: 0.12 },
        () => box(b, 'bulb', socket, 0.23, 0.081, 1.51, 0, 'detail'))
      for (let j = 0; j < 3; j++) {
        const y = j * 5.32
        tube(b, 'iron', [layer(z, y), layer(z + 5.96, y + 5.3)], 0.091, 6)
        tube(b, 'iron', [layer(z, y + 5.3), layer(z + 5.96, y)], 0.091, 6)
        box(b, 'trim', layer(z + 3.08, y), 0.31, 0.31, 6.17, 0, 'detail')
      }
      if (z < 20) {
        const q = layer(z, pro + 0.73)
        b.prop('props/counterweight-arbor', q, -s * turn, 1.51)
        b.lamp([outside - s * 1.47, pro + 1.92, z], s < 0 ? 0x477fc1 : 0xfd974d, 42, 11)
      }
    }
    const z = z0 + rigs.range(-1.67, 2.07)
    for (const t of [-1, 1]) {
      const p = [x + 1.44 * t, pro, z]
      tube(b, 'iron', [p, lift(p, 17 - pro)], 0.059, 5)
      for (let j = 0; j < 3; j++)
        tube(b, 'root', [add(p, [0.07 * j, 0, 0]), [p[0] + 0.07 * j, 17, z + 1.16]], 0.018, 5)
    }
    b.motion({ delta: [0, 3.54, 0], reverse: s === 1 }, () => {
      box(b, 'black', [x, pro - 0.13, z], 3.45, 3.41, 0.114)
      b.tint(s === 1 ? 0xa1c8ec : 0xe1af83, () =>
        box(b, 'paper', [x, pro + 0.08, z - 0.088], 3.31, 3.1, 0.081, 0, 'detail'),
      )
      for (let j = 0; j < 5; j++) {
        const v = [x - 1.56 + j * 0.78, pro + 0.03, z + 0.092]
        box(b, 'wood', v, 0.097, 3.11, 0.12, 0, 'detail')
        if (j === 4) continue
        tube(b, 'wood', [v, add(v, [0.74, 3.09, 0])], 0.041, 4)
      }
      b.sign(
        [x, pro + 1.57, z - 0.15],
        -turn,
        1.92,
        s === 1 ? 'ACT   I' : 'ACT   II',
        'STAND CLEAR',
        'theatre',
      )
    })
    switchbox(b, [x - s * 1.41, pro + 1.11, z - 0.18], -turn, 'Lift the scenery')
    b.lamp([x, pro + 2.83, z - 2.26], s === 1 ? 0xc2deed : 0xe5994e, 23, 8)
    b.effect('winch', [x, pro + 3.68, z])
  }
  for (let z = cross; z < 28; z += 6.61) {
    for (const y of [16.76, 17.67])
      tube(
        b,
        'iron',
        [
          [-width - 7, y, z],
          [width + 7, y, z],
        ],
        0.088,
        6,
      )
    for (let x = -width - 6; x < width + 5; x += 1.69)
      tube(
        b,
        'trim',
        [
          [x, 16.76, z],
          [x + 0.84, 17.67, z],
          [x + 1.7, 16.76, z],
        ],
        0.049,
        5,
      )
  }
  // A false night sky seen between the fly lines downstage of wardrobe.
  box(b, 'black', [0, stage, 43.11], 2 * width + 14, 19, 0.25, 0, 'detail')
  for (let i = 0; i < 121; i++) {
    const v = [rigs.range(-width - 5, width + 5), rigs.range(6, 18), 42.92]
    box(b, i % 7 ? 'cold' : 'bulb', v, 0.059, 0.063, 0.021, 0, 'detail')
  }
  b.effect('shaft', [4.2, 16.91, 21.24], { height: 14, radius: 1.14 })
}

function storeSet(b, x, y, z, motif, sign) {
  // A sequence of flats left in storage. The hollow windows are visible
  // between the curtains. They face alternate ways on the trip back out.
  const at = local([x, y, z], 0)
  const shade = motif % 2 ? 'rose' : 'wallpaper'
  const frame = motif % 2 ? 'veneer' : 'green'
  if (motif === 2) {
    model(b, 'furniture/sofa', at(0, 0, 0), sign * 0.19, 2.96, 1.03, 1.04)
    model(b, 'furniture/armchair', at(sign * 2.56, 0, 0.67), sign * 0.67, 1.24, 1.14, 1.1)
    b.prop('theater/ghost_light', at(-1.88, 0, -0.53))
  } else {
    for (const s of [-1, 1]) {
      box(b, shade, at(s * 1.66, 0.14, 0), 1.33, 2.98, 0.18)
      box(b, frame, at(s * 1.04, 0, 0), 0.18, 3.13, 0.27)
      tube(b, 'wood', [at(2.01 * s, 0.19, 0.74), at(2.01 * s, 2.54, 0.14)], 0.068, 5, 'solid')
      box(b, 'iron', at(1.71 * s, 0.04, 0.31), 0.33, 0.13, 1.02)
      for (const i of [-1, 1]) column(b, 'black', at(s * 1.61, 0, 0.31 + i * 0.42), 0.069, 0.12, 8, 'detail')
    }
    box(b, shade, at(0, 2.49, 0), 2.07, 0.62, 0.21)
    box(b, frame, at(0, 2.41, 0), 2.19, 0.113, 0.27)
    if (motif === 1) {
      box(b, shade, at(0, 0, 0), 2.06, 0.91, 0.19)
      box(b, 'pane', at(0, 0.91, 0), 2.03, 1.55, 0.08, 0, 'glass')
      box(b, 'paint', at(0, 1, 0), 0.076, 1.47, 0.13)
    }
    b.sign(at(0, 2.91, -0.136), -turn, 1.34, 'SCENE  ' + (motif + 1), 'PROPS', 'theatre')
  }
  b.lamp(at(0, 2.96, -1.26), motif ? 0xe29d49 : 0x9380d9, 18, 7)
}

function company(b, r, end, foyer, arc) {
  const pro = foyer + 5.42,
    cellar = -4.89
  const truss = Math.max(r.range(23.2, 25.63), Math.sin(arc) * (end + 0.52) + 4.31),
    hall = end + 15.86
  b.storey('Scene dock', cellar)
  const levels = b.plan?.levels ?? 5
  if (levels > 4) b.storey('Orchestra', 0)
  b.storey('Stage', stage)
  if (levels > 3) b.storey('Foyer', foyer)
  b.storey('Fly loft', pro)
  const slab = (p, x, d, mat = 'brocade') => box(b, mat, lift(p, -0.195), x, 0.195, d, 0, 'floor')
  const pipe = (p, q) => railing(b, 'brass', [p, q], 1.04, 0.034, 1.61)
  const doorX = r.range(5.71, 7.61)
  const z = -end
  slab([0, foyer, z - 9], 2 * truss + 7, 23.13)
  // Two pairs of real orchestra doors where the straight wall meets the fan.
  for (const s of [-1, 1]) {
    const fill = (lo, hi) => box(b, 'veneer', [s * (lo + hi) * 0.5, foyer, z - 0.37], hi - lo, 5.22, 0.22)
    fill(0, doorX - 1.52)
    fill(doorX + 1.52, truss + 3.42)
    for (const u of [-1, 1]) box(b, 'brass', [doorX * s + u * 1.51, foyer, z - 0.37], 0.128, 3.27, 0.37)
    box(b, 'wood', [s * doorX, foyer + 2.98, z - 0.37], 3.04, 2.25, 0.24)
    b.sign([s * doorX, foyer + 3.32, z - 0.221], turn, 1.56, 'FOYER', 'RE-ENTRY PERMITTED', 'theatre')
    // The audience must still be able to find the brass door surround
    // after the house lights go out. Keep the wash below the top row.
    const lintel = [s * doorX, foyer + 2.86, z - 0.25]
    box(b, 'brass', lintel, 1.47, 0.083, 0.27, 0, 'detail')
    b.lamp(
      [lintel[0], lintel[1] - 0.16, z + 0.21],
      0xffb163,
      9.79,
      5.36,
      { down: 0.69, span: 1.31, size: 0.1, cue: 'aisle' },
      () => box(b, 'bulb', lift(lintel, -0.035), 1.27, 0.034, 0.16, 0, 'detail'),
    )
    for (const side of [-1, 1]) {
      const mount = [s * (doorX + 2.81 * side), foyer + 2.23, z - 0.233]
      box(b, 'brass', mount, 0.29, 0.47, 0.073, 0, 'detail')
      const glow = add(mount, [0, 0.072, 0.088])
      b.lamp(
        add(glow, [0, 0.068, 0.233]),
        0xffb073,
        4.57,
        4.21,
        { size: 0.112, down: 0.39, cue: 'aisle' },
        () => column(b, 'bulb', glow, 0.082, 0.31, 12, 'detail'),
      )
      for (const height of [0.046, 0.36])
        column(b, 'brass', add(mount, [0, height, 0.092]), 0.112, 0.042, 12, 'detail')
    }
    stairs(b, [s * 8.57, foyer, z - 9.18], [s * 19.92, pro, z - 9.18], 2.82, 'brocade', 'brass')
    for (let j = 0; j < 4; j++) {
      const u = [s * (4.63 + 4.61 * j), foyer, z - 17.93]
      model(b, 'furniture/sofa', u, 0, 2.83, 1.01, 0.91)
      b.prop('props/poster-frame', add(u, [0, 1.47, -2.39]), 0, 1.17)
      b.lamp(lift(u, 3.19), 0xffc691, 18, 7)
    }
    model(b, 'props/ticket-counter', [s * (truss + 1.71), foyer, z - 3.44], -turn * s, 3.12, 1.12, 1.17)
    model(b, 'furniture/plant', [s * 3.73, foyer, z - 3.01], 0, 1.18, 2.18, 1.25)
    box(b, 'curtain', [s * (truss + 3.49), foyer, z - 9.03], 0.27, pro + 1, 23.03)
    b.lamp([s * doorX, foyer + 2.84, z - 3.22], 0xf9d9b1, 37, 10)
    const upper = [s * (truss + 19.9) * 0.5, pro, z - 8.51]
    const landing = truss - 19.9 + 6.7
    // Only extend the landing outwards. Keep open headroom over the flight.
    slab([s * (19.91 + landing / 2), pro, z - 8.51], landing + 0.06, 9.18)
    slab([s * truss, pro, z - 2.96], 5.97, 5.13)
    b.lamp(lift(upper, 2.88), 0xf0cfa4, 57, 9)
    b.prop('props/call-board', [s * 22, pro + 0.59, z - 12.91], 0)
    b.mark('Dress circle', upper)
  }
  box(b, 'curtain', [0, foyer, z - 20.51], 2 * truss + 7, 10.6, 0.23)
  box(b, 'ceiling', [0, pro + 3.76, z - 11], 2 * truss + 7, 0.16, 20)
  model(b, 'props/chandelier', [0, foyer + 4.41, z - 10], 0, 4.12, 4.12, 4.12, 'detail')
  b.lamp([0, foyer + 3.94, z - 9.21], 0xffca8b, 115, 17)
  b.mark('Foyer', [0, foyer, z - 9])
  const lip = sample(52, (t) => house((t * 2 - 1) * arc * 0.87, end - 9.12, pro))
  strip(
    b,
    'brocade',
    lip.map((p) => [p, [p[0], pro, z - 3.08]]),
    'floor',
  )
  strip(
    b,
    'curtain',
    lip.map((q) => [q, lift(q, -1.23)]),
  )
  railing(b, 'brass', lip, 1.03, 0.037, 1.17)
  for (const h of [-1.171, -0.714, -0.151])
    tube(b, 'brass', lip.map(v => lift(v, h)), 0.071, 8)
  for (let j = 1; j < lip.length; j++) {
    const v = lerp(lip[j - 1], lip[j], 0.5)
    globe(b, j % 3 === 0 ? 'bulb' : 'brass', lift(v, -0.453), 0.138, 0.259, 0.138)
  }
  slab([0, pro, z - 2.29], 2 * truss + 5.92, 4.23)
  for (let i = -7; i <= 7; i++) {
    if (i === 0 || Math.abs(i) === 5) continue
    const a = i * arc * 0.098,
      p = house(a, end - 6.69, pro)
    model(b, 'props/auditorium-seat-up', p, a, 0.83, 1.12, 0.64)
    model(b, 'props/auditorium-seat-up', house(a, end - 5.36, pro), a, 0.83, 1.12, 0.64)
    if (i % 2 === 0) b.lamp(lift(p, 1.47), 0xf68b29, 5, 5)
  }
  const cross = z + r.range(5.12, 8.74)
  deck(b, 'mesh', [-truss + 1.44, pro, cross], [truss - 1.44, pro, cross], 2.36, 0)
  for (const side of [-1, 1])
    pipe([-truss + 1.62, pro, cross + side * 1.12], [truss - 1.62, pro, cross + side * 1.12])
  for (let j = -3; j <= 3; j++) {
    const p = [j * 4.13, pro, cross + 0.92]
    b.prop('props/follow-spot', p, 0, 0.75)
    tube(b, 'black', [lift(p, 0.41), lift(p, 18 - pro)], 0.04)
    b.lamp(lift(p, 1.7), j % 2 ? 0xf7cb73 : 0x7459cc, 9.4, 6)
  }
  b.mark('Bridge of lights', [0, pro, cross])
  flyTower(b, truss, pro, cross)
  for (const s of [-1, 1]) {
    const len = 19.61 - z
    slab([s * truss, pro, z + len * 0.5], 3.36, len + 1, 'mesh')
    for (const i of [-1, 1]) {
      const x = s * truss + 1.59 * i
      plate(b, 'steel', [x, pro - 0.231, z + len / 2], 0.219, 0.384, len)
      for (let j = 0; j < 12; j++) {
        const c = z + (j + 0.5) * len / 12
        if (Math.abs(c - cross) < 1.65) continue
        pin(b, 'steel', [x, pro - 0.33, c], [x, 17.92, c], 0.072)
        for (const y of [pro + 0.13, pro + 1.074, 17.69])
          collar(b, 'brass', [x, y, c], [0, 1, 0], 0.116, 0.163)
      }
      if (i === s) pipe([x, pro, z], [x, pro, 19.4])
      else {
        pipe([x, pro, z], [x, pro, cross - 1.12])
        pipe([x, pro, cross + 1.12], [x, pro, 19.4])
      }
    }
    for (let j = 0; j < 7; j++) {
      const p = [s * (truss + 1.15), pro, z + 4.66 + (j * (len - 7.63)) / 7]
      model(b, 'props/follow-spot', p, s * turn, 0.72, 1.41, 0.82)
      tube(b, 'black', [p, lift(p, 18 - pro)], 0.034)
      b.lamp(lift(p, 1.41), j % 2 ? 0x5274cb : 0xec9361, 11, 7, { circuit: j % 3 })
      if (j % 3 === 2)
        model(b, 'theater/road_case', add(p, [-s * 2.16, 0, 2.07]), r.range(-0.32, 0.32), 0.71, 0.83, 1.21)
    }
    b.mark('Follow spots', [s * truss, pro, -7.63])
    // Return stairs down to the costume department.
    const mid = (pro + stage) * 0.5
    const x = s * truss
    slab([x, pro, 22.19], 5.47, 6.54, 'mesh')
    stairs(b, [x, pro, 25.33], [x, mid, 38.33], 2.49, 'iron', 'brass')
    slab([x - 2.62 * s, mid, 40.32], 9.96, 4.16, 'mesh')
    stairs(b, [x - 5.68 * s, mid, 38.33], [x - 5.68 * s, stage, 25.33], 2.42, 'iron', 'brass')
    b.lamp([x - s * 2.11, mid + 2.74, 40.43], 0xc6d7f3, 21, 10)
    b.prop('props/iron-curtain', [x - s * 3.17, mid - 0.94, 42.39], 0)
  }
  slab([0, pro, 22.18], truss * 2, 3.03, 'mesh')
  pipe([-truss + 2.63, pro, 20.78], [truss - 2.63, pro, 20.78])
  pipe([-truss + 2.63, pro, 23.61], [truss - 2.63, pro, 23.61])
  slab([0, stage, 30], truss * 2 - 6.11, 22.38, 'wood')
  box(b, 'black', [0, stage, 18.83], truss * 2 - 15.8, 4.02, 0.13)
  box(b, 'plaster', [0, stage + 3.72, 25], 24, 0.12, 13)
  for (const s of [-1, 1]) {
    for (let j = 0; j < 4; j++) {
      const p = [s * (2.51 + 2.92 * j), stage, 19.68]
      model(b, 'furniture/table', p, 0, 2.26, 0.74, 0.91)
      box(b, 'veneer', add(p, [0, 0.19, -0.32]), 2.19, 0.514, 0.06, 0, 'detail')
      model(b, 'furniture/chair', add(p, [0, 0, 1.08]), Math.PI, 0.65, 0.92, 0.57)
      b.prop('props/dressing-room-mirror', add(p, [0, 0.75, -0.51]), 0, 1.19)
      b.lamp(lift(p, 2.19), 0xffd6a8, 11, 6)
      if (j % 2) model(b, 'furniture/rack', add(p, [0, 0, 8.43]), -0.17, 1.68, 1.8, 0.63)
    }
    curtain(b, [s * 8.11, stage, 24.12], 4.74, 3.71, s > 0 ? 0 : Math.PI)
    b.mark('Wardrobe', [s * 5.2, stage, 22.31])
  }
  // A pair of scene ramps descends along the outer faces. The stage
  // wall above seals this return from anyone still on the turntable.
  for (const s of [-1, 1]) {
    const x = s * (truss - 5.54)
    const top = [x, stage, 18.89],
      bottom = [x, cellar, 1.85]
    stairs(b, top, bottom, 2.71, 'concrete', 'red')
    b.lamp([x, stage + 1.37, 13], 0xffbf6d, 14, 9)
  }
  const depth = hall + r.range(12.16, 28.07) - 5 * Math.max(0, 5 - levels)
  const extra = Math.max(0, levels - 5)
  b.data.drop = Math.min(b.data.drop, cellar - extra * 4.76 - 6)
  for (let k = 0; k <= extra; k++) {
    const y = cellar - k * 4.76
    if (k) b.storey('Scenery store ' + k, y)
    scenery(b, r, slab, truss, depth, y)
    if (k % 2 === 0 && k === extra) {
      box(b, 'iron', [0, y, 3.1 - depth], truss * 2 - 6, 4.04, 0.18)
      threshold(b, [r.range(-9, 9), y, 3.73 - depth], turn, 'curtain')
    } else {
      for (const side of [-1, 1])
        box(b, 'iron', [side * (truss - 2.89) * 0.5, y, 3.1 - depth], truss - 9.63, 4.04, 0.18)
      if (k === extra) threshold(b, [r.range(-7, 7), y, 2.41], -turn, 'curtain')
    }
    if (k < extra) {
      // Stairs at opposite ends of successive prop stores preserve the
      // return walk through the dressing flats and the original dock.
      const side = k % 2 ? 1 : -1
      const z = k % 2 ? 2.84 : 3.02 - depth
      const at = (x, v, d) => [x, y + v, z + side * d]
      stairs(b, at(-1.57, 0, 0), at(-1.57, -2.38, 6.18), 2.62, 'concrete', 'red')
      slab(at(0, -2.38, 7.94), 6.48, 3.56, 'concrete')
      stairs(b, at(1.57, -2.38, 6.18), at(1.57, -4.76, 0), 2.62, 'concrete', 'red')
      box(b, 'black', at(0, -4.95, 9.63), 6.51, 8.31, 0.24)
      for (const j of [-1, 1]) box(b, 'black', at(j * 3.21, -4.95, 4.8), 0.16, 8.31, 9.68)
      box(b, 'black', at(0, 3.32, 4.78), 6.53, 0.19, 9.68)
      b.lamp(at(0, 0.77, 7.83), 0xffb56c, 25, 10)
      b.sign(at(0, -0.68, 9.49), -turn * side, 2.61, 'SCENERY   ' + (k + 1), 'STAGE CREW', 'theatre')
    }
  }
}

function scenery(b, r, slab, truss, depth, cellar) {
  slab([0, cellar, 2.93 - depth * 0.5], truss * 2 - 5.89, depth, 'concrete')
  box(b, 'black', [0, cellar + 3.83, 2.86 - depth * 0.5], truss * 2 - 5.54, 0.16, depth)
  for (const s of [-1, 1])
    box(b, 'black', [s * (truss - 3.04), cellar, 2.93 - depth * 0.5], 0.23, 4.11, depth)
  for (let i = 0; i < 9; i++) {
    const zz = -1.38 - ((depth - 11) * i) / 9
    const x = r.range(-9, 9)
    for (const s of [-1, 1]) {
      const u = s * (truss - 4.68)
      plate(b, 'trim', [u, cellar + 3.711, zz - 1.136], 0.319, 0.221, 2.49)
      pin(b, 'red', [u, cellar + 3.437, zz], [u, cellar + 3.97, zz], 0.071)
      beam(b, 'steel', [u, cellar + 3.48, zz], [x, cellar + 3.48, zz], 0.26, 0.137)
    }
    const span = truss - 3.13
    const gap = r.range(1.67, 3.01)
    for (const s of [-1, 1]) {
      const edge = s * (span - ((i + (s === 1 ? 1 : 0)) % 3 === 0 ? 2.57 : 0)),
        close = x + s * gap
      const length = Math.abs(edge - close)
      if (length > 1.11) curtain(b, [Math.min(edge, close), cellar, zz], length, 3.65, 0)
      model(b, 'theater/road_case', [close, cellar, zz - 1.27], r.next(), 1.26, 0.83, 0.75)
      b.lamp([close, cellar + 2.63, zz - 0.42], 0xffae6a, 11, 7)
    }
    // The basement rig has short suspension wires. The full-height
    // auditorium model would poke through the orchestra floor above.
    b.prop('props/stage-batten', [x, cellar + 3.03, zz], 0, [7.6, 0.8, 0.15])
    const side = x > 0 ? -1 : 1,
      store = side * (truss * 0.46)
    storeSet(b, store, cellar, zz - 3.21, i % 3, side)
    const lampY = cellar + 3.35
    for (const s of [-1, 1]) {
      const p = [store + s * 2.81, lampY, zz - 2.86]
      tube(b, 'iron', [p, lift(p, 0.47)], 0.041)
      b.lamp(
        lift(p, -0.13),
        0xffce98,
        7.4,
        6.1,
        { span: 1.23, size: 0.132, heading: Math.PI / 2, down: 0.76 },
        () => box(b, 'bulb', p, 0.27, 0.083, 1.28, 0, 'detail'),
      )
      // Low blue working lights pick out the far ends of the curtains.
      if ((i + (s > 0 ? 1 : 0)) % 2 === 0) {
        const guide = [s * (truss - 3.21), cellar + 0.91, zz - 2.59]
        box(b, 'black', guide, 0.15, 0.14, 0.61, 0, 'detail')
        b.lamp(
          add(guide, [-s * 0.28, 0.08, 0]),
          0x7198da,
          5.8,
          7.1,
          { span: 0.48, heading: Math.PI / 2, down: 0.26, size: 0.084 },
          () => box(b, 'signal', add(guide, [-s * 0.081, 0.046, 0]), 0.014, 0.053, 0.49, 0, 'detail'),
        )
      }
    }
    if (i % 2 === 0) b.mark('Scene ' + (i + 1), [x, cellar, zz])
  }
}

export function theater(b) {
  const r = b.random('proscenium'),
    rows = r.int(12, 20) + 3 * b.sizeStep
  Object.assign(b.data, {
    variant: rows + ' rows',
    surface: 'deck',
    spacing: 0.42,
    climate: {
      sky: 0x080607,
      fog: 0x281817,
      density: 0.028,
      ambient: 0xe6c0ba,
      bounce: 0xb07a61,
      intensity: 0.24,
    },
    cycle: { initial: 0, period: 66, travel: 8.4, warning: 8, names: ['House lights', 'Scene change'] },
  })
  stagecraft(b)
  auditorium(b, r, rows, r.range(0.55, 0.76))
  b.start([-3.01, stage + 0.01, -0.84], [0.15, 0, -13])
}
