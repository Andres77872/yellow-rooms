# 10 — Realtime path tracing inside the game render (experimental)

Date: 2026-09-28, after [09](09-webgpu-integration.md); reworked
2026-10-01 (tracer in a worker, megakernel backend, in-place scene swaps:
§4, §6, §7). Subject:
`three-gpu-pathtracer@0.0.25` (`WebGPUPathTracer`) driving the **game's
own render** while the game runs, as an experimental option that is off by
default. The question was how and where this could plug into the WebGL2
deferred renderer.

[03 §7](03-webgpu-backend.md#7-performance-memory-and-real-time-viability)
concluded that real-time path tracing is "not viable on this code". This
chapter does not overturn that conclusion. It shows what the most honest
realtime integration looks like, what it costs, and where it breaks.

## 1. Constraints

- The game renders with `WebGLRenderer` (WebGL2) through a custom deferred
  pipeline: about 20 fullscreen GLSL passes in `render/DeferredRenderer.js`.
- `WebGPUPathTracer` needs `WebGPURenderer` and compute shaders. The two
  APIs cannot share textures, buffers or a device.
- The tracer has no motion vectors, no per-frame dispatch model and no
  temporal denoiser. Every camera move resets accumulation
  ([03 §7](03-webgpu-backend.md#7-performance-memory-and-real-time-viability)).
- The tracer's default wavefront backend advances every path **one
  segment** per `renderSample()`
  ([09 §5](09-webgpu-integration.md#5-throughput-the-wavefront-step-problem)).
  Its megakernel backend (`useMegakernel(true)`, not yet public API) runs
  whole paths per dispatch.
- The world streams: chunks come and go as the player walks, and
  `setScene` is synchronous (top-level BVH plus packing every vertex) and
  recompiles the tracer's kernel.
- The game has a look to keep: grade, fog, bloom, outline, tape signal and
  camera FX, plus enemies (skinned GLBs with custom materials).

## 2. Options researched

| # | Approach | Verdict | Why |
| --- | --- | --- | --- |
| A | Show the tracer's canvas instead of the deferred frame, unfrozen (the viewer, running) | Rejected | It loses every post effect and the look. Enemies vanish: they are not in the traced scene, a gameplay break in a horror game. The image is raw noise in motion. |
| B | Migrate the deferred renderer to `WebGPURenderer`/TSL so both share one device | Deferred | This is the "right" end state. But it means rewriting about 20 custom GLSL passes (the 2.2k-line renderer). [engine-improvement/04](../engine-improvement/04-backends-performance-and-requirements.md) already budgets it as its own experiment, and three's `WebGLNodesHandler` bridge has no MRT. |
| **C** | **Hybrid: path-traced lighting substituted into the deferred pipeline, bridged by GPU→CPU→GPU readback** | **Chosen** | The G-buffer, enemies, emissives, sky and every post pass stay WebGL; only the lighting term is replaced. The readback latency is removed by tying each traced frame to the camera and G-buffer it was traced from (§4). |
| D | Bridge through `texImage2D(webgpuCanvas)` (a GPU→GPU canvas copy) | Rejected | The canvas is 8-bit after tone mapping, so HDR is lost before the engine's own exposure and grade. It adds a colour-space and orientation round trip and is still a frame late. |
| E | Traced *indirect only*, injected into the engine's GI/ambient term | Not possible with this API | A path cannot be split into direct and indirect: next-event estimation on the camera segment is always included. This would need a custom `PathtracingMaterial` or a camera-ray function per probe. Future work, together with P6 bakes. |

## 3. Where in the render: after `lighting`, before `exposure`

Pipeline (the `DeferredRenderer._renderFrame` order):

```
gbuffer -> [flashShadow] -> AO/contact (occResolve) -> lighting -> [pathTrace] ->
exposure -> volumetric -> bloom -> composite -> outline -> [motionBlur] -> grade -> fxaa | signal
```

- `litRT` is the one HDR lighting result that every later pass reads: the
  exposure meter, bloom prefilter, composite, outline and motion blur.
  Blending path-traced lighting into it **right after the lighting pass**
  lets every look-defining effect run unchanged on the new lighting. That
  includes auto exposure, shafts, bloom, ink outline, grade, FXAA and the
  tape.
- The G-buffer and depth are still bound, so the pass can reproject and
  remodulate at full resolution.
- The lighting shader applies fog itself (`shaders/lighting.js`: exp² fog
  toward `skyColor`). The traced radiance is therefore fogged with the same
  formula and constants before blending.
- Pixels the tracer cannot represent keep the raster lighting:
  - the sky (`depth ≥ 1`);
  - emissives (G-buffer matID 1: lit panels, exit, signs);
  - entities (matID 2: the enemies, which are not in the traced scene).
- Hook: `DeferredRenderer.setPathTraceHook(hook)` runs
  `hook.render(deferred)` as pass `pathTrace`. It is null unless the player
  opted in, so the default frame is byte-for-byte the old one. It shows up
  in F2's pass-timing table.

## 4. Data flow and latency

The first version ran the tracer on the game's main thread with the
wavefront backend. It reached about 55 fps while walking and froze for
95–145 ms on every streaming rebuild, because `setScene` and the chunk
baking ran inside the frame. The rework splits the tracer off:

```
main thread (WebGL2)                           tracer worker (WebGPU device)
---------------------------------------------  ------------------------------------------
DeferredRenderer: lighting -> [pathTrace] ->     TracerHost (tracerHost.js)
  PathTraceBlend: blend newest traced frame        chunk records -> chunkMerge -> meshes + BLAS
  + history into litRT; snapshot G-buffer          scene -> setScene (first) / swapScene
afterRender: PathTraceRealtime                     trace job -> camera/torch/size -> renderSample x n
  SceneMirror: chunk records, materials,  ---->      -> copyTextureToBuffer
  textures (transferable typed arrays)            <----  frame { slot, data, continued, samples }
  trace job for the snapshotted slot
```

Per engine frame (`Engine._animate`):

1. `deferred.render()` → after lighting, `PathTraceBlend.render()`:
   1. blends the newest *accepted* traced frame and its history into
      `litRT`;
   2. if a slot was reserved, snapshots the G-buffer at trace resolution
      (footprint-averaged albedo, view distance) and records this frame's
      view-projection and eye.
2. `pathTrace.afterRender()` → `PathTraceRealtime` (page side, 0.2 ms
   median):
   1. streams the scene (§6) and re-sends lights when they change;
   2. posts a `trace` job for the snapshotted slot: the camera it was taken
      with, the torch pose and a sample count;
   3. reserves the next slot (at most 2 jobs in flight, 3 slots), unless the
      view has converged.
3. The worker applies the job's size, camera and torch (any change restarts
   accumulation), runs `renderSample()` once per sample on the megakernel,
   and reads `tracer.target` back. The frame comes back as a transferred
   `Float32Array` with `continued` (no reset since the last job) and the
   accumulated sample count.
4. `accept(slot, data, …)` uploads the RGBA32F frame, and its snapshot and
   camera become the ones the blend reprojects from.

The traced frame is always reprojected **with the camera it was traced
from** and validated against **the G-buffer of that same frame**, so the
latency never misplaces light. It only delays new information: a job
takes 8–20 ms from dispatch to accepted frame.

**Backend.** The megakernel traces one sample for every trace pixel in one
dispatch (`frameBudget` covers 400 × 347): about **1.5–2 ms per sample**
on the reference GPU, against about 12 ms for the wavefront backend, which
needs `maxBounces + 2` calls before every pixel has one sample. The
wavefront path stays as a fallback when `useMegakernel` is missing.

**Sample budget.** Samples per job adapt between 1 and 4: one less on the
first frame over the engine's frame budget (its frame limit, at most
60 fps, plus 8% slack), one more after 8 frames inside it.

**Convergence.** A still view keeps accumulating. Once the frame at the
current state (camera, lights, torch, scene and size) holds the 512-sample
cap, nothing more is dispatched: the GPU goes quiet and the blend holds the
converged image.

## 5. Denoising (why it is not just noise)

At a trace resolution of about 400 × 347 (a 140k-pixel budget) and 3
bounces, a moving camera gets 1–4 fresh samples per pixel per frame. Four
stages turn that into a usable image:

1. **Demodulation.** Radiance ÷ snapshot albedo gives lighting without
   texture. After filtering, the full-resolution G-buffer albedo
   remodulates it, so texture detail stays sharp even though lighting is
   traced at about ¼ of the pixels. The snapshot albedo is the **average
   over each trace pixel's footprint** (4 × 4 stratified taps), because the
   tracer jitters its rays across the pixel. A point-sampled albedo turned
   every texture edge into speckle that never converged.
2. **À-trous wavelet filter** (trace resolution):
   - a 5×5 B3 kernel at strides 1, 2, 4 (the SVGF spatial stage);
   - edge-stopped on view distance, with a tolerance that grows with the
     stride;
   - keyed to the samples the frame holds: 3 iterations below 32 spp, 2
     below 128, 1 below 512, off at 512.
3. **Joint-bilateral upsampling.** A 2×2 bilinear lookup whose texels are
   rejected when their snapshot distance disagrees with the pixel's (more
   than 4% relative).
4. **Temporal accumulation** (full resolution):
   - history is reprojected with the previous frame's camera and rejected
     on a distance mismatch;
   - the new-frame weight is 0.2 when the tracer reset (camera moved) and
     0.6 when it continued accumulating (camera still). A still view
     converges to the tracer's own 512 spp.

Tracer settings for realtime:
- megakernel backend, `maxBounces` 3, `maxSamples` 512;
- `stableNoise` off (independent noise per frame, which the history can
  average);
- `clampIndirect` 3 (fireflies);
- no low-res preview, render delay or fade.

## 6. Streaming the scene

The viewer's instanced proxy ([09 §4](09-webgpu-integration.md#4-proxy-scene))
is cheap to build, but `setScene` then builds a top-level BVH over every
instance. Measured on floor 0 of office `review`:

| Proxy | Chunks | Instances / meshes | `setScene` |
| --- | ---: | ---: | ---: |
| instanced, r 20 m | 3 | 2,027 inst | 139 ms |
| instanced, r 36 m | 9 | 6,466 inst | 382 ms |
| instanced, r 63 m | 11 | 8,009 inst | 476 ms |

That is about 65 µs per instance, and a transform-only refit
(`updateTransforms`) still costs about 30 µs per instance. So realtime
uses merged chunk proxies, and builds them in the worker:

- **Page side: records, not objects** (`sceneMirror.js`). A chunk crosses
  as a list of draw items: source geometry id, world matrix, instance
  matrices and colours, and material ranges. Each source geometry crosses
  once and is shared by every chunk that draws it (reference counted,
  dropped when no resident chunk uses it). Materials are re-described from
  their live uniforms before every build (a family switch retints in
  place). Textures cross once per version as RGBA8 pixels. A rebuild costs
  the main thread **0.2–0.3 ms** (about 15 ms the first time, while the
  geometries cross).
- **Worker side: one world-space mesh per material per chunk**
  (`chunkMerge.js`):
  - instance colour, times the part colour where the range uses it, goes
    into vertex colour;
  - surfaces with `USE_WORLD_UV` get the G-buffer's box-projected world
    UVs, so wallpaper and carpet textures land where the deferred frame
    draws them;
  - a mirrored instance (negative determinant) has its winding flipped;
  - only the vertex span each range indexes is copied;
  - merged meshes get zero tangents, so the tracer skips
    `computeTangents()`.
- **Background work.** The worker merges pending chunks and builds their
  bottom-level BVHs (`MeshBVH`, SAH, leaf 5) in 6 ms slices between trace
  jobs. The page prewarms one upcoming chunk (within 44 m) per frame
  without a rebuild.
- **Every part is traced.** The first version skipped trim, props, signs
  and dead panels (36% of a chunk's triangles), which made thin parts and
  signs vanish from the traced light. They are cheap to keep now that the
  merge is off the main thread.
- **Emitters.** Lit panels are dark diffusers (`0x202020`), with a
  `RectAreaLight` under each one as the emitter. Signs and the exit are
  beacons, not lamps: the raster frame keeps their pixels, and the tracer
  sees them as diffusers (albedo ≤ 0.8). As emitters found only by bounce
  rays, they would sparkle at a few samples per pixel.
- **Other floors only through openings.** Chunks on the floors above and
  below are kept only where a `Chunk.apertures` opening (stairs, atria,
  multilevel voids) joins them to the camera floor.
- **Rebuild policy** (`realtimePolicy.js`):
  - Geometry is gathered 32 m around a centre.
  - It is rebuilt when the eye strays 12 m, the floor or level changes, or
    streamed chunks change the set (at most once per second).
  - Lights (the engine's own `collectLampsNear` spill policy, nearest ≤ 64
    within `LIGHT_RANGE` + 1 cell) refresh every 2 m, and the torch toggles
    by visibility. Both only re-pack lights.
  - A scene with no chunks (a run that has not streamed yet) traces
    nothing; the page shows raster lighting until the first real scene.

**In-place scene swaps.** Even off the main thread, every `setScene` still
stalled the game for **75–154 ms**. The main thread's own work stayed under
8 ms; the stall was on the GPU. `setScene` builds a new
`PathtracerBVHComputeData` and re-binds the backend to it (`setBVHData`,
`setCamera`). That recompiles the megakernel: a new compute pipeline and a
fresh set of storage buffers, created on the GPU process ahead of the
page's WebGL work. The first job on a new scene took 140–200 ms instead of
about 15.

The compute data is built to be updated in place: its storage, structs
and functions are proxy nodes. So only the first scene uses `setScene`.
Later builds go through `swapScene` (`tracerHost.js`), which:
1. re-runs `update()` on the bound data with the new scene;
2. moves the freshly packed buffers into the storage nodes the kernel was
   compiled against (three re-binds a storage node whose attribute
   changed);
3. keeps the structs those nodes are typed with, so a later recompile
   still sees one consistent graph;
4. re-packs the texture atlas in place, then the environment and lights.

A different vertex layout or texture count changes the kernel's code
(struct members, the fixed-length `textureInfo` array). In that case the
swap keeps the new graph and recompiles, as `setScene` would.

Verified live: after four swaps through other chunk sets, the converged
frame back at spawn matches the `setScene`-built one. The means are within
0.7%, and the mean absolute difference is 5%, the noise of two independent
512-spp frames.

| Streaming step (office `review`) | Main thread (2026-09-28) | Worker + swap |
| --- | ---: | ---: |
| First build on entering realtime | 0.62 s, game frozen | 0.8 s in the worker; the game keeps running on raster lighting |
| Streaming rebuild, main thread | 63–83 ms | **0.2–0.3 ms** (export) |
| Streaming rebuild, worker | — | 100–220 ms (top-level BVH + packing), hidden behind the last traced frame |
| GPU stall when a new scene is first traced | (inside the above) | 75–154 ms with `setScene` → **≤ 36 ms** with `swapScene` |
| Worst frame while walking 25–30 m | 137–144 ms | **30.5 ms** (raster's own worst: 24–30 ms) |

## 7. Measured on real WebGPU

Hardware: an NVIDIA Blackwell adapter via the Claude desktop app's browser
pane (Chromium 152, Linux). The display refreshes at about 160 Hz. Office
`review`, level 1. The trace resolution is 400 × 347. The pane throttles
`requestAnimationFrame` to about 1 Hz while it is not focused, so every
number below comes from a focused pane, and raster was measured in the
same session.

| Metric | Raster | Path-traced lighting |
| --- | ---: | ---: |
| Frame interval, walking and turning (median / p95) | 6.2 / 7.4 ms (159 fps) | **6.2 / 9.0 ms (154 fps)** |
| 25 s walk without a rebuild | — | 157 fps, worst frame 30 ms |
| Sprint 29 m through 2 streaming rebuilds | — | 151 fps, worst frame 30.5 ms |
| Main thread per frame (`_animate`, median / max) | 3.0 / 7.4 ms | 3.4 / 8.0 ms (`afterRender` 0.2 / 1.4 ms) |
| `pathTrace` pass (WebGL: snapshot, demodulate, à-trous, accumulate, apply, upload) | — | **1.3 ms** |
| Other deferred passes, GPU-timed | 2.6 ms | 1.9 ms (the first version: 10.7 ms, queued behind the tracer's compute) |
| Traced frames accepted | — | ≈ 66–69 /s while moving; 0 rejected, 0 skipped |
| Samples per job / job latency | — | 4 / 8–20 ms |
| Still view | — | reaches 512 spp within about 4 s, then stops dispatching; the filter is off and the image is clean |

The production build (`vite build` + `vite preview`) behaves the same:
megakernel backend, 512 spp on a still view, and no frame over 25 ms
across three forced rebuilds (109–124 ms each in the worker). The console
stays clean.

For comparison, the first (main-thread, wavefront) version walked at
18.0 / 25.9 ms (≈ 55 fps) with 137–144 ms hitches, and accepted about 23
traced frames per second.

**What it looks like.**
- **Still:** converged, soft, physically based light in the game's own
  grade. The raster frame has more contrast and the hemisphere's blue
  ambient; the traced one has warm floor bounce.
- **Moving:** readable, with low-frequency noise. There is smearing at
  disocclusions (doorway edges) and a raster-lit strip at the leading screen
  edge while turning, where no traced data exists yet, as in TAA.
- **Rooms without a lit lamp in range** are genuinely dark. The raster
  frame fills them with a hand-tuned ambient that the tracer, correctly,
  does not have.

## 8. Gating and UX

- **Setting.** `pathTracer: 'off' | 'viewer' | 'realtime'` replaces 09's
  boolean. A stored `webgpuPathTracer: true` migrates to `'viewer'`. The
  default is `'off'`, it is not a graphics key, and RESET turns it off.
- **Menu.** Settings → ADVANCED → EXPERIMENTAL → WEBGPU PATH TRACER:
  OFF / VIEWER (P) / REALTIME (P: A/B). It is locked, with the reason in a
  tooltip, without WebGPU, on an insecure page, or on touch.
- **Realtime lifecycle.** The mode loads on the first PLAYING frame. P
  flips path-traced ↔ raster lighting for an instant A/B, and a label says
  which. The game never freezes: until the worker's first scene is ready,
  the frame keeps raster lighting.
- **Failure.** Any failure drops back to raster lighting with a 4 s label,
  and retries only on P or a mode change, never per frame. That covers no
  adapter, device loss, a WebGPU error, a worker error, or no `ready`
  within 20 s. Frames outside PLAYING are idle: no jobs are dispatched,
  and the pending snapshot is released.
- **Bundle.** Nothing new in the boot graph. Realtime adds two lazy
  pieces:
  - `PathTraceRealtime` (8.7 kB gzip), WebGL only on the page side;
  - the module worker (`tracerWorker`, 1.17 MB, 320 kB gzip), which
    carries its own copy of `three/webgpu`, three-mesh-bvh and the tracer.

  Vite builds workers as ES modules (`worker.format: 'es'`). The viewer
  mode still uses the shared tracer chunks from
  [09 §7](09-webgpu-integration.md#7-bundle-cost).

## 9. Limitations (why it stays experimental)

- **Noise and lag in motion.** A few samples per pixel plus a 0.2 history
  weight leave low-frequency noise and a few frames of lag on moving light
  (the torch beam).
- **First scene.** Entering realtime traces nothing for about 1 s (merge,
  BLAS, `setScene` and the first kernel compile, all in the worker). A
  vertex-layout or texture-count change still recompiles, with one GPU
  stall of about 100 ms.
- **Library internals.** The integration relies on
  `useMegakernel` (not yet public API) and on how `PathtracerBVHComputeData`
  and its proxy nodes are laid out (`_bvhData`, `_pathTracer`, the
  storage and struct proxies). Both are pinned to
  `three-gpu-pathtracer@0.0.25`. The tests pin that contract with fakes,
  and the host falls back to `setScene` and the wavefront backend when the
  internals are missing.
- **GPU sharing.** Both contexts share one GPU. The sample budget keeps the
  frame inside the engine's budget, and on the reference GPU the traced
  frame rate is within 3% of raster. A weaker GPU drops to 1 sample per
  job, and the frame rate then follows the tracer's cost.
- **Not traced:**
  - lamp flicker (lamps are steady);
  - enemies: they cast no occlusion or bounce and keep raster lighting;
  - geometry displaced in a vertex shader (e.g. `USE_BEVEL` edge bevels),
    which is traced undisplaced;
  - the raster look's stylised terms: the classic cel look loses its bands,
    because the traced lighting replaces the whole term.
- **Dark areas.** Areas with no lamp within 14 m get only what light
  reaches them physically, which is often nothing.
- **Desktop WebGPU only.** It depends on a secure page, module workers with
  WebGPU, and a capable GPU.

## 10. What would make it real

1. **Option B:** the deferred pipeline on `WebGPURenderer`. That removes the
   readback and the second device, lets the tracer write straight into the
   lighting target, and lets G-buffer normals and motion drive a proper
   SVGF.
2. **A custom path-tracing material or camera ray** that skips camera-
   segment NEE, giving an indirect-only term (option E). The raster keeps
   direct light, shadows and flicker, and the traced GI becomes the part
   that needs few samples.
3. **Light importance sampling** (ReSTIR-class). The tracer picks one light
   uniformly (`LogicKernel.js:188-196`), which is the dominant noise source
   with 9–64 panels.
4. **Incremental scene updates upstream.** The rebuild is already off the
   main thread and keeps the compiled kernel (§6). An upstream partial
   TLAS rebuild, or per-chunk buffer ranges, would cut the remaining
   100–220 ms worker build and the full buffer re-upload per rebuild.

## 11. Tests

| Suite | Covers |
| --- | --- |
| `render/__tests__/pathtrace-realtime.test.js` | Trace size (aspect, cap, 16-texel rows); filter schedule by sample count; blend slot lifecycle (reserve → snapshot → accept/refuse/cancel, no leaks); disabled A/B runs no traced pass; blend state (straight alpha, dst alpha kept); `DeferredRenderer` hook order; streaming policy and world key; the page client against a fake worker (megakernel init, failed start, mirrored scene then one job per snapshot, convergence stop and resume, ≤ 2 jobs in flight, sample budget, torch re-send, worker error → raster); facade realtime mode (loads on PLAYING, per-frame drive, P A/B, failure without per-frame retry, mode switch releases) |
| `render/__tests__/pathtrace-worker.test.js` | Chunk records and the merge (a real chunk baked to world space with every triangle kept, part colour, mirrored winding and normals, world UVs, vertex spans, attribute packing); `SceneMirror` (shared geometries, signatures, release after unused builds, live material descriptions, bottom-up texture pixels and versions); `TracerHost` with a fake tracer (megakernel settings, queueing before ready, scene build with area lights and torch, accumulation and `continued`, torch re-aim, wavefront steps, background merge, failed start, empty scene, swaps after the first scene); `swapScene` against the library's proxy-node semantics (placeholder refusal, buffers moved into the compiled nodes, recompile on a layout or texture-count change) |
| `render/__tests__/pathtrace-proxy-scene.test.js` | Opening-aware chunk selection, panel and torch lights, plus 09's proxy tests on the persistent material cache |
| `core/__tests__/settings.test.js`, `ui/__tests__/settings-panel.test.js`, `core/__tests__/engine-family.test.js` | The three-way setting, migration, select UI, and the Engine calling `afterRender` after each deferred frame without freezing |

The suites above pass (136 tests), and so does `oxlint` on the path tracer. GPU
behaviour is verified live in §6–§7, in the dev server and in the
production build.
