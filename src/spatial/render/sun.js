import {
  DepthTexture,
  Matrix4,
  OrthographicCamera,
  RedFormat,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'

// A single depth sampler covers the handrail beside the player, the
// neighbouring storeys and the whole skyline. Reserve the left 2/3 of
// the atlas for the near field and split the remaining strip vertically.
const extent = [24, 84, 288]
const baseSize = { off: 640, low: 896, medium: 1280, high: 1920, ultra: 3072, cinematic: 4096 }

export function sunUniforms() {
  return {
    sunMap: { value: null },
    sunTexel: { value: 0 },
    sunClip: { value: extent.map(() => new Matrix4()) },
    sunTile: { value: extent.map(() => new Vector4()) },
  }
}

export function sunLayout(tier, limit) {
  const size = 2 * Math.floor(Math.min(baseSize[tier] ?? baseSize.high, limit / 1.5) * 0.5)
  return {
    width: size * 1.5,
    height: size,
    tiles: extent.map((span, i) => ({
      x: i === 0 ? 0 : size,
      y: i === 2 ? size / 2 : 0,
      w: i === 0 ? size : size / 2,
      span,
    })),
  }
}

export class Sun {
  constructor(common, quality, maxSize) {
    this.maxSize = maxSize
    this.common = common
    this.target = new WebGLRenderTarget(1, 1, { depthTexture: new DepthTexture(1, 1), format: RedFormat })
    this.target.scissorTest = true
    common.sunMap.value = this.target.depthTexture
    this.levels = extent.map((span) => {
      const camera = new OrthographicCamera(-span / 2, span / 2, span / 2, -span / 2, 0.5, 456.5)
      camera.layers.set(1)
      camera.position.copy(common.sunDir.value)
      camera.lookAt(0, 0, 0)
      camera.updateMatrixWorld()
      // Orthogonal basis in world space for actual texel snapping.
      const axisX = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
      const axisY = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
      return { camera, axisX, axisY, centre: new Vector3(), previous: -1, span }
    })
    this.quality(quality)
  }
  quality(name) {
    const { width, height, tiles } = sunLayout(name, this.maxSize)
    if (this.target.height === height) return
    this.target.setSize(width, height)
    this.common.sunTexel.value = 1 / height
    for (const [i, t] of tiles.entries()) {
      this.common.sunTile.value[i].set(t.x, t.y, t.w, t.span / t.w)
      this.levels[i].previous = -1
    }
  }
  update(renderer, scene, eye, material, amount) {
    const previous = renderer.getRenderTarget(),
      old = scene.overrideMaterial
    const u = this.common,
      target = this.target
    const direction = u.sunDir.value
    for (const [i, level] of this.levels.entries()) {
      const { camera, axisX, axisY, centre, span } = level
      // Do not let a moving bridge wait until the end of its journey.
      // On the two distant cascades intermittent refresh is sufficient.
      const settled = amount === 1 || amount === 0
      const phase = settled ? amount : Math.floor(amount * (i === 1 ? 24 : 6))
      const stamp = settled ? amount : i === 0 ? amount : phase + 2
      if (level.previous === stamp && centre.distanceToSquared(eye.position) < (0.116 * span) ** 2) continue
      const { x, y, z: w, w: step } = u.sunTile.value[i]
      const p = eye.position
      centre
        .copy(direction)
        .multiplyScalar(p.dot(direction))
        .addScaledVector(axisX, step * Math.round(p.dot(axisX) / step))
        .addScaledVector(axisY, step * Math.round(p.dot(axisY) / step))
      camera.position.copy(centre).addScaledVector(direction, 228.5)
      camera.updateMatrixWorld()
      u.sunClip.value[i].multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      target.scissor.set(x, y, w, w)
      target.viewport.copy(target.scissor)
      scene.overrideMaterial = material
      renderer.setRenderTarget(target)
      renderer.render(scene, camera)
      level.previous = stamp
    }
    scene.overrideMaterial = old
    renderer.setRenderTarget(previous)
  }
  dispose() {
    this.target.dispose()
  }
}
