import { Color, DynamicDrawUsage, InstancedMesh, Matrix4, SphereGeometry } from 'three'
import { RNG } from '../../world/core/rng.js'

// Low-mass decoration, kept out of the support mesh. The player displaces
// each nearby ball. A damped spring models the pressure of its neighbours.
export class BallPool {
  constructor({ p, width, depth, count }, material) {
    const random = RNG.fromString('ball pit/' + p)
    this.mesh = new InstancedMesh(new SphereGeometry(0.124, 9, 6), material, count)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.matrix = new Matrix4()
    const sites = Array.from({ length: count }, () => [random.range(0, width), random.range(0, depth)])
    // Relax an initially random packing. Do this once at creation, never
    // in the frame loop. Neighbouring pits get independent irregular piles.
    for (let pass = 0; pass < 9; pass++) {
      for (let i = 0; i < count; i++)
        for (let j = i + 1; j < count; j++) {
          const a = sites[i],
            d = sites[j],
            dx = a[0] - d[0],
            dz = a[1] - d[1]
          const sq = dx * dx + dz * dz
          if (sq >= 0.0625) continue
          const push = (0.25 / Math.max(0.001, Math.sqrt(sq)) - 1) * 0.48
          a[0] += dx * push
          a[1] += dz * push
          d[0] -= dx * push
          d[1] -= dz * push
        }
    }
    this.balls = sites.map(([u, v], i) => {
      const x = p[0] - width / 2 + u,
        z = p[2] - depth / 2 + v
      const y = p[1] + random.range(0.007, 0.14)
      this.mesh.setColorAt(i, new Color(random.pick([0xeab321, 0x962636, 0x408571, 0x264ea1, 0xfaf0c6])))
      this.mesh.setMatrixAt(i, this.matrix.makeTranslation(x, y, z))
      return { x, y, z, u: 0, v: 0, dx: 0, dz: 0 }
    })
  }
  update(pos, dt) {
    let changed = false
    for (let i = 0; i < this.balls.length; i++) {
      const ball = this.balls[i]
      const x = ball.x + ball.dx - pos.x,
        z = ball.z + ball.dz - pos.z
      const sq = x * x + z * z
      const pressed = sq < 0.36 && Math.abs(pos.y - ball.y) < 0.62
      if (
        !pressed &&
        Math.abs(ball.dx) + Math.abs(ball.dz) < 0.002 &&
        Math.abs(ball.u) + Math.abs(ball.v) < 0.01
      )
        continue
      changed = true
      const force = pressed ? (66 * (1 - Math.sqrt(sq) / 0.6)) / Math.max(0.01, Math.sqrt(sq)) : 0
      const drag = Math.exp(-5 * dt)
      ball.u = (ball.u + (force * x - ball.dx * 6.5) * dt) * drag
      ball.v = (ball.v + (force * z - ball.dz * 6.5) * dt) * drag
      ball.dx += ball.u * dt
      ball.dz += ball.v * dt
      const y = ball.y + Math.min(0.23, Math.hypot(ball.u, ball.v) * 0.075)
      this.mesh.setMatrixAt(i, this.matrix.makeTranslation(ball.x + ball.dx, y, ball.z + ball.dz))
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true
  }
}
