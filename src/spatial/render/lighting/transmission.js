import {
  Color,
  HalfFloatType,
  Matrix4,
  PerspectiveCamera,
  RedFormat,
  UnsignedByteType,
  Vector3,
  Vector4,
  WebGLRenderTarget,
} from 'three'
import { coverageLayer } from './depth.js'
import { cloudGLSL, skyGLSL } from './sky.js'
import { Stage, imageTarget } from './pass.js'

export const transmissionLayer = 4

// Copy opaque radiance and view depth, so the front interface can write
// its own depth and normals without sampling the active framebuffer.
// Encoding in world units in FP16 keeps a metre of shallow water legible.
// The temporal camera also asks which moving piece stood behind the glass.
const copy = /* glsl */ `
precision highp float;
in vec2 vUv;
layout(location=0) out vec4 snapshot;
layout(location=1) out float piece;
uniform highp sampler2D picture,depthMap,movers;
uniform mat4 invProjection,eyeToWorld;
uniform vec3 horizon,sky,haze,sun,sunDir;
${cloudGLSL}
${skyGLSL}
void main(){
  float z=textureLod(depthMap,vUv,0.).r;
  vec4 v=invProjection*vec4(vUv*2.-1.,z*2.-1.,1.);
  vec3 radiance=textureLod(picture,vUv,0.).rgb;
  if(z>=.999999)radiance=outside(eyeToWorld[3].xyz,mat3(eyeToWorld)*normalize(v.xyz));
  snapshot=vec4(radiance,max(.0,-v.z/v.w));
  piece=texelFetch(movers,ivec2(gl_FragCoord.xy),0).a;
}`

export function transmissionUniforms(climate, profile) {
  return {
    behind: { value: null },
    reflectedScene: { value: null },
    reflectedClip: { value: new Matrix4() },
    waterPlane: { value: new Vector4(-1e4, 0, 0, 0) },
    opticalQuality: { value: 0 },
    backgroundTop: { value: new Color(climate.sky) },
    backgroundHorizon: { value: new Color(climate.horizon ?? climate.fog) },
    backgroundHaze: { value: new Color(climate.fog) },
    hazeDensity: { value: profile.air[2] },
  }
}

export class Transmission {
  constructor(camera, buffer, common) {
    this.buffer = buffer
    this.common = common
    this.frame = imageTarget(true, 2)
    this.frame.textures[1].format = RedFormat
    this.frame.textures[1].type = UnsignedByteType
    this.copy = new Stage(copy, {
      picture: buffer.texture,
      depthMap: buffer.depthTexture,
      movers: buffer.textures[3],
      invProjection: camera.projectionMatrixInverse,
      eyeToWorld: camera.matrixWorld,
      sky: common.backgroundTop.value,
      haze: common.backgroundHaze.value,
      horizon: common.backgroundHorizon.value,
      sun: common.sun.value,
      sunDir: common.sunDir.value,
    })
    this.copy.u.weather = common.weather
    this.copy.u.weatherTime = common.weatherTime
  }
  resize(w, h) {
    this.frame.setSize(w, h)
  }
  draw(renderer, scene, camera) {
    this.copy.run(renderer, this.frame)
    const mask = camera.layers.mask,
      clear = renderer.autoClear
    this.common.behind.value = this.frame.texture
    camera.layers.set(transmissionLayer)
    renderer.autoClear = false
    try {
      renderer.setRenderTarget(this.buffer)
      renderer.render(scene, camera)
    } finally {
      this.common.behind.value = null
      camera.layers.mask = mask
      renderer.autoClear = clear
    }
  }
  dispose() {
    this.frame.dispose()
    this.copy.dispose()
  }
}

// Select one coherent patch of water for an actual reflected view.
// Different basins may overlap in plan. Their animated vertical offset
// and camera height therefore participate in the score. Never flatten a
// cascade or vertical pipe to obtain a reflection.
export function waterPatches(batches) {
  const result = []
  for (const { mat, group, position: v } of batches) {
    if (mat !== 'poolwater' && mat !== 'water') continue
    for (let i = 0; i < v.length; i += 9) {
      const ax = v[i + 3] - v[i],
        az = v[i + 5] - v[i + 2],
        bx = v[i + 6] - v[i],
        bz = v[i + 8] - v[i + 2]
      const area = Math.abs(ax * bz - az * bx)
      if (area < 0.1 || Math.max(Math.abs(v[i + 4] - v[i + 1]), Math.abs(v[i + 7] - v[i + 1])) > 0.63)
        continue
      const x = (v[i] + v[i + 3] + v[i + 6]) / 3,
        z = (v[i + 2] + v[i + 5] + v[i + 8]) / 3
      const y = (v[i + 1] + v[i + 4] + v[i + 7]) / 3
      result.push({ x, y, z, group, radius: Math.sqrt(area * 0.51) })
    }
  }
  return result
}

export function choosePlane(patches, transforms, p, facing, last) {
  let height = null,
    score = Infinity
  for (const patch of patches) {
    const { x, y, z, group, radius } = patch
    const dy = p.y - y - (transforms[group]?.elements[13] ?? 0)
    if (dy <= 0.013 || dy > 24) continue
    const d = Math.hypot(p.x - x, p.z - z)
    const behind = facing.x * (p.x - x) + facing.z * (p.z - z) + facing.y * dy
    const range = Math.max(0, d - radius)
    const level = p.y - dy
    const rank =
      range + 0.77 * dy + 0.86 * Math.max(0, behind - radius) + (Math.abs(level - last) > 0.19 ? 0.77 : 0)
    if (rank < score) {
      score = rank
      height = level
    }
  }
  return score < 35 ? height : null
}

export class WaterView {
  constructor(patches, space, hdr, common) {
    this.patches = patches
    this.transforms = space.transforms
    this.common = common
    this.camera = new PerspectiveCamera()
    this.camera.layers.enable(coverageLayer)
    this.look = new Vector3()
    this.target = new WebGLRenderTarget(1, 1, hdr ? { type: HalfFloatType } : {})
  }
  resize(w, h) {
    this.width = w
    this.height = h
  }
  draw(renderer, scene, eye, scale) {
    const u = this.common,
      plane = u.waterPlane.value
    const mirror = this.target
    u.reflectedScene.value = null
    plane.y = 0
    if (!scale) {
      mirror.setSize(1, 1)
      return
    }
    const camera = this.camera,
      dir = eye.getWorldDirection(this.look)
    const y = choosePlane(this.patches, this.transforms, eye.position, dir, plane.x)
    if (y === null) return
    mirror.setSize(Math.ceil(this.width * scale), Math.ceil(this.height * scale))
    camera.projectionMatrix.copy(eye.projectionMatrix)
    camera.projectionMatrixInverse.copy(eye.projectionMatrixInverse)
    camera.position.copy(eye.position)
    camera.position.y = 2 * y - eye.position.y
    dir.y *= -1
    camera.up.set(0, 1, 0).applyQuaternion(eye.quaternion)
    camera.up.y *= -1
    camera.lookAt(dir.add(camera.position))
    camera.updateMatrixWorld()
    u.reflectedClip.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    plane.set(y, 0, 1, 0)
    const previous = renderer.getRenderTarget()
    try {
      renderer.setRenderTarget(mirror)
      renderer.render(scene, camera)
    } finally {
      renderer.setRenderTarget(previous)
      plane.set(y, 1, 0, 0)
    }
    u.reflectedScene.value = mirror.texture
  }
  dispose() {
    this.target.dispose()
  }
}
