import {
  add,
  angle,
  box,
  column,
  dir,
  lerp,
  lift,
  local,
  polar,
  railing,
  sample,
  side,
  smooth,
  skin,
  strip,
  TAU,
  tube,
} from '../shape.js'
import { model, switchbox, threshold } from '../kit.js'
import { beam, collar, globe, pin, plate, rod } from '../stock.js'

const turn = TAU / 6
const R = 7.12,
  wallR = R * Math.cos(turn * 0.5),
  eye = 3.9
const hex = (p, r) => sample(6, (t) => polar(p, t * TAU - turn * 0.5, r))

// The book cloth behind the projecting folios is continuous at all
// distances. Vary the offset of each row so an entire well never repeats
// the exact same run of red spines, missing titles and gilded bands.
const cloth = [0x334136, 0x6a2421, 0x1c292f, 0x623f29, 0x413c58, 0x846033, 0x26201c]
function folios(b, at, angle, w, bottom, r, ornate) {
  const offset = r.int(0, 512) / 14
  const z = w / 2
  b.quad(
    'bindings',
    at(0.259, bottom, -z),
    at(0.259, bottom, z),
    at(0.259, bottom + 0.296, z),
    at(0.259, bottom + 0.296, -z),
    'detail',
    [
      [offset, 0],
      [offset + w, 0],
      [offset + w, 0.296],
      [offset, 0.296],
    ],
  )
  const paint = r.pick(cloth)
  // Volumes are seated on their shelf, with a little room at the hinges
  // of a compact stack. Vary both thickness and how far each was pulled.
  b.relief(15, () => {
    for (let x = -z + 0.11; x < z - 0.17; ) {
      const n = r.int(1, ornate ? 7 : 4)
      const size = r.range(0.046, 0.099)
      const h = r.range(0.218, 0.317)
      for (let j = 0; j < n && x < z - 0.08; j++, x += size) {
        const front = r.range(0.273, 0.317)
        const height = h - r.range(0, 0.045)
        b.tint(j || ornate ? paint : r.pick(cloth), () =>
          plate(b, 'fabric', at(front - 0.072, bottom + height / 2, x), 0.144, height, size - 0.003, angle),
        )
        if ((ornate || j === 0) && r.chance(0.78))
          b.tint(r.chance(0.5) ? 0xba905b : 0xe8d8bf, () =>
            plate(
              b,
              'fabric',
              at(front + 0.002, bottom + height * 0.73, x),
              0.005,
              0.021,
              size * 0.89,
              angle,
            ),
          )
      }
      x += r.range(0.19, 0.69)
    }
  })
}

function shelves(b, p, angle, w, ornate) {
  const at = local(p, angle)
  const r = b.random('folio ' + p)
  box(b, 'veneer', p, 0.36, 3.29, w, angle, 'solid')
  for (let i = 0; i <= 8; i++) {
    const y = 0.22 + i * 0.374
    box(b, 'wood', at(0.13, y, 0), 0.37, 0.048, w + 0.06, angle, 'detail')
    if (i === 8) break
    folios(b, at, angle, w, y + 0.048, r, ornate)
    if (i % 2 === 0) plate(b, 'brass', at(0.319, y + 0.02, 0), 0.014, 0.019, w, angle, false)
  }
  const count = Math.round(w / 1.38)
  for (let i = 0; i <= count; i++) {
    const z = w * (i / count - 0.5)
    box(b, 'veneer', at(0.21, 0.08, z), 0.24, 3.19, 0.068, angle, 'detail')
    pin(b, 'veneer', at(0.331, 0.106, z), at(0.331, 3.231, z), 0.043)
    for (const y of [0.17, 3.16])
      plate(b, 'brass', at(0.324, y, z), 0.117, 0.082, 0.129, angle, false)
    if (i === count || b.group) continue
    // The index-card drawers are grouped below the tomes.
    for (let j = 0; j < 3; j++) {
      const u = z + w * (j + 0.5) / count / 3
      plate(b, 'veneer', at(0.239, 0.118, u), 0.146, 0.171, w / count / 3 - 0.028, angle, false)
      plate(b, 'brass', at(0.321, 0.147, u), 0.027, 0.077, 0.139, angle, false)
      plate(b, 'cream', at(0.336, 0.155, u), 0.006, 0.037, 0.11, angle, false)
    }
  }
}

function arcade(b, p, k, index) {
  const line = hex(p, eye - 0.27)
  for (let i = 0; i < 6; i++) {
    const v = line[i],
      q = line[i + 1]
    const anchor = lift(v, -0.31)
    const arch = sample(16, (t) => lift(lerp(v, q, t), 2.51 + 1.47 * Math.sqrt(4 * t * (1 - t))))
    tube(b, 'veneer', arch, 0.141, 9)
    tube(
      b,
      'brass',
      arch.map((pt) => lift(pt, -0.139)),
      0.031,
      7,
    )
    beam(b, 'brass', lift(v, -0.241), lift(q, -0.241), 0.092, 0.071, false)
    pin(b, 'veneer', anchor, lift(v, 4.21), 0.087, true)
    beam(b, 'veneer', anchor, polar(p, i * turn - turn / 2, eye + 0.09, -0.16), 0.24, 0.22)
    for (const y of [0.27, 0.93, 2.44, 2.56, 3.91]) collar(b, 'brass', lift(v, y), [0, 1, 0], 0.124, 0.086)
    const angle = i * turn - turn / 2
    beam(b, 'veneer', lift(v, 3.88), polar(p, angle, R, 3.88), 0.29, 0.36)
    const near = lift(v, 3.19)
    beam(b, 'veneer', near, polar(p, angle, eye + 0.8, 3.86), 0.138, 0.14)
    for (let j = 1; j < 16; j += 2) pin(b, 'brass', arch[j], lift(lerp(v, q, j / 16), 4.15), 0.027)
    if ((i + index + k) % 3) continue
    globe(b, 'brass', lift(v, 2.91), 0.41, 0.46, 0.41)
    plate(b, 'signal', polar(v, angle, 0.211, 2.91), 0.041, 0.129, 0.141, angle, false)
  }
}

// The windows of the lanterns look into a much larger archive. Derive
// the axis of each narrow book tower from the triangle between three
// wells. Even the bulge of a reading bay clears it on a Small plan.
function repositories(b, wells, pitch, depth, spacing) {
  const r = b.random('unissued volumes')
  function shaft(c, radius, remote) {
    const sides = hex(c, radius)
    const lo = -6 * pitch,
      hi = (depth + 4) * pitch
    for (let j = 0; j < 6; j++) {
      const p = sides[j],
        q = sides[j + 1]
      b.quad('bindings', lift(p, lo), lift(q, lo), lift(q, hi), lift(p, hi), 'detail')
      beam(b, 'veneer', lift(p, lo), lift(p, hi), 0.38, 0.42, false)
      for (let k = -5; k < depth + 4; k++) {
        const y = k * pitch + 1.62
        beam(b, 'veneer', lift(p, y), lift(q, y), 0.66, 0.52, false)
        if (r.chance(remote ? 0.19 : 0.53)) {
          const base = lift(lerp(p, q, 0.5), y)
          const a = j * turn
          plate(b, 'brass', polar(base, a, 0.33), 0.22, 0.38, 0.67, a, false)
          plate(b, 'bulb', polar(base, a, 0.454), 0.07, 0.19, 0.43, a, false)
          if (!remote && k % 3 === j % 3 && k >= -1 && k < depth)
            b.lamp(polar(base, a, 0.65), 0xf9ae66, 12, 6.8, { cue: 'index' })
        }
      }
    }
  }
  for (let i = 0; i < 6; i++) {
    const p = wells[i],
      q = wells[(i + 1) % 6]
    const bisector = add(p, q)
    for (const t of [1 / 3, 2 / 3]) shaft(lerp([0, 0, 0], bisector, t), 1.94, false)
    for (let j = 0; j < 4; j++) shaft(polar([0, 0, 0], (i + j * 0.25) * turn, spacing * 2.48), 6.91, true)
  }
}

// Below the accessible stack the same six-sided galleries recede into a
// dark shaft, beyond the rails. Link the reading lights to the spindle.
function deepStack(b, c, pitch) {
  const chain = (y) => lift(c, y)
  for (let k = -1; k >= -6; k--) {
    const p = chain(pitch * k)
    const inside = hex(p, eye),
      outside = hex(p, R)
    for (let i = 0; i < 6; i++) {
      const a = inside[i],
        q = inside[i + 1]
      const v = outside[i],
        u = outside[i + 1]
      b.quad('wood', a, q, u, v, 'detail')
      b.quad('bindings', v, u, lift(u, pitch), lift(v, pitch), 'detail')
      beam(b, 'veneer', a, q, 0.27, 0.39, false)
      rod(b, 'brass', lift(a, 1), lift(q, 1), 0.039, false)
      pin(b, 'veneer', a, lift(a, pitch), 0.139)
      for (let j = 1; j < 6; j++) {
        const foot = lerp(a, q, j / 6)
        pin(b, 'brass', foot, lift(foot, 1), 0.024)
      }
    }
    collar(b, 'brass', chain(pitch * k + 2.14), [0, 1, 0], 0.35, 0.113)
    globe(b, 'bulb', chain(pitch * k + 1.83), 0.389, 0.62, 0.389)
    if (k >= -3) b.lamp(chain(pitch * k + 1.81), 0xffb677, 21 + 4 * k, 7.8, { cue: 'index' })
  }
  column(b, 'black', chain(-6 * pitch - 0.11), R, 0.11, 6, 'detail')
}

function stacks(b, v, r) {
  const { p, links } = v
  const outer = hex(p, R),
    inner = hex(p, eye)
  strip(
    b,
    'wood',
    inner.map((q, i) => [q, outer[i]]),
    'floor',
  )
  strip(
    b,
    'veneer',
    inner.map((q) => [q, lift(q, -0.325)]),
    'detail',
  )
  railing(b, 'brass', inner, 1.02, 0.036, 0.49)
  arcade(b, p, v.k, v.index)
  for (let i = 0; i < 6; i++) {
    const a = i * turn,
      at = local(polar(p, a, wallR - 0.16), a + Math.PI)
    const door = links.get(i)
    if (door) {
      for (const s of [-1, 1]) shelves(b, at(0, 0, s * 2.35), a + Math.PI, 2.29, false)
      box(b, 'veneer', at(0, 2.65, 0), 0.36, 0.75, 2.57, a, 'detail')
      box(b, 'bulb', at(0.19, 2.73, 0), 0.046, 0.078, 0.86, a, 'detail')
      b.sign(
        at(0.219, 3.08, 0),
        a + Math.PI,
        1.31,
        'VOL ' + (1 + v.k) + '  /  ' + (1 + v.index),
        door.owner.k !== door.other.k
          ? v.k === Math.min(door.owner.k, door.other.k)
            ? 'HIGHER GALLERY'
            : 'LOWER GALLERY'
          : 'REFERENCE',
        'theatre',
      )
      if (door.owner.k !== door.other.k) {
        b.mark('Cross-index', at(1.25, 0, 0))
        b.prop('props/wall-bracket', at(0.29, 1.6, -1.32), a - Math.PI / 2)
        b.lamp(at(1.1, 2.47, 0), 0x72dcb8, 18, 6)
      }
      if (door.gated && door.owner === v) {
        b.motion(
          {
            joint: 'shelf' + i + '-' + door.reverse,
            delta: add([0, 0, 0], side(dir(a)), 2.61),
            reverse: door.reverse,
          },
          () => {
            shelves(b, at(-0.64, 0, 0), a + Math.PI, 2.58, true)
          },
        )
        switchbox(b, at(0.42, 1.27, 1.41), a + Math.PI, 'Move the compact shelves')
        b.mark('Index', at(0.54, 1.24, 1.34))
      }
    } else {
      shelves(b, at(0, 0, 0), a + Math.PI, 6.98, i === 0 || i === v.index % 6)
      if (i % 2 && r.chance(0.26)) {
        const u = at(0.65, 0, -1.65)
        for (const s of [-1, 1])
          tube(b, 'brass', [at(0.9, 0, -1.65 + s * 0.24), at(0.43, 3.23, -1.65 + s * 0.24)], 0.034, 6)
        for (let j = 1; j < 10; j++)
          tube(
            b,
            'veneer',
            [at(0.9 - 0.046 * j, 0.317 * j, -1.89), at(0.9 - 0.046 * j, 0.317 * j, -1.41)],
            0.037,
            6,
          )
        box(b, null, u, 0.51, 2.81, 0.57, a)
      }
    }
    column(b, 'veneer', outer[i], 0.22, 4.37, 9, 'detail')
    box(b, 'veneer', at(0, 3.34, 0), 0.43, 1.06, 7.14, a, 'detail')
    if (i % 2 === 0) b.mark('Volume ' + (v.k + 1) + ' / ' + (v.index + 1), at(1.46, 0, 0))
    if (i % 2 === 0) b.lamp(at(1.18, 2.5, 0), 0xffbd72, 8, 6, { circuit: i === 2 ? 1 : 0 })
  }
}

// The higher galleries always cross under a vaulted lantern. The local
// index can lead through a manuscript cage, a reading bay or an open
// balcony, even between otherwise identical wells.
function bridge(b, p, q, design) {
  const h = angle(p, q),
    across = side(dir(h))
  const a = polar(p, h, wallR - 0.29),
    c = polar(q, h + Math.PI, wallR - 0.29)
  const rising = Math.abs(q[1] - p[1]) > 0.1
  const type = rising ? 'lantern' : design.pick(['stacks', 'cage', 'loggia', 'reading', 'stacks'])
  const wing = design.pick([-1, 1])
  const at = (i, y = 0, z = 0) => add(lift(line[i], y), across, z)
  const line = sample(20, (t) => {
    const v = lerp(a, c, t)
    v[1] = p[1] + (q[1] - p[1]) * smooth((t - 0.073) / 0.854)
    return v
  })
  const width = (i, s) => {
    const bell = Math.sin((Math.PI * i) / 20) ** 2
    return (
      s *
      (1.23 +
        bell *
          (type === 'reading' && s === wing
            ? 2.17
            : type === 'loggia'
              ? 0.57
              : type === 'stacks'
                ? -0.37
                : 0.13))
    )
  }
  const pairs = line.map((_, i) => [at(i, 0, width(i, -1)), at(i, 0, width(i, 1))])
  strip(b, type === 'cage' ? 'iron' : 'wood', pairs, 'floor')
  const closed = type === 'cage' || type === 'stacks'
  for (let i = 0; i <= 20; i += 4) {
    const [u, v] = pairs[i]
    beam(b, 'veneer', lift(u, -0.16), lift(v, -0.16), 0.214, 0.249)
    if (!closed) continue
    for (const p of [u, v]) {
      plate(b, 'veneer', lift(p, 1.53), 0.162, 3.08, 0.167, h)
      beam(b, 'veneer', lift(p, 2.47), lift(lerp(u, v, 0.5), 3.054), 0.118, 0.127)
      plate(b, 'brass', lift(p, 2.45), 0.207, 0.086, 0.21, h, false)
    }
    beam(b, 'veneer', lift(u, 2.99), lift(v, 2.99), 0.199, 0.19)
  }
  if (closed || type === 'reading')
    strip(
      b,
      'veneer',
      pairs.map(([u, v]) => [lift(u, 3.08), lift(v, 3.08)]),
    )
  for (const [m, s] of [-1, 1].entries()) {
    const edge = pairs.map((pair) => pair[m])
    strip(
      b,
      'wood',
      edge.map((v) => [v, lift(v, -0.23)]),
      'detail',
    )
    if (type === 'stacks' || (type === 'reading' && s !== wing)) {
      strip(
        b,
        'bindings',
        edge.map((v) => [v, lift(v, 3.08)]),
      )
      for (const y of [0.12, 1.08, 2.11, 2.96])
        tube(
          b,
          'veneer',
          edge.map((v) => lift(v, y)),
          0.039,
          4,
        )
    } else if (type === 'cage') {
      strip(
        b,
        'mesh',
        edge.map((v) => [v, lift(v, 3.08)]),
        'rail',
      )
      for (let j = 0; j <= 20; j += 4) box(b, 'iron', edge[j], 0.12, 3.08, 0.13, h, 'detail')
      tube(
        b,
        'brass',
        edge.map((v) => lift(v, 0.97)),
        0.054,
        6,
      )
    } else {
      const rail = edge.filter((v, j) => j % 2 === 0)
      railing(b, 'brass', rail, 1.03, 0.028, 0.81)
      for (const j of [3, 10, 17]) {
        const v = edge[j]
        box(b, 'veneer', v, 0.127, 2.41, 0.125, h, 'detail')
        tube(b, 'brass', [lift(v, 1.91), at(j, 2.97, s * 0.42)], 0.036, 5)
        tube(b, 'veneer', [lift(v, 2.37), at(j, 3.36)], 0.093, 5)
      }
    }
  }
  if (type === 'reading') {
    const table = at(10, 0, wing * 2.41)
    model(b, 'furniture/table', table, h, 1.97, 0.81, 0.87)
    model(b, 'furniture/chair', at(8, 0, wing * 1.59), h + wing * 1.34, 0.55, 1.04, 0.57)
    for (let j = 0; j < 6; j++)
      box(
        b,
        j === 5 ? 'red' : 'fabric',
        add(lift(table, 0.81 + j * 0.054), dir(h), 0.53),
        0.43,
        0.051,
        0.31,
        h + design.range(-0.2, 0.2),
        'detail',
      )
    column(b, 'brass', lift(table, 0.79), 0.03, 0.31, 8, 'detail')
    column(b, 'green', lift(table, 1.11), 0.21, 0.18, 12, 'detail', 0.13)
    b.lamp(lift(table, 1.036), 0xffdf9e, 4.8, 3.5, { down: 0.96, size: 0.115 }, () =>
      column(b, 'bulb', lift(table, 1.074), 0.135, 0.029, 12, 'detail'),
    )
    b.mark('Reading desk', table)
    b.effect('clock', lift(table, 1.17))
  }
  if (type === 'lantern') {
    // Curved, glazed barrel above two open sides. The view to lower levels
    // makes the change of gallery visible long before the next door.
    const arch = (j) =>
      sample(10, (t) => at(j, 2.33 + Math.sin(t * Math.PI) * 1.04, width(j, 1) * Math.cos(t * Math.PI)))
    const arches = line.map((_, i) => arch(i))
    skin(b, 'pane', arches, 'glass')
    for (let j = 1; j < 20; j += 3) tube(b, 'brass', arches[j], 0.039, 6)
    for (const j of [5, 15]) {
      box(b, 'brass', at(j, 2.66), 0.33, 0.041, 0.33, h, 'detail')
      column(b, 'cold', at(j, 2.69), 0.079, 0.52, 9, 'detail')
      b.lamp(at(j, 2.54), 0x90ffdd, 15, 7)
    }
    b.mark('High bridge', line[10])
  } else {
    column(b, 'bulb', at(10, 2.54), 0.127, 0.38, 9, 'detail')
    b.lamp(at(10, 2.46), type === 'cage' ? 0x9fced9 : 0xffc587, 13, 7)
  }
}

// The vertical stack and the catalogue address are independent. A bridge
// may leave a hexagon and return one gallery higher at a different address.
// Its sloping volume replaces the horizontal bridge on *both* landings.
export function babel(b) {
  const r = b.random('shelf marks')
  const pitch = 4.37,
    spacing = r.range(24.39, 26.21) + (b.sizeStep < 0 ? -2.68 : b.sizeStep * 5.8)
  const usual = 5 + Number(r.chance(0.43) || b.data.level > 3)
  const depth = b.plan?.levels ?? usual
  const wells = Array.from({ length: 6 }, (_, i) => polar([0, 0, 0], turn * i, spacing))
  const map = [[0, 0, 0], ...wells, ...wells.map((p, i) => add(p, wells[(i + 1) % 6]))]
  const slots = Array.from({ length: depth }, (_, k) =>
    map.map((p, index) => ({ p: lift(p, k * pitch), links: new Map(), k, index })),
  )
  const colors = ['Almanacs', 'Errata', 'Dead languages', 'Lost titles', 'Manuscripts', 'Unwritten']
  Object.assign(b.data, {
    variant: depth + ' galleries · 13 reading wells',
    surface: 'deck',
    spacing: 0.445,
    climate: {
      sky: 0x1c1511,
      fog: 0x38251c,
      mist: [-7.4, 0.043, 0.173],
      density: 0.049,
      ambient: 0xf7c996,
      bounce: 0xb8835d,
      intensity: 0.33,
    },
    cycle: { initial: 0, period: 57, travel: 5.1, warning: 6, names: ['Red index', 'Black index'] },
  })
  repositories(b, wells, pitch, depth, spacing)
  const design = b.random('folio crossings')
  function link(a, c, gated = false, reverse = false) {
    const k = (Math.round(angle(a.p, c.p) / turn) + 6) % 6
    const edge = { owner: a, other: c, gated, reverse }
    if (a.links.has(k) || c.links.has((k + 3) % 6)) throw Error('Overlapping stack addresses')
    a.links.set(k, edge)
    c.links.set((k + 3) % 6, edge)
    bridge(b, a.p, c.p, design)
  }
  const startIndex = r.int(0, 5)
  const ramps = []
  let axis = startIndex
  for (let k = 0; k < depth - 1; k++) {
    axis = (axis + r.pick([2, 3, 3, 4])) % 6
    const spine = [axis, (axis + r.pick([1, 5])) % 6]
    ramps.push(spine)
    for (const j of spine) link(slots[k][j + 1], slots[k + 1][7 + j])
  }
  for (const [k, level] of slots.entries()) {
    b.storey(colors[k] ?? 'Index ' + (k + 1), k * pitch)
    const closed = r.int(0, 5)
    const keys = r.shuffle([0, 1, 2, 3, 4, 5])
    for (let i = 0; i < 6; i++) {
      const v = level[i + 1],
        next = level[((i + 1) % 6) + 1],
        wing = level[7 + i]
      if (i !== closed) link(v, next)
      else if (r.chance(0.64)) link(v, next, true, k % 2 === 0)
      if (keys[i] < 2) link(level[0], v)
      else if (keys[i] < 5) link(v, level[0], true, keys[i] % 2 === 0)
      link(wing, next)
      if (!ramps[k]?.includes(i) && !ramps[k - 1]?.includes(i) && r.chance(0.86))
        link(v, wing, r.chance(0.6), i % 2 === 1)
    }
  }
  const enter = slots[0][7 + startIndex],
    exit = slots.at(-1)[7 + ((axis + 3) % 6)]
  for (const level of slots)
    for (const v of level) {
      stacks(b, v, r)
      if (v === enter || v === exit) continue
      const blind = r.shuffle([0, 1, 2, 3, 4, 5].filter((i) => !v.links.has(i)))
      for (const [m, i] of blind.slice(0, 2).entries()) {
        const a = i * turn,
          u = polar(v.p, a, 5.18),
          at = local(u, a + Math.PI)
        const motif = (v.k + v.index + m) % 5
        if (motif === 0) {
          model(b, 'props/library-globe', u, 0, 0.73, 1.64, 0.73)
          b.lamp(lift(u, 1.92), 0xffcf95, 6.71, 4.56)
        } else if (motif === 1 || motif === 2) {
          model(b, 'babel/lectern', u, a - Math.PI / 2, 0.84, 1.15, 0.56)
          for (let j = 0; j < 9; j++) {
            const target = at(0.07, 0.056 * j, 1.12)
            b.tint(r.pick([0x384e32, 0x974f32, 0xa68f63]), () =>
              box(b, 'fabric', target, 0.34, 0.05, 0.52, a + r.range(-0.15, 0.16), 'detail'),
            )
          }
        } else if (motif === 3) {
          model(b, 'furniture/chair', u, a - Math.PI / 2, 0.58, 1.01, 0.62)
          b.prop('props/wall-clock', at(-0.28, 2.07, 0.12), a - Math.PI / 2, 0.89)
          b.effect('clock', lift(u, 2.16))
        } else {
          model(b, 'babel/corner_shelf', u, a, 0.74, 1.92, 0.59)
        }
      }
    }
  for (const [j, c] of map.entries()) {
    const p = lift(c, -4.11)
    if (j % 3 === 0 || j === startIndex) b.effect('loosePaper', p, { height: pitch * depth + 4 })
    deepStack(b, c, pitch)
    pin(b, 'iron', lift(c, -6 * pitch), lift(c, pitch * depth), 0.053)
    for (let m = 0; m < depth; m++) {
      const light = lift(c, m * pitch + 1.76)
      for (const y of [-0.072, 0.51])
        collar(b, 'brass', lift(light, y), [0, 1, 0], 0.359, 0.162)
      for (let j = 0; j < 6; j++) {
        const a = turn * j
        const root = polar(light, a, 0.31, -0.06)
        pin(b, 'brass', root, lift(root, 0.58), 0.026)
        pin(b, 'brass', lift(root, 0.57), lift(light, 1.15), 0.027)
      }
      b.lamp(lift(light, 0.19), m % 2 ? 0xeec597 : 0xffdb9c, 28, 10, { cue: 'index', size: 0.18 }, () =>
        column(b, 'bulb', light, 0.17, 0.43, 9, 'detail'),
      )
    }
    column(b, 'skyhole', lift(c, pitch * depth - 0.046), R, 0.04, 6, 'detail')
    if (!(j % 3)) {
      // The central suspension rod must not swallow the entire skylight.
      const well = polar(c, j * turn, 0.69, pitch * depth - 0.13)
      b.effect('shaft', well, { height: pitch * depth, radius: 1.26 })
      b.lamp(lift(well, -0.22), 0x9ac9fc, 126, Math.min(25, pitch * depth + 1), {
        down: 0.92,
        direction: [0, -1, 0],
        cutoff: 0.955,
        size: 0.84,
      })
    }
  }
  const a = (startIndex + 0.5) * turn
  const start = polar(enter.p, a, 4.98)
  model(b, 'babel/lectern', polar(enter.p, a - 0.38, 5.14), a - Math.PI / 2, 0.78, 1.1, 0.53)
  b.start(start, polar(enter.p, a + 1.6, 3.28))
  b.data.spawn.pitch = -0.196
  const heading = ((axis + 3) % 6) * turn
  threshold(b, polar(exit.p, heading, wallR - 0.81), heading + Math.PI, 'red')
}
