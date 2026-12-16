import { describe, expect, it } from 'vitest'
import { Group, MeshBasicMaterial, Matrix4, Vector3, Vector4 } from 'three'
import { generate } from '../generate.js'
import { Space, HUNTER } from '../space.js'
import { Hunter } from '../hunter.js'
import { Fixtures } from '../render/fixtures.js'
import { Footprints } from '../render/surface.js'
import { sensorPower, aimSpot } from '../render/lamps.js'
import { displayed } from '../render/signs.js'
import { pianoNote } from '../piano.js'
import { callLevel } from '../signals.js'

const fixtureSet = (data) => {
  const groups = Array.from({ length: data.motions.length + 1 }, () => new Group())
  const mat = new MeshBasicMaterial()
  const parts = new Fixtures(data, { material: () => mat }, groups)
  const meshes = [...parts.batches.values()].map((b) => b.mesh)
  return {
    parts,
    meshes,
    dispose() {
      for (const mesh of meshes) {
        mesh.dispose()
        mesh.geometry.dispose()
      }
      mat.dispose()
    },
  }
}

describe('Environmental cues', () => {
  it('keeps a payphone ring in phase across a reload and includes the silence between calls', () => {
    expect(callLevel(2.13)).toBeCloseTo(1)
    expect(callLevel(2.62)).toBe(0)
    expect(callLevel(3.02)).toBeCloseTo(1)
    expect(callLevel(2.13 + 15.71)).toBeCloseTo(1)
    expect(callLevel(10.5)).toBe(0)
  })
  it('depresses the actual piano key on the same tick as the note and releases it during rests', () => {
    const data = generate('hotel', '0')
    const { phase } = data.effects.find((e) => e.type === 'piano')
    const { parts, meshes, dispose } = fixtureSet(data)
    const keys = meshes.find((m) => m.count === 48),
      matrix = new Matrix4()
    const time = 26 - phase + 0.09
    const note = pianoNote(time, phase)
    expect(note.frequency).toBeCloseTo(261.6256, 2)
    parts.update(time, 0, new Vector3())
    keys.getMatrixAt(note.key, matrix)
    const pressed = matrix.elements[13]
    expect(pianoNote(time + 12, phase)).toBeNull()
    parts.update(time + 12, 0, new Vector3())
    keys.getMatrixAt(note.key, matrix)
    expect(matrix.elements[13] - pressed).toBeCloseTo(0.011, 4)
    dispose()
  })
  it('keeps separate impact heights and discards the oldest wake', () => {
    const waves = new Footprints(),
      basin = { depth: (p) => (p.x === 0 ? 0 : 0.53) }
    waves.disturb(basin, new Vector3(), 2)
    expect(waves.cursor).toBe(0)
    for (let i = 0; i <= waves.contacts.length; i++) waves.disturb(basin, new Vector3(1, 4 * i, 1), i)
    expect(waves.contacts[1].y).toBeCloseTo(4.53)
    expect(waves.contacts[0].w).toBe(waves.contacts.length)
    expect(waves.contacts[0].y).toBeGreaterThan(waves.contacts[1].y)
  })
  it('distinguishes the landing above and retains the last occupied stair after departure', () => {
    const low = { p: [0, 2.51, 0] },
      high = { p: [0, 6.21, 0] }
    const eye = new Vector3(0, 1.66, 0)
    expect(sensorPower(low, eye, 40)).toBe(1)
    expect(sensorPower(high, eye, 40)).toBeCloseTo(0.14)
    eye.y += 3.7
    expect(sensorPower(low, eye, 43)).toBe(1)
    expect(sensorPower(low, eye, 46)).toBeCloseTo(0.14)
    expect(sensorPower(high, eye, 46)).toBe(1)
    expect(sensorPower(low, eye, 1)).toBeCloseTo(0.14)
  })
  it('pans a narrow beam across the stage and follows the revolve', () => {
    const v = aimSpot(new Vector4(), 4, 0, 0)
    expect(v.z).toBe(4)
    expect(v.w).toBeLessThan(0.2)
    expect(aimSpot(new Vector4(), 4, 4, 0).x).toBeGreaterThan(v.x)
    expect(aimSpot(new Vector4(), 4, 0, 1).y).toBeGreaterThan(v.y)
  })
  it.each(['0', '16', 'long-haul'])(
    'announces exactly the physically open gate · %s',
    (seed) => {
      const data = generate('terminal', seed),
        space = new Space(data)
      const panels = data.effects.filter((e) => e.messages)
      expect(panels).toHaveLength(4)
      for (const amount of [0, 0.5, 1, 0.19, 0]) {
        space.set(amount)
        if (amount === 0 || amount === 1) {
          const open = data.gatePairs.filter((g) => space.valid(g.p))
          expect(open).toHaveLength(1)
          const name = 'GATE  ' + open[0].number
          for (const panel of panels) {
            const sign = displayed(panel, amount)
            expect(sign.sub.includes('OPEN')).toBe(sign.name === name)
            if (sign.name !== name) expect(sign.sub).toContain('USE GATE ' + open[0].number)
          }
        } else for (const panel of panels) expect(displayed(panel, amount).sub).toBe('REASSIGNING')
      }
      space.dispose()
    },
    20000,
  )
  it('waits for a new entry if the floor of a hidden encounter has moved', () => {
    const actor = Object.assign(Object.create(Hunter.prototype), {
      space: { valid: () => false },
      player: { pos: new Vector3(0, 0, 18) },
      pos: new Vector3(),
      route: [new Vector3()],
      height: HUNTER.height,
      agent: HUNTER,
      next: 0.34,
      delayed: true,
    })
    const cycle = { moving: true }
    expect(actor.tick(0.05, { cycle })).toBe(false)
    expect(actor.delayed).toBe(true)
    cycle.moving = false
    expect(actor.tick(0.05, { cycle })).toBe(false)
    expect(actor.pos).toBeNull()
    expect(actor.route).toEqual([])
    expect(actor.next).toBe(0)
  })
  it.each([
    ['playplace', 'balloon'],
    ['showroom', 'overseer'],
    ['house', 'pendulum'],
    ['funhouse', 'marquee'],
    ['train', 'grip'],
    ['poolrooms', 'foam'],
    ['babel', 'loosePaper'],
    ['suburb', 'transmission'],
    ['stairwell', 'relay'],
    ['nightlot', 'ring'],
  ])(
    'uses finite local matrices on both strokes of %s',
    (family, type) => {
      const data = generate(family, '0')
      expect(data.effects.some((e) => e.type === type)).toBe(true)
      const { parts, meshes, dispose } = fixtureSet(data)
      expect(meshes.length).toBeGreaterThan(0)
      for (const amount of [0, 0.34, 1, 0.89, 0.21]) {
        const eye = new Vector3(...data.spawn.p)
        parts.update(10.6 + amount * 4, amount, eye)
        for (const m of meshes) {
          expect(m.instanceMatrix.array.every(Number.isFinite)).toBe(true)
          expect(m.instanceColor.array.every(Number.isFinite)).toBe(true)
        }
      }
      dispose()
    },
    20000,
  )
})
