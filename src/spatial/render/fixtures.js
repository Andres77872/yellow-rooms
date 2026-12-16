import {
  BoxGeometry,
  Color,
  CylinderGeometry,
  DynamicDrawUsage,
  Euler,
  InstancedMesh,
  Matrix4,
  Quaternion,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { RNG } from '../../core/rng.js'
import { TAU, clamp, smooth } from '../shape.js'
import { sensorPower } from './lamps.js'
import { callLevel } from '../signals.js'
import { carouselPower, antennaPower } from './lighting/rig.js'
import { pianoNote } from '../piano.js'

// These pieces are too small to carry or obstruct a character. Batch them
// under their own rigid parent so a strap moves with the train, and a
// light with the carousel, even when secondary animation is switched off.
const forms = {
  box: () => new BoxGeometry(1, 1, 1),
  bulb: () => new SphereGeometry(0.5, 14, 9),
  rod: () => new CylinderGeometry(0.5, 0.5, 1, 7),
  ring: () => new TorusGeometry(0.425, 0.075, 6, 16),
}
const swatches = { foam: 0x298673, candy: 0xf03537, lemon: 0xfcb829, blue: 0x2876d6 }
const matrix = new Matrix4(),
  orientation = new Quaternion(),
  angles = new Euler()
const colour = new Color(),
  scale = new Vector3(),
  point = new Vector3(),
  axis = new Vector3(),
  up = new Vector3(0, 1, 0)

function place(part, x, y, z, w, h, d, yaw = 0, tilt = 0, roll = 0) {
  orientation.setFromEuler(angles.set(tilt, -yaw, roll, 'YXZ'))
  matrix.compose(point.set(x, y, z), orientation, scale.set(w, h, d))
  part.batch.mesh.setMatrixAt(part.i, matrix)
}
function rod(part, x, y, z, u, v, w, diameter) {
  axis.set(u - x, v - y, w - z)
  const length = axis.length()
  orientation.setFromUnitVectors(up, axis.normalize())
  matrix.compose(
    point.set((x + u) * 0.5, (y + v) * 0.5, (z + w) * 0.5),
    orientation,
    scale.set(diameter, length, diameter),
  )
  part.batch.mesh.setMatrixAt(part.i, matrix)
}
function tint(part, energy) {
  const { mesh } = part.batch
  mesh.setColorAt(part.i, colour.copy(part.colour).multiplyScalar(energy))
  mesh.instanceColor.needsUpdate = true
}

const features = {
  trainStop({ p: [x,y,z], heading }, part) {
    const lamp = part('bulb', 0xff5621, true)
    return (_,amount,eye,reduced) => {
      const index = reduced ? (amount < 0.5 ? -4 : 4) : Math.round(smooth(amount) * 8) - 4
      const d = 0.167 * index
      place(lamp,x + Math.sin(heading) * d,y,z - Math.cos(heading) * d,0.019,0.068,0.068,heading)
    }
  },
  paceClock({ p: [x, y, z], heading }, part) {
    const needle = part('rod', 0xdd2319)
    return (time) => {
      const a = time * TAU / 60
      const s = Math.sin(a), c = Math.cos(a)
      const dx = -s * Math.sin(heading), dz = s * Math.cos(heading)
      rod(needle, x - dx * 0.139, y - c * 0.139, z - dz * 0.139,
        x + dx * 0.574, y + c * 0.574, z + dz * 0.574, 0.03)
    }
  },
  sheave({ p: [x, y, z], radius, travel }, part) {
    const spokes = Array.from({ length: 6 }, (_, j) => part('rod', j ? 0x696c6b : 0xe4a042))
    return (_, amount, eye, reduced) => {
      const angle = reduced ? 0 : -smooth(amount) * travel / radius
      for (let j = 0; j < spokes.length; j++) {
        const t = angle + j * TAU / spokes.length
        rod(spokes[j], x, y, z, x + radius * Math.cos(t), y + radius * Math.sin(t), z, 0.053)
      }
    }
  },
  manometer({ p: [x, y, z], heading }, part) {
    const needle = part('rod', 0xba3014)
    return (time, amount) => {
      const t = 1.79 - 3.64 * smooth(amount) + 0.017 * Math.sin(time * 6.2 + x)
      const side = 0.104 * Math.sin(t)
      rod(needle, x, y, z, x - side * Math.sin(heading), y + 0.104 * Math.cos(t), z + side * Math.cos(heading), 0.011)
    }
  },
  relay(e, part) {
    const [x, y, z] = e.p,
      cover = part('box', 0xfff4d2, true),
      base = part('box', 0x315449)
    const relay = { p: [x, y - 0.22, z] }
    return (time, amount, eye) => {
      place(base, x, y + 0.055, z, 0.51, 0.15, 0.51)
      place(cover, x, y - 0.068, z, 0.39, 0.1, 0.39)
      tint(cover, sensorPower(relay, eye, time))
    }
  },
  piano({ p: [x, y, z], phase }, part) {
    const keys = Array.from({ length: 48 }, () => part('box', 0xf0e5c8))
    return (time) => {
      const note = pianoNote(time, phase)
      for (let i = 0; i < keys.length; i++) {
        const press = note?.key === i ? 1 - smooth((note.age - 0.25) / 0.24) : 0
        place(keys[i], x, y - 0.011 * press, z + (i - 23.5) * 0.046, 0.34, 0.026, 0.042, 0, 0, -0.065 * press)
      }
    }
  },
  loosePaper({ p: [x, y, z], height }, part, r) {
    const sheets = Array.from({ length: r.int(5, 12) }, () => ({
      paper: part('box', r.pick([0xe8cea2, 0xdbc5a1, 0xe2ce92])),
      radius: r.range(0.6, 2.56),
      offset: r.next(),
      period: r.range(16, 35),
      angle: r.range(0, TAU),
      drift: r.range(0.22, 0.48),
    }))
    return (time) => {
      for (const { paper, radius, offset, period, angle, drift } of sheets) {
        const t = (offset + time / period) % 1
        const a = angle + time * drift
        const wobble = Math.sin(7.3 * time + angle)
        const rad = radius + 0.31 * Math.sin(time * 2.16 + offset)
        const size = smooth(Math.min(t, 1 - t) * 30)
        place(
          paper,
          x + rad * Math.cos(a),
          y + height * (1 - t) + 0.046 * wobble,
          z + rad * Math.sin(a),
          0.204 * size,
          0.003,
          0.294 * size,
          -a,
          0.77 * wobble,
          time * 1.31 + angle,
        )
      }
    }
  },
  balloon({ p: [x, y, z], tip: [u, v, w], colour }, part, r) {
    const ribbon = part('rod', 0xe8d3a1),
      knot = part('rod', 0x866942),
      skin = part('bulb', swatches[colour])
    const phase = r.range(0, TAU)
    const length = Math.hypot(u - x, v - y, w - z)
    return (time, amount, eye, reduced) => {
      const dx = x - eye.x,
        dz = z - eye.z
      const push = reduced ? 0 : clamp(1 - (dx * dx + dz * dz + (0.5 * (eye.y - v)) ** 2) / 4)
      const a = u + 0.19 * Math.sin(time * 1.71 + phase) + dx * push * 0.51
      const c = w + 0.14 * Math.cos(time * 1.07 + phase) + dz * push * 0.51
      const b = y + Math.sqrt(Math.max(0, length * length - (a - x) ** 2 - (c - z) ** 2))
      rod(ribbon, x, y, z, a, b, c, 0.015)
      place(knot, a, b, c, 0.053, 0.071, 0.053)
      place(skin, a, b + 0.279, c, 0.424, 0.583, 0.424, 0, 0.104 * Math.sin(time + phase))
    }
  },
  overseer({ p: [x, y, z], side }, part, r) {
    const casework = part('box', 0xcecab8),
      lens = part('box', 0x101617),
      diode = part('bulb', 0xff3927, true)
    const shift = r.range(0, TAU)
    return (time, amount, eye, reduced) => {
      const dx = eye.x - x,
        dz = eye.z - z,
        dy = eye.y - y
      const near = !reduced && Math.abs(dy) < 3.28 && dx * dx + dz * dz < 14 ** 2
      const a = near ? Math.atan2(dz, dx) : (side > 0 ? Math.PI : 0) + Math.sin(time * 0.46 + shift) * 1.25
      const pitch = near ? clamp(Math.atan2(dy, Math.hypot(dx, dz)), -1.12, 0.12) : -0.39
      const ex = Math.cos(a) * Math.cos(pitch),
        ey = Math.sin(pitch),
        ez = Math.sin(a) * Math.cos(pitch)
      place(casework, x, y, z, 0.52, 0.218, 0.231, a, 0, pitch)
      place(lens, x + ex * 0.294, y + ey * 0.294, z + ez * 0.294, 0.097, 0.145, 0.158, a, 0, pitch)
      place(
        diode,
        x + ex * 0.266 - 0.094 * Math.sin(a),
        y + ey * 0.266,
        z + ez * 0.266 + 0.094 * Math.cos(a),
        0.023,
        0.023,
        0.023,
      )
      tint(diode, near ? 1.4 : 0.018)
    }
  },
  pendulum({ p: [x, y, z], heading }, part) {
    const string = part('rod', 0xa6803d),
      weight = part('bulb', 0xd9a96b)
    return (time, amount) => {
      const a = 0.24 * Math.cos(time * Math.PI) + (amount - 0.5) * 0.17
      const end = 0.569 * Math.sin(a)
      const u = x - end * Math.sin(heading),
        v = y - 0.569 * Math.cos(a),
        w = z + end * Math.cos(heading)
      rod(string, x, y, z, u, v, w, 0.009)
      place(weight, u, v, w, 0.034, 0.114, 0.114, heading)
    }
  },
  grip({ p: [x, y, z], heading }, part, r) {
    const loop = part('ring', 0xeee5c9),
      strap = part('rod', 0x885341)
    const phase = r.range(0, TAU)
    return (time, amount, eye, reduced) => {
      const depart = clamp((amount - 0.19) / 0.62)
      const inertia = reduced ? 0 : -0.51 * Math.sin(depart * TAU)
      const arc = inertia + 0.061 * Math.sin(3.62 * time + phase)
      const u = x + 0.235 * Math.sin(arc) * Math.cos(heading),
        v = y - 0.235 * Math.cos(arc),
        w = z + 0.235 * Math.sin(arc) * Math.sin(heading)
      rod(strap, x, y, z, u, v, w, 0.022)
      place(loop, u, v - 0.063, w, 0.159, 0.15, 0.157, heading, 0, arc)
    }
  },
  foam({ p: [x, y, z] }, part, r) {
    const bubbles = Array.from({ length: 36 }, () => ({
      node: part('bulb', 0xe6ffff),
      a: r.range(0, TAU),
      t: r.next(),
      speed: r.range(0.87, 1.56),
    }))
    return (time) => {
      for (const e of bubbles) {
        const t = (time * e.speed + e.t) % 1
        const radius = 0.058 + t * 0.49,
          d = 0.057 * (1 - t * t)
        place(
          e.node,
          x + Math.cos(e.a) * radius,
          y + 4 * t * (1 - t) * 0.098,
          z + Math.sin(e.a) * radius,
          d,
          d * 0.63,
          d,
        )
      }
    }
  },
  transmission({ p: [x, y, z] }, part) {
    const beacon = part('bulb', 0xff2d11, true)
    return (time) => {
      place(beacon, x, y, z, 0.43, 0.42, 0.43)
      tint(beacon, 3.04 * antennaPower(time))
    }
  },
  ring({ p: [x, y, z] }, part) {
    const lamp = part('bulb', 0xff9b32, true)
    return (time) => {
      place(lamp, x, y, z, 0.17, 0.098, 0.17)
      tint(lamp, 0.035 + 1.91 * callLevel(time))
    }
  },
  marquee({ p: [x, y, z], radius }, part) {
    const lamps = Array.from({ length: 84 }, (_, i) => part('bulb', i % 3 ? 0xffd490 : 0xe1483b, true))
    return (time, amount) => {
      for (let i = 0; i < lamps.length; i++) {
        const a = (i * TAU) / lamps.length
        place(lamps[i], x + radius * Math.cos(a), y, z + radius * Math.sin(a), 0.214, 0.214, 0.214)
        tint(lamps[i], carouselPower(a, time, amount))
      }
    }
  },
}

export class Fixtures {
  constructor(data, surfaces, groups) {
    this.acts = []
    this.batches = new Map()
    const r = RNG.fromString(JSON.stringify([data.family, data.level, data.seed, 'fixtures']))
    for (const e of data.effects) {
      if (!Object.hasOwn(features, e.type)) continue
      const part = (form, hex, lit = false) => {
        const key = e.group + '/' + form + '/' + lit
        if (!this.batches.has(key)) this.batches.set(key, { form, lit, group: e.group, parts: [] })
        const batch = this.batches.get(key)
        const node = { colour: new Color(hex), batch, i: batch.parts.length }
        batch.parts.push(node)
        return node
      }
      this.acts.push({ perform: features[e.type](e, part, r), type: e.type })
    }
    for (const batch of this.batches.values()) {
      const { form, lit, group, parts } = batch
      const material = surfaces.material('fixtures/' + lit, [null, 0xffffff, 0.43, 0.12, 0.16, lit ? 3.6 : 0])
      const mesh = (batch.mesh = new InstancedMesh(forms[form](), material, parts.length))
      for (const { i, colour } of parts) mesh.setColorAt(i, colour)
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      groups[group].add(mesh)
    }
  }
  update(time, amount, eye, reduced = false, steady = false) {
    for (const { perform, type } of this.acts)
      perform(
        (reduced && type !== 'relay') || (steady && (type === 'transmission' || type === 'marquee'))
          ? 0
          : time,
        amount,
        eye,
        reduced,
      )
    for (const { mesh } of this.batches.values()) mesh.instanceMatrix.needsUpdate = true
  }
}
