import * as THREE from 'three'
import { describe, expect, it, vi } from 'vitest'
import { DeferredRenderer } from '../DeferredRenderer.js'
import { GRAPHICS_PRESETS, PRESET_ORDER, SHADOW_TIERS, TIER_ORDER, resolveGraphics } from '../../core/graphics.js'
import { LOOK_ORDER } from '../lookProfile.js'
import { familyPalette } from '../../world/familyPalette.js'
import { LightGrid } from '../../world/lightGrid/LightGrid.js'
import { ChunkData } from '../../world/ChunkData.js'
import { WALL_WINDOW } from '../../world/mapTypes.js'
import { createGlassMaterial } from '../glassMaterial.js'

// Quality-tier invariants (engine-improvement chapter 14 P4): tiers remove
// occlusion and shadow DETAIL, never light energy or mood. Everything that
// sets the mood — GI, bloom, auto-exposure, the grade, fog, the flashlight
// cone — is identical on every preset; only work caps and variants move.

function makeDeferred() {
  const renderer = {
    setClearColor: vi.fn(),
    setRenderTarget: vi.fn(),
    render: vi.fn(),
    getPixelRatio: () => 1,
    getSize: (out) => out.set(320, 180),
  }
  const camera = new THREE.PerspectiveCamera(70, 16 / 9, 0.1, 100)
  camera.updateMatrixWorld(true)
  return new DeferredRenderer(renderer, new THREE.Scene(), camera)
}

const presetQuality = (name) =>
  resolveGraphics({ get: (k) => (k === 'preset' ? name : GRAPHICS_PRESETS[name][k]) })

// The mood: uniforms a tier must never touch.
function mood(d) {
  const lu = d.lightUniforms
  const cu = d.compositeUniforms
  const g = d.gradeUniforms
  return {
    gi: lu.uGI.value,
    hemi: lu.uHemi.value,
    lamp: lu.uLampIntensity.value,
    flash: [lu.uFlashIntensity.value, lu.uFlashCosInner.value, lu.uFlashCosOuter.value, lu.uFlashRange.value],
    fog: lu.uFogDensity.value,
    bloom: cu.uBloomIntensity.value,
    bloomVeil: cu.uBloomWide.value + cu.uBloomTail.value, // the tail folds into the veil on low tiers
    vol: cu.uVolIntensity.value,
    auto: g.autoExposure.value,
    tone: g.toneMapper.value,
    sat: g.sat.value,
    crease: lu.uCreaseK.value,
    capsuleAO: lu.uCapsuleAOK.value,
    sourceY: d.gridUniforms.uSourceY.value,
    penumbra: d.gridUniforms.uPenumbraScale.value,
  }
}

describe('quality tiers never change the mood', () => {
  it('shares the window plane, time and reflection controls across surfaces, shafts and glass', () => {
    const d = makeDeferred()
    const grid = new LightGrid()
    const room = new ChunkData(0, 0, 0, 0)
    room.setV(5, 2, 1, undefined, WALL_WINDOW)
    room.lamps.push({ lx: 4, lz: 2, lit: true })
    grid.addChunk(room)
    const glass = createGlassMaterial()
    d.setGlassMaterial(glass)
    d.bindLightGrid(grid)
    d.applyPalette(familyPalette('poolrooms'))
    d.setLook('semiRealistic')
    for (const [preset, value] of [['low', 0], ['medium', 1], ['high', 2], ['ultra', 2], ['cinematic', 2]]) {
      d.applyQuality(presetQuality(preset))
      d._updateFrame()
      expect(d.compositeUniforms.uReflections.value).toBe(value)
      expect(glass.uniforms.uReflections.value).toBe(value)
      expect(d.volUniforms.uWindowColor.value.x).toBeGreaterThan(0)
      expect(glass.uniforms.uWindowColor).toBe(d.lightUniforms.uWindowColor)
      expect(glass.uniforms.tGridLamp.value.image.data).toBe(grid.lampAtlas)
      expect(glass.uniforms.uPhysicalGlass.value).toBe(true)
      expect(glass.uniforms.tGridOcc.value.image.data).toBe(grid.occ)
      expect(glass.uniforms.uGallery).toBe(d.volUniforms.uGallery)
      expect(glass.uniforms.uGallery.value).toBeGreaterThan(0)
      expect(glass.uniforms.uCapA).toBe(d.lightUniforms.uCapA)
      expect(glass.uniforms.uCapN).toBe(d.lightUniforms.uCapN)
      expect(d.lightUniforms.uBadStrobe).toBe(glass.uniforms.uBadStrobe)
      expect(d.compositeUniforms.tGridLamp).toBeUndefined()
    }
    const q = presetQuality('high')
    d.applyQuality(q)
    const program = d.lightQuad.material
    const fill = d.lightUniforms.uRoomFill.value.clone()
    d.applyQuality({ ...q, windowLight: false, reflectionQuality: 'off' })
    d._updateFrame()
    expect(d.lightQuad.material).toBe(program)
    expect(d.lightUniforms.uWindowColor.value.length()).toBe(0)
    expect(glass.uniforms.uGallery.value).toBe(0)
    expect(d.lightUniforms.uRoomFill.value).toEqual(fill)
    expect(d.compositeUniforms.uReflections.value).toBe(0)
    d.applyQuality(q)
    d.setLook('classic')
    d._updateFrame()
    expect(glass.uniforms.uPhysicalGlass.value).toBe(false)
    expect(glass.uniforms.uWindowColor.value.length()).toBe(0)
    expect(glass.uniforms.uReflections.value).toBe(0)
    d.setLook('semiRealistic')
    d.bindLightGrid(null)
    d._updateFrame()
    expect(d.volUniforms.uWindowColor.value.length()).toBe(0)
    expect(glass.uniforms.uGridOn.value).toBe(0)
    glass.dispose()
    d.dispose()
  })

  it('keeps the player available to lamps and glass without counting it as a torch blocker', () => {
    const d = makeDeferred()
    const glass = createGlassMaterial()
    d.setGlassMaterial(glass)
    const caps = new Float32Array(10 * 8)
    const bounds = new Float32Array(4 * 4)
    caps.set([4, 0.1, 1, 0.22, 4, 1.45, 1, 3], 9 * 8)
    bounds.set([4, 0.775, 1, 0.895], 12)
    for (const counts of [[0, 0, 0, 1], [1, 0, 0, 1], [0, 0, 0, 0]]) {
      d.setOccluders(caps, counts, bounds)
      d._updateFrame()
      expect(d.lightUniforms.uCapGroups.value).toBe(counts[0])
      expect(glass.uniforms.uCapN.value[3]).toBe(counts[3])
      if (counts[3]) expect(glass.uniforms.uCapB.value[9].y).toBeCloseTo(1.45)
    }
    glass.dispose()
    d.dispose()
  })

  it('keeps GI, bloom energy, exposure, grade, fog, the torch cone and analytic AO across presets', () => {
    for (const look of LOOK_ORDER) {
      const d = makeDeferred()
      d.applyPalette(familyPalette('office'))
      d.setLook(look)
      const ref = (d.applyQuality(presetQuality('high')), mood(d))
      for (const p of PRESET_ORDER) {
        d.applyQuality(presetQuality(p))
        const m = mood(d)
        expect(m, `${look} @ ${p}`).toEqual({ ...ref, bloomVeil: m.bloomVeil })
        expect(m.bloomVeil).toBeCloseTo(ref.bloomVeil, 6)
      }
      d.dispose()
    }
  })

  it('shades every light-list entry on every tier (caps limit traces, never entries)', () => {
    for (const t of TIER_ORDER) {
      const s = SHADOW_TIERS[t]
      // The lighting loop walks gListCount entries; `traced` only chooses how
      // many of the partial ones are traced instead of using baked visibility.
      expect(s.traced).toBeLessThanOrEqual(8)
      expect(s.capsuleLights).toBeGreaterThanOrEqual(1)
    }
  })

  it('switching uniform-only knobs keeps the compiled lighting build', () => {
    const d = makeDeferred()
    d.setLook('semiRealistic')
    const q = presetQuality('high')
    d.applyQuality(q)
    const m = d.lightQuad.material
    // Same variant key, different caps: no rebuild.
    d.applyQuality({ ...q, shadow: { ...q.shadow, traced: 2, contactSteps: 8, capsuleLights: 2 } })
    expect(d.lightQuad.material).toBe(m)
    expect(d.lightUniforms.uMaxTraced.value).toBe(2)
    d.dispose()
  })

  it('never leaves the flashlight map larger than the GPU allows', () => {
    const q = resolveGraphics({ get: (k) => GRAPHICS_PRESETS.ultra[k] }, { maxTextureSize: 1024 })
    expect(q.flash.size).toBeLessThanOrEqual(1024)
  })
})
