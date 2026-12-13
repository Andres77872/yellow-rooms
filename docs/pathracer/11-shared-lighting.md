# Experimental path tracing in Yellow Rooms

12 December 2026 · Three.js r187 · three-gpu-pathtracer 0.0.31 · three-mesh-bvh 0.10.1

**Off by default.** Open Settings → Advanced settings → Experimental.
Viewer uses **P** to freeze and release a shot. Realtime uses **P** to
switch between the two lighting treatments while playing. Existing opt-ins
survive an update. Graphics presets cannot enable either mode. Reset
Defaults restores Off and Balanced.

## What changed

The previous viewer synchronously copied an instanced scene and covered
the game with a second canvas. This hid enemies and glowing fixtures,
bypassed the game's camera effects and made cancellation wait on geometry.
Realtime already used a worker, but replaced the entire fogged lighting
result. Its delayed flashlight was visible during turns, and history was
tested against interpolated depth alone.

Both modes now run the same worker. The renderer resolves a texture of
incoming light **before** deferred lighting. This lets the game apply the
family's ambient colors, material details, flashlight, rim light, fog and
camera pipeline in their existing order. The viewer uses a larger budget
and traces the flashlight. During play the engine owns the entire flashlight
term, including shadows and bounce. It can respond on the current frame,
even with an outstanding trace.

## Research and design choices

| Reference | Useful result | Decision here |
| --- | --- | --- |
| [Three.js PathTracing Renderer](https://github.com/erichlof/THREE.js-PathTracing-Renderer) | An interactive camera can transition into progressive refinement when stationary. | Keep a responsive raster preview on viewer turns. Accumulate when stationary and stop dispatching at the cap. |
| [pmndrs WebGPU path tracer](https://github.com/pmndrs/pathtracer) and [real-time examples](https://pmndrs.github.io/pathtracer/examples/) | Their real-time output separates the light from surface color and supplies geometry and motion for reconstruction. | Use the existing WebGL G-buffer for surface guides. Reproject static world geometry by camera matrices. Animated enemies stay in the engine. |
| [Schied et al., SVGF](https://research.nvidia.com/labs/rtr/publication/schied2017spatiotemporal/) and [NVIDIA NRD integration guide](https://github.com/NVIDIA-RTX/NRD) | Variance and surface guides help distinguish noise from edges. Long history requires protection against lag. | Use local luminance moments in the wider wavelet passes, validate each reprojection tap, limit history luminance and track its age. This is a spatial variance estimate. Full SVGF also tracks temporal moments. |
| [NVIDIA RTXPT and the deferred Intro Sample](https://github.com/NVIDIA-RTX/RTXPT) and [ReSTIR PT integration](https://github.com/NVIDIA-RTX/RTXDI/blob/main/Doc/RestirPT.md) | Higher-end tracers can reuse light or path samples through reservoirs, with visibility and sampling information supplied by the integrator. | The worker exposes one resolved radiance image. It cannot replay those paths. Keep bounded local emitters and use temporal image reconstruction. ReSTIR would require a different integrator. |
| [Upstream releases](https://github.com/gkjohnson/three-gpu-pathtracer/releases) and [pinned WebGPU API](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/src/webgpu/API.md) | Current releases expose asynchronous scene setup, progress events, presentation control and linear render-target output. | Await scene builds, ignore compilation polls and resolve the accumulated image to RGBA16F. Remove the earlier private BVH node and buffer rewrites. |

The pinned backend still marks [useMegakernel](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/src/webgpu/WebGPUPathTracer.js)
private. We check for it and fall back to raster if missing. The
[dispatch implementation](https://github.com/gkjohnson/three-gpu-pathtracer/blob/v0.0.31/src/webgpu/MegaKernelPathTracer.js)
can cover multiple image samples in a call. Setting the budget to exactly
one image and disabling automatic changes makes each rendering call count
as one sample. Recheck this contract when upgrading. Three r187 lacks the
optional r188 GPU timer. The Vite log filter covers only that specific
feature probe in the pinned dependency.

## From a room to a pixel

1. [LazyPathTraceView](../../src/render/pathtrace/LazyPathTraceView.js)
   owns the key, mode, startup and error handling. Off has no tracing key
   listener, adapter request, worker, extra shader sampler or trace targets.
   Selecting Viewer alone does not load the driver. Realtime starts on the
   first eligible gameplay frame. The page needs a secure desktop context
   with WebGPU, workers and OffscreenCanvas.
2. [PathTraceRealtime](../../src/render/pathtrace/PathTraceRealtime.js)
   exports the visible detail of nearby chunks, including offscreen rooms
   that can bounce light. [SceneMirror](../../src/render/pathtrace/sceneMirror.js)
   sends transferable copies of geometry, instance data and texture pixels.
   The worker reuses per-chunk BVHs. A floor or world change rebuilds
   immediately. Streaming and in-place detail swaps coalesce over one
   second. Orphaned materials and textures retire along with their users.
3. [TracerHost](../../src/render/pathtrace/tracerHost.js) serializes scene
   changes across asynchronous builds. It traces downward area lights at
   the fixtures. Classic's painted falloff uses different units, so its
   emitters use the Semi-realistic inverse-square calibration. The worker
   uses the same adapter for limits and device creation. It never presents
   its own canvas.
4. [PathTraceBlend](../../src/render/pathtrace/pathTraceBlend.js) captures
   the camera, footprint-averaged albedo, world normal and distance for
   each job. The worker transfers linear RGBA16F at 8 bytes per pixel,
   half the former RGBA32F payload. The page divides out albedo and
   filters at trace resolution. Strides 1, 2 and 4 are reduced to two,
   one and zero passes at 32, 128 and 512 samples per pixel.
5. The full-resolution resolve checks normal and distance **per tap**
   before bilinear interpolation of either light or history. Invalid
   radiance, missing projections, sky, emissive fixtures and enemies use
   the regular renderer. Each new accepted image increments history age,
   capped at eight, while repeated display frames add no samples. A viewer
   turn rejects the old image so the previous flashlight cannot follow it.
6. [Deferred lighting](../../src/render/shaders/lighting.js) restores
   full-resolution albedo. Realtime mixes in 85% traced fixture lighting
   for physical looks and 65% for Classic to retain painted bands. These
   are artistic choices. The viewer uses the full valid traced result.
   The room's ambient fill remains in both. The global lamp hum modulates
   the traced fixtures except when the viewer signal includes a torch.
   The game applies fog and post effects once.

## Budgets and lifecycle

| Quality | Realtime pixel cap | Bounces | Viewer pixel cap | Bounces |
| --- | ---: | ---: | ---: | ---: |
| Performance | 70,000 | 2 | 250,000 | 4 |
| Balanced | 140,000 | 3 | 540,000 | 6 |
| Quality | 280,000 | 4 | 1,036,800 | 8 |

[The policy](../../src/render/pathtrace/realtimePolicy.js) also limits each
axis relative to the current G-buffer. Width aligns to 32 texels. The
driver adjusts between one and four samples per job using display interval
and readback latency. Realtime permits two jobs and caps at 512 samples.
Viewer permits one job and caps at 2,048. A stationary viewer holds the
last display between replies and after presenting the final sample.

Each job identifies the owning snapshot, world/size generation, camera
and lighting revision, and dispatch order. A late or duplicate reply
cannot reclaim a reused slot or declare a newer camera converged. Pause
suspends realtime and closes the viewer. Turning tracing off, changing
mode or closing the viewer terminates the worker and releases the targets.
Startup has a 20-second limit. No usable result for 30 seconds with work
outstanding also returns to raster. Press P to retry after a failure.

## Verification and limits

Run `npm test`, `npm run lint`, then `npm run build`. Run
`npm run check:path-tracer` against that build on a desktop with WebGPU,
or `npm run check:path-tracer -- --software` for a SwiftShader smoke test.
Set `CHROME_PATH` to override the Chrome executable and `YR_RESULTS` to
save screenshots. The check uses a temporary profile and a local preview.

The automated browser check exercises the title and pause controls, lazy
loading, nonzero HDR readback, both lighting variants, resizing, flashlight,
camera turns, comparison, startup failure, retry and cleanup. The software
run checks correctness only. Hardware frame time, worst-case streaming
stalls and device memory usage still need measurement on target GPUs.

The WebGPU worker and WebGL renderer exchange pixels via readback. This
adds latency and competes for GPU bandwidth. Full-resolution history also
uses two 12-byte-per-pixel targets. Reflection and diffuse light share one
signal, so glossy highlights may soften. Enemy pixels use raster lighting
and moving enemies do not participate in the traced BVH. Proxies approximate
surface zones, vertex displacement and individual tube flicker. Grain in
motion and a brief raster preview after disocclusion are expected.

## Files changed

| Location | Files | Purpose |
| --- | --- | --- |
| Project root | `package.json`, `package-lock.json`, `vite.config.ts` | Pin compatible packages, build the isolated worker and expose the browser check. |
| [src/core](../../src/core/) | `Engine.js`, `Settings.js` | Freeze simulation, preserve mouse look, hold still frames and store quality separately. |
| [src/ui](../../src/ui/) | `settingsPanel.js`, `theme.js` | Show the active controls, status, progress and recovery instructions. |
| [src/render](../../src/render/) | `DeferredRenderer.js`, `shaders/lighting.js` | Resolve lighting and switch the shader variant. |
| [src/render/pathtrace](../../src/render/pathtrace/) | `LazyPathTraceView.js`, `PathTraceRealtime.js`, `pathTraceBlend.js`, `realtimePolicy.js` | Own both modes, scheduling, quality and reconstruction. Removed the old `PathTraceView.js` canvas renderer. |
| [src/render/pathtrace](../../src/render/pathtrace/) | `proxyScene.js`, `sceneMirror.js`, `tracerHost.js`, `tracerWorker.js`, `webgpuContext.js`, `webgpuSupport.js` | Share scene selection, prepare geometry, resolve HDR and handle device failures. |
| [src/debug](../../src/debug/) | `PbrReference.js` | Remove the obsolete reference to the viewer's material builder. |
| [Core tests](../../src/core/__tests__/) and [UI tests](../../src/ui/__tests__/) | `engine-family.test.js`, `settings.test.js`, `settings-panel.test.js` | Verify the game loop, defaults, stored choices and menu. |
| [Renderer tests](../../src/render/__tests__/) | `pass-budget.test.js`, `renderer-lifecycle.test.js`, `pathtrace-lazy.test.js`, `pathtrace-proxy-scene.test.js`, `pathtrace-realtime.test.js`, `pathtrace-worker.test.js` | Check shader limits, scheduling, scene ownership, asynchronous work and recovery. |
| [scripts](../../scripts/) | `check-path-tracer.mjs` (new), `resilience.mjs` | Check production rendering and inject faults in the worker. |
| Documentation | [README](../../README.md), [docs index](../README.md), [lighting pipeline](../lighting-pipeline.md), [path tracing index](README.md), this chapter | Document operation, technical choices, research and verification. |
