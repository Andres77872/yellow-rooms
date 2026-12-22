import { GLSL3, HalfFloatType, RawShaderMaterial, UnsignedByteType, WebGLRenderTarget } from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { FS_VERT, SAMPLER_PRECISION } from '../../../render/shaders/common.js'

export const uniforms = (values) =>
  Object.fromEntries(Object.entries(values).map(([k, value]) => [k, { value }]))
export function imageTarget(hdr = false, count = 1) {
  return new WebGLRenderTarget(1, 1, {
    type: hdr ? HalfFloatType : UnsignedByteType,
    depthBuffer: false,
    count,
  })
}

// Draw one object over a finished frame.
export function overlay(renderer, object, camera, target) {
  const clear = renderer.autoClear
  renderer.autoClear = false
  try {
    renderer.setRenderTarget(target)
    renderer.render(object, camera)
  } finally {
    renderer.autoClear = clear
  }
}

export class Stage {
  constructor(source, parameters) {
    this.u = uniforms(parameters)
    this.quad = new FullScreenQuad(
      new RawShaderMaterial({
        glslVersion: GLSL3,
        vertexShader: FS_VERT,
        fragmentShader: SAMPLER_PRECISION + source,
        uniforms: this.u,
        depthTest: false,
        depthWrite: false,
      }),
    )
  }
  run(renderer, target) {
    renderer.setRenderTarget(target)
    this.quad.render(renderer)
  }
  dispose() {
    this.quad.material.dispose()
    this.quad.dispose()
  }
}
