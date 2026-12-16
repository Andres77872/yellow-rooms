# Graphics presets and looks

Regenerate from the runtime definitions with `node scripts/gen-tier-tables.mjs --write`.
The [lighting pipeline](lighting-pipeline.md) describes the passes and their lifetimes.

## Graphics tiers

<!-- generated:tiers -->
| world shadows (`shadowQuality`) | off | low | medium | high | ultra |
|---|---|---|---|---|---|
| enabled | no | yes | yes | yes | yes |
| traced | 0 | 2 | 4 | 8 | 8 |
| subRays | 1 | 1 | 1 | 1 | 2 |
| crossFloor | no | no | no | yes | yes |
| furnLights | 0 | 1 | 2 | 3 | 4 |
| furnCells | 0 | 4 | 6 | 8 | 12 |
| furnBoxes | 0 | 1 | 2 | 2 | 2 |
| capsuleLights | 1 | 2 | 4 | 4 | 8 |
| capsulesPerEnemy | 1 | 1 | 3 | 3 | 3 |
| contactSteps | 8 | 8 | 12 | 16 | 24 |
| contactChannels | 0 | 1 | 2 | 2 | 2 |
| contactExtra | 0 | 0 | 0 | 2 | 4 |
| vplOcclusion | no | no | no | yes | yes |
| steps | 12 | 12 | 16 | 20 | 28 |
| lamps | 4 | 4 | 4 | 6 | 8 |

| flashlight shadows (`flashShadowQuality`) | off | low | medium | high | ultra |
|---|---|---|---|---|---|
| enabled | no | yes | yes | yes | yes |
| size | 512 | 512 | 512 | 1024 | 2048 |
| filter | 0 | 0 | 1 | 1 | 2 |
| taps | 9 | 9 | 6 | 12 | 16 |
| blockerTaps | 0 | 0 | 0 | 0 | 8 |
| volEvery | 2 | 2 | 1 | 1 | 1 |

| ambient occlusion (`aoQuality`) | off | low | medium | high | ultra |
|---|---|---|---|---|---|
| enabled | no | yes | yes | yes | yes |
| slices | 1 | 1 | 2 | 2 | 3 |
| steps | 4 | 4 | 4 | 6 | 6 |
| radius | 0.8 | 0.6 | 0.8 | 0.8 | 1 |
| bent | no | no | no | yes | yes |
| boxAOCells | 1 | 1 | 9 | 9 | 9 |
| giStencil | no | no | yes | yes | yes |
| capsuleDir | no | no | no | no | yes |
| samples | 8 | 8 | 12 | 16 | 24 |

| light shafts (`volQuality`) | off | low | medium | high | ultra |
|---|---|---|---|---|---|
| enabled | no | yes | yes | yes | yes |
| steps | 16 | 16 | 24 | 32 | 44 |
| lights | 4 | 4 | 6 | 8 | 12 |
| nearSteps | 0 | 0 | 8 | 12 | 16 |
| traceLights | 0 | 0 | 0 | 1 | 2 |
| traceEvery | 2 | 2 | 2 | 2 | 2 |
| traceDist | 0 | 0 | 0 | 12 | 20 |
| blur | no | no | no | yes | yes |
| haze | no | no | no | no | yes |

| preset | low | medium | high | ultra | cinematic |
|---|---|---|---|---|---|
| renderScale | 0.75 | 1 | 1 | 1 | 1 |
| worldDetail | low | medium | high | ultra | ultra |
| aoQuality | off | low | high | ultra | ultra |
| shadowQuality | low | medium | high | ultra | ultra |
| volResolution | auto | auto | auto | auto | half |
| reflectionQuality | off | local | high | high | high |
| windowLight | yes | yes | yes | yes | yes |
| flashShadowQuality | low | medium | high | ultra | ultra |
| volQuality | off | low | high | ultra | ultra |
| bloom | yes | yes | yes | yes | yes |
| fxaa | yes | yes | yes | yes | yes |
<!-- /generated:tiers -->

## Looks

<!-- generated:looks -->
| lever | semiRealistic | liminalPhoto | camcorder | classic | neutral |
|---|---|---|---|---|---|
| shading | pbr | pbr | pbr | toon | pbr |
| attenuation | physical | physical | physical | cubic | physical |
| lampPower | 18.5 | 15 | 15 | 1 | 15 |
| flashPower | 28 | 26 | 24 | 1 | 28 |
| volumetric | 0.38 | 0.4 | 0.3 | 1 | 0.4 |
| celHard | 0 | 0 | 0 | 0.3 | 0 |
| terminator | 0 | 0 | 0 | 1 | 0 |
| rim | 0.2 | 0.1 | 0 | 1 | 0 |
| rimLitGate | 1 | 1 | 1 | 0 | 1 |
| entityRim | 0.45 | 0.3 | 0.2 | 1 | 0.3 |
| entityFill | 0.55 | 0.5 | 0.35 | 1 | 0.4 |
| lampBounce | 0 | 0 | 0 | 1 | 0 |
| gi | 0.53 | 1 | 1 | 0 | 1 |
| hemiAmbient | 0.33 | 0.8 | 0.45 | 1 | 0.5 |
| specular | 1.1 | 0.9 | 0.85 | 1 | 1 |
| lampAO | 0 | 0 | 0 | 1 | 0 |
| outline | no | no | no | yes | no |
| toneMapper | agx | agx | video | filmic | neutral |
| posterize | 0 | 0 | 0 | 48 | 0 |
| saturation | 0.55 | 0.3 | 0 | 1 | 0 |
| tint | 0.6 | 0.4 | 0.3 | 1 | 0 |
| splitTone | 0.4 | 0 | 0 | 1 | 0 |
| lift | 0.25 | 0.2 | 0 | 1 | 0 |
| exposure.auto | yes | yes | yes | no | no |
| exposure.key | 0.18 | 0.2 | 0.15 | 0.16 | 0.2 |
| exposure.minEv | -0.8 | -0.5 | -2 | -1 | 0 |
| exposure.maxEv | 1.7 | 1 | 2.5 | 1 | 0 |
| exposure.speedUp | 2.4 | 0.4 | 1.4 | 2.2 | 2 |
| exposure.speedDown | 0.85 | 0.6 | 3.2 | 0.9 | 1 |
| exposure.bias | 0 | 0 | 0 | 0 | 0.6 |
| exposure.meterEmissive | 0.1 | 0.3 | 0.8 | 0 | 0 |
| exposure.damping | 1 | 1 | 0.55 | 1 | 1 |
| exposure.omega | 0 | 0 | 4 | 0 | 0 |
| exposure.awbStrength | 0 | 0 | 0.3 | 0 | 0 |
| exposure.awbSpeed | 0 | 0 | 0.4 | 0 | 0 |
| bloom | 0.41 | 0.5 | 0.6 | 1 | 0.5 |
| bloomWide | 0.22 | 0.6 | 0.9 | 1 | 0 |
| grain | 0.6 | 0.35 | 0.2 | 1 | 0 |
| sensorNoise | 0.18 | 0.3 | 1.4 | 0 | 0 |
| flashBounce | 1 | 1 | 1 | 0 | 1 |
| lights.sourceDrop | 0.04 | 0.04 | 0.04 | 0.5 | 0.04 |
| lights.emitFloor | 0.06 | 0.12 | 0.05 | 0.25 | 0.03 |
| lights.emitPow | 1.55 | 1 | 1.2 | 1 | 1 |
| lights.ceilingLift | 0.4 | 0.8 | 0.15 | 0 | 0 |
| lights.panelGlow | 2.5 | 3 | 3.5 | 1 | 1 |
| lights.panelPattern | 1 | 1 | 1 | 0 | 1 |
| lights.torchTint | [1, 1, 1] | [1, 0.93, 0.8] | [1, 0.8, 0.58] | [1, 1, 1] | [1, 1, 1] |
| shadow.contact | 1 | 0.6 | 1 | 1 | 1 |
| shadow.contactLength | 0.75 | 0.5 | 0.5 | 1.8 | 0.5 |
| shadow.furniture | 1 | 0.7 | 1 | 0 | 1 |
| shadow.furnitureAO | 1 | 0.6 | 1 | 0 | 1 |
| shadow.capsule | 1 | 0.8 | 1 | 0.88 | 1 |
| shadow.capsuleAO | 1 | 0.7 | 1 | 0 | 1 |
| shadow.capsuleMinVis | 0.3 | 0.45 | 0.15 | 1 | 0 |
| shadow.selfShadow | 1 | 1 | 1 | 0 | 1 |
| shadow.playerBody | 1 | 0 | 0 | 0 | 0 |
| shadow.creaseAO | 1 | 0.6 | 1 | 0 | 1 |
| shadow.penumbraScale | 0.62 | 1.35 | 1 | 1 | 1 |
| shadow.torchSize | 0.04 | 0.05 | 0.02 | 0.02 | 0.04 |
| shadow.multiBounce | 0.54 | 1 | 1 | 0 | 1 |
| shadow.specOcclusion | 1 | 1 | 1 | 0 | 1 |
| shadow.bentNormal | 1 | 1 | 1 | 0 | 1 |
| shadow.ambientTint | family | [0.95, 0.93, 0.88] | family | family | family |
| shadow.ambientTintK | 1 | 0.7 | 1 | 1 | 1 |
| shadow.occlusionPath | v2 | v2 | v2 | legacy | v2 |
| camera.tintStage | scene | scene | scene | post | scene |
| camera.whiteBalance | [1, 1, 1] | [1, 1.05, 0.82] | [1.08, 1, 0.8] | [1, 1, 1] | [1, 1, 1] |
| camera.satAbs | 1 | 0.85 | 0.78 | 1 | 1 |
| camera.highlightDesat | 0.5 | 0.6 | 0.9 | 0 | 0 |
| camera.knee | 0.8 | 0.85 | 0.78 | 0.8 | 0.8 |
| camera.whiteClip | 1 | 0.98 | 0.97 | 1 | 1 |
| camera.toe | 0 | 0 | 0.08 | 0 | 0 |
| camera.blackLevel | 0 | 0.02 | 0.05 | 0 | 0 |
| camera.liftColor | [0.6, 0.7, 1] | [1, 0.98, 0.92] | [1, 0.98, 0.9] | [0.6, 0.7, 1] | [0.6, 0.7, 1] |
| camera.splitShadow | [0.93, 0.97, 1.08] | [1, 1, 1] | [1, 1, 1] | [0.93, 0.97, 1.08] | [1, 1, 1] |
| camera.splitHigh | [1.04, 1, 0.95] | [1, 1, 1] | [1, 1, 1] | [1.04, 1, 0.95] | [1, 1, 1] |
| camera.lensK1 | 0.01 | 0.02 | 0.04 | 0 | 0 |
| camera.lensK2 | 0 | 0 | 0 | 0 | 0 |
| camera.caK | 0.02 | 0.02 | 0.06 | 0 | 0 |
| camera.vignetteBase | 0.1 | 0.1 | 0.28 | 0 | 0 |
| camera.bloomTail | 0.15 | 0.3 | 0.35 | 0 | 0 |
| camera.bloomClamp | 5 | 5.6 | 6 | 0 | 0 |
| camera.halation | [1, 1, 1, 0] | [1.1, 0.95, 0.85, 0.12] | [1, 1, 1, 0] | [1, 1, 1, 0] | [1, 1, 1, 0] |
| signal.enabled | no | no | yes | no | no |
| signal.lumaLines | 330 | 330 | 330 | 330 | 330 |
| signal.chromaLines | 45 | 45 | 45 | 45 | 45 |
| signal.chromaDelay | 2 | 2 | 2 | 2 | 2 |
| signal.sharpen | 0 | 0 | 0.45 | 0 | 0 |
| signal.tapeNoise | 0 | 0 | 0.35 | 0 | 0 |
| signal.headSwitch | 0 | 0 | 0.6 | 0 | 0 |
| signal.dropouts | 0 | 0 | 0.1 | 0 | 0 |
| signal.ccdSmear | 0 | 0 | 0.05 | 0 | 0 |
| signal.native | 540 | 540 | 540 | 540 | 540 |
| motion.blur | 0 | 0 | 0.6 | 0 | 0 |
| motion.rollingShutter | 0 | 0 | 0 | 0 | 0 |
<!-- /generated:looks -->
