import { clamp } from './shape.js'

export class Cycle {
  constructor(space) {
    this.space = space
    this.spec = space.data.cycle
    this.time = 0
    this.target = this.spec.initial
    this.origin = this.target
    this.retryIn = 0
    this.wait = this.spec.period / 2
    this.held = false
    this.actions = []
    this.weight = space.data.motions.findIndex((m) => m.weight) + 1
  }
  get moving() {
    return this.target !== this.space.amount
  }
  get warning() {
    return !this.moving && this.wait <= this.spec.warning
  }
  request() {
    if (this.moving) return false
    this.wait = 0
    this.actions.push(this.time)
    if (this.actions.length > 32) this.actions.shift()
    return true
  }
  // A hydraulic gate must not strand a player who entered before the
  // warning. Hold the *whole pair* open, not just the nearest grille.
  unsafe(occupants) {
    if (this.target !== 1) return false
    for (const route of this.space.data.refuges ?? []) {
      for (const { pos: p } of occupants)
        if (
          route.some(([x, y, z, r]) => Math.abs(y - p.y) < 1.8 && (x - p.x) ** 2 + (z - p.z) ** 2 < r * r)
        )
          return true
    }
    return false
  }
  tick(dt, occupants) {
    this.time += dt
    if (this.retryIn > 0) {
      this.retryIn = Math.max(0, this.retryIn - dt)
      if (this.retryIn > 0) return
    }
    if (!this.moving) {
      if (this.weight && occupants.length && this.wait > this.spec.warning) {
        this.space.support(occupants[0].pos, 0.035, 0.06)
        if (this.space.supportGroup === this.weight) this.wait = this.spec.warning
      }
      this.wait -= dt
      if (this.wait > 0) return
      this.origin = this.target
      this.target = 1 - this.target
    }
    const next = clamp(this.space.amount + (this.target === 1 ? dt : -dt) / this.spec.travel)
    this.held = this.unsafe(occupants) || !this.space.advance(next, occupants)
    if (this.held) {
      // On contact, retreat to the last *settled* stop. If the return is
      // obstructed too, wait for a release. Reversing direction on every
      // collision makes a pivot chatter at the end of a player's capsule.
      if (this.space.amount > 0 && this.space.amount < 1) {
        this.target = this.origin
        this.retryIn = 0.42
      } else {
        this.target = this.space.amount
        this.wait = Math.min(2, this.spec.warning)
      }
    } else if (!this.moving) this.wait = this.spec.period / 2
  }
  label() {
    if (this.held) return this.moving ? 'Passage occupied · step clear' : 'Passage occupied'
    if (this.warning) return this.spec.names[1 - this.target] + ' · ' + Math.ceil(this.wait) + ' s'
    return this.spec.names[this.target] + (this.moving ? ' …' : '')
  }
}
