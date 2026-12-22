import {
  Box3,
  Frustum,
  HalfFloatType,
  Matrix4,
  PerspectiveCamera,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import { coverageLayer } from './lighting/depth.js'

export function mirrorUniforms() {
  return {
    mirrorA: { value: null },
    mirrorB: { value: null },
    clipWall: { value: new Vector2() },
    clipA: { value: new Matrix4() },
    clipB: { value: new Matrix4() },
  }
}

// Partition the sculpted mirror meshes into conservative short runs,
// rather than assuming both hall-length planes fill the viewport.
export function mirrorBounds(batches) {
  const sides = [new Map(), new Map()]
  const vertex = new Vector3()
  for (const { mat, position } of batches) {
    if (mat !== 'mirror') continue
    for (let i = 0; i < position.length; i += 9) {
      const side = sides[position[i] < 0 ? 0 : 1]
      const section = Math.floor(position[i + 2] / 3)
      if (!side.has(section)) side.set(section, new Box3())
      const bounds = side.get(section)
      for (let k = 0; k < 9; k += 3) bounds.expandByPoint(vertex.fromArray(position, i + k))
    }
  }
  return sides.map((s) => Array.from(s.values()))
}

const corner = new Vector4()
export function mirrorArea(boxes, frustum, clip, target) {
  let x0 = 1,
    x1 = 0,
    y0 = 1,
    y1 = 0
  const { width: w, height: h } = target
  const full = () => target.scissor.set(0, 0, w, h)
  for (const box of boxes) {
    if (!frustum.intersectsBox(box)) continue
    const { min: a, max: b } = box
    for (let i = 0; i < 8; i++) {
      corner.set(i & 1 ? a.x : b.x, i & 2 ? a.y : b.y, i & 4 ? a.z : b.z, 1).applyMatrix4(clip)
      // Straddling the eye plane is rare. Keep this case conservative.
      if (corner.w < 0.015) return full()
      const x = 0.5 + (0.5 * corner.x) / corner.w,
        y = 0.5 + (0.5 * corner.y) / corner.w
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  }
  if (x0 > x1 || y0 > y1) return null
  // The normals of the convex panes can bend the UVs by .144. Include
  // the distortion guard band and two bilinear texels at either end.
  const x = Math.max(0, Math.floor((x0 - 0.144) * w) - 2)
  const y = Math.max(0, Math.floor((y0 - 0.144) * h) - 2)
  const right = Math.min(w, Math.ceil((x1 + 0.144) * w) + 2)
  const top = Math.min(h, Math.ceil((y1 + 0.144) * h) + 2)
  return target.scissor.set(x, y, Math.max(1, right - x), Math.max(1, top - y))
}

// Rendered only for a hall with opposed mirrors. Reflect the viewpoint,
// sightline and up vector, then clip the side behind each pane in world
// space. Mirrors are on a separate camera layer to prevent recursion.
export class Mirrors {
  constructor(planes, hdr, uniforms, batches) {
    this.sections = mirrorBounds(batches)
    this.frustum = new Frustum()
    this.worldToClip = new Matrix4()
    this.forward = new Vector3()
    this.scale = 0.52
    this.uniforms = uniforms
    this.planes = planes
    this.camera = new PerspectiveCamera()
    this.camera.layers.enable(coverageLayer)
    this.targets = planes.map(() => new WebGLRenderTarget(1, 1, hdr ? { type: HalfFloatType } : {}))
  }
  resize(w, h, scale = this.scale) {
    this.scale = scale
    for (const t of this.targets) t.setSize(Math.ceil(w * scale), Math.ceil(h * scale))
  }
  draw(renderer, scene, eye) {
    const camera = this.camera,
      u = this.uniforms
    eye.updateMatrixWorld()
    this.frustum.setFromProjectionMatrix(
      this.worldToClip.multiplyMatrices(eye.projectionMatrix, eye.matrixWorldInverse),
    )
    this.draws = 0
    camera.projectionMatrix.copy(eye.projectionMatrix)
    camera.projectionMatrixInverse.copy(eye.projectionMatrixInverse)
    u.mirrorA.value = null
    u.mirrorB.value = null
    for (const [i, x] of this.planes.entries()) {
      camera.position.copy(eye.position)
      camera.position.x = 2 * x - eye.position.x
      const forward = eye.getWorldDirection(this.forward)
      forward.x *= -1
      camera.up.set(0, 1, 0).applyQuaternion(eye.quaternion)
      camera.up.x *= -1
      camera.lookAt(forward.add(camera.position))
      camera.updateMatrixWorld()
      const matrix = i === 0 ? u.clipA.value : u.clipB.value
      matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      const target = this.targets[i]
      if (!mirrorArea(this.sections[i], this.frustum, matrix, target)) continue
      target.scissorTest = true
      this.draws++
      u.clipWall.value.set(x, -Math.sign(x))
      renderer.setRenderTarget(this.targets[i])
      renderer.render(scene, camera)
    }
    renderer.setRenderTarget(null)
    u.clipWall.value.set(0, 0)
    u.mirrorA.value = this.targets[0].texture
    u.mirrorB.value = this.targets[1].texture
  }
  dispose() {
    for (const t of this.targets) t.dispose()
  }
}
