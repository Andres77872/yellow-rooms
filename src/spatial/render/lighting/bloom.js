import { Vector2 } from 'three'
import { BLOOM_PREFILTER_FRAG, BLOOM_BLUR_FRAG } from '../../../render/shaders/bloom.js'
import { imageTarget, Stage } from './pass.js'

// Glare originates at actual visible panels and specular highlights.
// There are no additive billboards around a lamp hidden behind a wall.
export class Bloom {
  constructor(hdr, buffer) {
    this.pre = imageTarget(hdr)
    this.bands = [2, 6, 16].map((scale) => ({ scale, blur: imageTarget(hdr), done: imageTarget(hdr) }))
    this.extract = new Stage(BLOOM_PREFILTER_FRAG, {
      tLit: buffer.texture,
      tMaterial: buffer.textures[2],
      tDepth: buffer.depthTexture,
      uThreshold: 0.83,
      uKnee: 0.32,
      uSurface: 0.6,
      uClamp: 6,
    })
    this.filter = new Stage(BLOOM_BLUR_FRAG, { tInput: null, uDir: new Vector2() })
  }
  resize(w, h) {
    this.pre.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    for (const { scale, blur, done } of this.bands) {
      const a = Math.ceil(w / scale),
        b = Math.ceil(h / scale)
      blur.setSize(a, b)
      done.setSize(a, b)
    }
  }
  render(renderer, look) {
    this.extract.u.uClamp.value = look.camera.bloomClamp || 8
    this.extract.run(renderer, this.pre)
    const f = this.filter
    let input = this.pre.texture
    for (const { blur, done } of this.bands) {
      f.u.tInput.value = input
      f.u.uDir.value.set(1 / blur.width, 0)
      f.run(renderer, blur)
      f.u.tInput.value = blur.texture
      f.u.uDir.value.set(0, 1 / blur.height)
      f.run(renderer, done)
      input = done.texture
    }
  }
  dispose() {
    this.pre.dispose()
    this.extract.dispose()
    this.filter.dispose()
    for (const band of this.bands) {
      band.blur.dispose()
      band.done.dispose()
    }
  }
}
