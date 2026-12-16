import { Controller } from '../player/Controller.js'
import { EYE_H, EXPLORER_WALK } from '../core/constants.js'
import { PLAYER } from './space.js'
import { clamp } from './shape.js'

export class Explorer extends Controller {
  place({ p, yaw, pitch = 0, low = false }) {
    this.teleport(p, yaw)
    this.pitch = pitch
    this.low = low
    this.height = low ? PLAYER.low : PLAYER.height
    this.eye = this.height - 0.114
    this.touchLow = false
    this.sliding = false
    // The title and inspector may hold this pose indefinitely. A zero
    // time step cannot ease out the final stride from the previous room.
    this.headbob.reset()
    this.resetInput()
    this.applyFrame(0)
  }
  step(dt, space) {
    const k = this.keys,
      p = this.pos
    const wantLow = k.has('KeyC') || k.has('ControlLeft') || this.touchLow
    this.low = wantLow || (this.low && space.blocked(p, PLAYER.height))
    this.height = this.low ? PLAYER.low : PLAYER.height
    const f =
      Number(k.has('KeyW') || k.has('ArrowUp')) - Number(k.has('KeyS') || k.has('ArrowDown')) + this.move.z
    const r =
      Number(k.has('KeyD') || k.has('ArrowRight')) -
      Number(k.has('KeyA') || k.has('ArrowLeft')) +
      this.move.x
    this.sprinting =
      !this.low &&
      (k.has('ShiftLeft') || k.has('ShiftRight') || this.sprintTouch) &&
      this.state.stamina > 0.04 &&
      Math.hypot(f, r) > 0.02
    this.state.stamina = clamp(this.state.stamina + (this.sprinting ? -1 / 6 : 1 / 9) * dt)
    const speed = this.low ? 1.72 : this.sprinting ? 5.35 : EXPLORER_WALK
    const t = (speed * this.speedMul) / Math.max(1, Math.hypot(f, r))
    const sin = Math.sin(this.yaw),
      cos = Math.cos(this.yaw)
    const alpha = 1 - Math.exp(-19 * dt)
    this.vel.x += ((r * cos - f * sin) * t - this.vel.x) * alpha
    this.vel.z += ((-r * sin - f * cos) * t - this.vel.z) * alpha
    const x = p.x,
      z = p.z
    space.move(p, this.vel.x * dt, this.vel.z * dt, this.height, PLAYER, !!space.data.fall)
    if (space.data.belts) {
      const belt = beltVelocity(space, p)
      if (belt) space.move(p, belt[0] * dt, belt[1] * dt, this.height)
    }
    if (space.data.slides) this.sliding = rideSlide(this, space, dt, f)
    this.speed = Math.hypot(x - p.x, z - p.z) / dt
    const g = space.footing(p, PLAYER, 1.5)
    if (p.y > g + 0.025) {
      this.vy = Math.max(-25, this.vy - 19.62 * dt)
      p.y += dt * this.vy
      this.grounded = false
    }
    if (p.y <= g + 0.025) {
      p.y = g
      if (!this.grounded && this.vy < -2.8) this.onLand?.(-this.vy)
      this.vy = 0
      this.grounded = true
    }
    const h = this.height - 0.114
    // Drop the eye before entering a low aperture. Smooth only the rise.
    this.eye = this.eye > h ? h : this.eye + (h - this.eye) * (1 - Math.exp(-12 * dt))
  }
  applyFrame(dt) {
    super.applyFrame(dt)
    this.camera.position.y += this.eye - EYE_H
  }
}

function rideSlide(player, space, dt, forward) {
  if (!player.low || forward < -0.3) return false
  const p = player.pos
  for (const path of space.data.slides) {
    const index = Math.round(((p.z - path[0][2]) / (path.at(-1)[2] - path[0][2])) * (path.length - 1))
    if (index < 1 || index >= path.length - 1) continue
    const [x, y] = path[index]
    if (Math.abs(p.y - y) > 0.42 || Math.abs(p.x - x) > 0.99) continue
    const q = path[index + 1]
    const tx = q[0] - p.x,
      tz = q[2] - p.z
    const t = Math.min(1, (dt * 5.6) / Math.max(0.01, Math.hypot(tx, tz)))
    space.move(p, tx * t, tz * t, player.height)
    return true
  }
  return false
}

// Walkways reverse with the routing signal. Sample the sloping centreline
// in metres so a traveller on the reclaim floor below is never carried.
export function beltVelocity(space, p) {
  for (const belt of space.data.belts) {
    for (let i = 1; i < belt.length; i++) {
      const [x, y, z] = belt[i - 1],
        [u, v, w] = belt[i]
      const t = (p.z - z) / (w - z)
      if (
        t < 0 ||
        t > 1 ||
        Math.abs(p.y - y - (v - y) * t) > 0.12 ||
        Math.abs(p.x - x - (u - x) * t) > 1.56
      )
        continue
      const travel = ((1 - 2 * space.amount) * 0.97) / Math.hypot(u - x, v - y, w - z)
      return [(u - x) * travel, (w - z) * travel]
    }
  }
}
