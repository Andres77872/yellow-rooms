import { Vector2, Vector3, Vector4 } from 'three'
import { AutoExposure } from '../../../render/AutoExposure.js'
import { resolveLook, TONE_MAPPERS } from '../../../render/lookProfile.js'
import { GRADE_FRAG } from '../../../render/shaders/grade.js'
import { SIGNAL_FRAG, SMEAR_FRAG } from '../../../render/shaders/signal.js'
import { Stage, imageTarget } from './pass.js'

// Keep the original camera math. This pipeline feeds it scene-linear
// radiance, the same emissive class byte and the depth of the V2 geometry.
export class CameraPass {
  constructor(buffer, hdr, profile, base) {
    this.profile = profile
    this.base = base
    this.meter = hdr
      ? new AutoExposure({ tLit: buffer.texture, tDepth: buffer.depthTexture, tMaterial: buffer.textures[2] })
      : null
    this.grade = new Stage(GRADE_FRAG, {
      tDiffuse: null,
      tExposure: null,
      exposure: 1,
      exposureRef: 1,
      autoExposure: 0,
      time: 0,
      levels: 0,
      vignette: 0,
      grain: 0,
      grainK: 0,
      aberration: 0,
      dead: 0,
      sat: 1,
      lift: 0,
      animatedStatic: 0,
      sensorNoise: 0,
      toneMapper: 0,
      tint: new Vector3(1, 1, 1),
      wb: new Vector3(),
      shadowTint: new Vector3(),
      highTint: new Vector3(),
      liftColor: new Vector3(),
      hiDesat: 0,
      knee: 1,
      whiteClip: 1,
      toe: 0,
      blackLevel: 0,
      vigBase: 0,
      lensK1: 0,
      lensK2: 0,
      caK: 0,
    })
    this.smear = imageTarget(hdr)
    this.extract = new Stage(SMEAR_FRAG, { tBloomPre: null })
    this.tape = new Stage(SIGNAL_FRAG, {
      tDiffuse: null,
      tSmear: this.smear.texture,
      uTexel: new Vector2(),
      uAspect: 1,
      uNative: 540,
      uLumaLines: 0,
      uChromaLines: 0,
      uChromaDelay: 0,
      uSharpen: 0,
      uTapeNoise: 0,
      uHeadSwitch: 0,
      uCcdSmear: 0,
      uTime: 0,
      uFrame: 0,
      uDropout: new Vector4(),
    })
  }
  configure(s) {
    const look = resolveLook(s.look),
      cam = look.camera
    const g = this.grade.u,
      profile = this.profile
    const optical = Number(!!s.cameraFx)
    const noisy = s.noise !== 'off' && s.sensor !== 'clean'
    const bias = look.exposure.bias ?? 0
    g.exposureRef.value = g.exposure.value = this.base * 2 ** bias
    g.autoExposure.value = +(!!this.meter && look.exposure.auto)
    this.meter?.configure(
      {
        ...look.exposure,
        key: (profile.key * look.exposure.key) / 0.18,
        minEv: profile.minEv,
        maxEv: profile.maxEv,
        awbStrength: Math.max(profile.awb, look.exposure.awbStrength ?? 0),
        awbSpeed: 0.44,
        omega: s.reduceFlicker ? 0 : look.exposure.omega,
      },
      this.base,
    )
    if (this.look !== look) this.reset()
    this.look = look
    g.wb.value.fromArray(cam.whiteBalance)
    const tint = (x) => 1 + (x - 1) * look.splitTone
    g.shadowTint.value.fromArray(cam.splitShadow.map(tint))
    g.highTint.value.fromArray(cam.splitHigh.map(tint))
    g.sat.value =
      cam.satAbs * (s.look === 'neutral' ? 1 : profile.saturation * (look.toneMapper === 'agx' ? 1.13 : 1))
    g.lift.value = look.lift * 0.003
    g.liftColor.value.fromArray(cam.liftColor)
    g.hiDesat.value = cam.highlightDesat
    g.knee.value = cam.knee
    g.whiteClip.value = cam.whiteClip
    g.toe.value = look.toneMapper === 'agx' ? profile.toe : cam.toe
    g.blackLevel.value = cam.blackLevel
    g.vigBase.value = optical * cam.vignetteBase
    g.lensK1.value = cam.lensK1 * optical
    g.lensK2.value = cam.lensK2 * optical
    g.caK.value = cam.caK * optical
    g.levels.value = Math.max(0, look.posterize)
    g.toneMapper.value = TONE_MAPPERS.indexOf(look.toneMapper)
    g.grainK.value = look.grain
    g.sensorNoise.value = noisy ? ({ light: 0.15, subtle: 0.08 }[s.sensor] ?? look.sensorNoise) : 0
    this.camcorder = look.signal.enabled
    if (this.camcorder) {
      const tape = this.tape.u,
        p = look.signal
      tape.uNative.value = p.native
      tape.uLumaLines.value = p.lumaLines
      tape.uChromaLines.value = p.chromaLines
      tape.uChromaDelay.value = p.chromaDelay
      tape.uSharpen.value = p.sharpen
      tape.uTapeNoise.value = noisy ? p.tapeNoise : 0
      tape.uHeadSwitch.value = optical && !s.reduceFlicker ? p.headSwitch : 0
      tape.uCcdSmear.value = optical && s.bloom ? p.ccdSmear : 0
    }
  }
  resize(width, height) {
    this.smear.setSize(Math.ceil(width / 4), 1)
    this.tape.u.uAspect.value = width / height
    this.tape.u.uTexel.value.set(1 / width, 1 / height)
  }
  reset() {
    this.last = null
    this.meter?.reset()
  }
  render(renderer, picture, glow, output, time, grain, danger) {
    const g = this.grade.u
    if (g.autoExposure.value) {
      if (this.last == null || time < this.last || time > this.last + 1) this.meter.reset()
      const dt = this.last == null ? 0 : Math.max(0, time - this.last)
      this.meter.update(renderer, dt)
      this.last = time
      g.tExposure.value = this.meter.texture
    }
    g.tDiffuse.value = picture
    g.time.value = time
    g.grain.value = grain
    g.vignette.value = danger
    this.grade.run(renderer, output)
    if (this.camcorder) {
      this.extract.u.tBloomPre.value = glow
      this.extract.run(renderer, this.smear)
      this.tape.u.tDiffuse.value = output.texture
      this.tape.u.uTime.value = time
      this.tape.u.uFrame.value = Math.floor(time * 29.97)
      this.tape.run(renderer, null)
    }
  }
  dispose() {
    this.grade.dispose()
    this.meter?.dispose()
    this.smear.dispose()
    this.extract.dispose()
    this.tape.dispose()
  }
}
