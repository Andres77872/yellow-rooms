# 09 — WebGPU integration (experimental, off by default)

Date: 2026-09-28, after the research in chapters 01–08. Subject:
`three-gpu-pathtracer@0.0.25`, published to npm at 12:24 UTC that day, the
first release that ships the WebGPU backend (`three-gpu-pathtracer/webgpu`).

This chapter records what changed when the plan moved from the WebGL tracer
(npm 0.0.24) to the WebGPU tracer. It covers what was built, how it is gated,
what it costs, and what was verified.

> **Later the same day:** a REALTIME mode followed. It puts path-traced
> lighting into the running game's render, and is covered in
> [10](10-realtime-integration.md). The setting described in §3 became the
> three-way `pathTracer: 'off' | 'viewer' | 'realtime'` (still `'off'` by
> default; a stored `webgpuPathTracer: true` migrates to `'viewer'`). The
> checkbox became a select. The proxy builder gained a merged layout and
> opening-aware chunk selection, so the viewer's scene at spawn is now
> 122k triangles instead of 167k.

## 1. What changed upstream

| | Research (0.0.24) | Now (0.0.25) |
| --- | --- | --- |
| WebGPU backend on npm | No (`src/webgpu` absent) | **Yes**: `exports["./webgpu"] = ./src/webgpu/index.js` |
| Peer `three` | `>=0.180.0` | `>=0.185.0` |
| Peer `three-mesh-bvh` | `>=0.7.4` | `>=0.9.15` |
| Peer `xatlas-web` | `^0.1.0` | `^0.1.0` (still not optional; npm installs it; nothing imports it) |
| Deprecation warnings on r185 | `THREE.Clock`, `maxLeafTris` (E1) | **None** on the WebGPU path |

[01 §2](01-library-overview.md#2-two-implementations-and-which-one-you-actually-get)
and [08](08-roadmap-and-risks.md) assumed that the WebGPU tracer "is not on
npm". That is no longer true. The roadmap's stage 5 ("WebGPU swap") no longer
waits on upstream. The P1 reference view was therefore built **directly on
the WebGPU backend**, which skips the deprecated WebGL tracer entirely.

## 2. Dependency migration

`package.json` (dependencies, pinned exactly because the API is moving):

| Package | Before | After | Why |
| --- | --- | --- | --- |
| `three` | `^0.185.0` (0.185.0 locked) | `^0.185.1` | The release upstream develops and tests the tracer against; satisfies `>=0.185.0` |
| `three-gpu-pathtracer` | — | `0.0.25` | WebGPU backend |
| `three-mesh-bvh` | — | `0.9.15` | Peer `>=0.9.15`; also provides `three-mesh-bvh/webgpu` |

three stays on r185. r186 is a separate migration with its own checklist
(`docs/engine-improvement/04`), and nothing here requires it. `npm audit`
still reports 4 advisories. All of them are in existing dev tooling (vitest,
postcss, nanoid) and none in the new packages.

## 3. What was built

A path-traced view of the player's current frame, rendered by
`WebGPUPathTracer` in its **own WebGPU context** on a second canvas laid over
the WebGL2 canvas. The deferred renderer is **not** migrated. The two
contexts share nothing but CPU-side scene proxies.

| File | Role | In the boot bundle? |
| --- | --- | --- |
| `src/render/pathtrace/webgpuSupport.js` | `navigator.gpu` / secure-context / touch gate; adapter request with the two buffer limits the tracer needs (`maxBufferSize`, `maxStorageBufferBindingSize`, as upstream's example does) | Yes (no three import) |
| `src/render/pathtrace/LazyPathTraceView.js` | Facade in the style of `core/LazyDebugMode.js`: the P key, the freeze flag, the status label, lazy `import()` of the view, failure handling | Yes |
| `src/render/pathtrace/PathTraceView.js` | `WebGPURenderer` + `WebGPUPathTracer`, camera sync, adaptive stepping, sample readout, disposal | **No** (lazy) |
| `src/render/pathtrace/proxyScene.js` | Mirrors resident chunks and lamps into a stock scene (see §4) | **No** (lazy) |

### Gating: experimental and off by default

- **Setting.** `webgpuPathTracer: false` in `core/Settings.js` `DEFAULTS`. It
  is coerced to a boolean on load and set, is not a graphics key (no preset
  can switch it on), and RESET DEFAULTS switches it off.
- **UI.** Settings → ADVANCED SETTINGS → **EXPERIMENTAL** →
  **WEBGPU PATH TRACER (P)**. Without WebGPU, in an insecure context, or on
  touch devices, the box is unchecked and locked, and its tooltip says why.
  The stored opt-in is kept for a browser that has WebGPU.
- **While off.** Nothing WebGPU loads. P is not consumed. No adapter is
  requested. Verified in the browser: only `LazyPathTraceView.js` and
  `webgpuSupport.js` are fetched.
- **While on.** P during PLAYING opens the view. P again, pause, death or
  quit closes it. Switching the option off disposes the WebGPU context.

### Lifecycle

1. P: the world freezes immediately (`Engine._animate` treats
   `pathTrace.active` like the F2 freeze). A label shows
   `STARTING WEBGPU …`.
2. First open: the lazy chunk loads, an adapter is requested, and
   `WebGPURenderer.init()` runs. If three falls back to its WebGL 2 backend,
   the view refuses to run (`backend.isWebGPUBackend`).
3. `BUILDING SCENE …` paints, then the proxy scene is built and
   `setScene()` runs (synchronously; see §6).
4. Live: the Engine skips the deferred frame entirely. Each engine frame
   issues an adaptive number of `renderSample()` calls (§5). Mouse look
   still turns the camera, and every turn restarts accumulation and re-aims
   the torch.
5. Close: the canvas is hidden and the tracer paused. The context stays warm
   for the next P. Dynamic resolution ignores the frozen period and flags the
   first raster frame back as a hitch.

Failures (no adapter, the WebGL 2 fallback, device loss, uncaptured WebGPU
errors) close the view and unfreeze the game. The label shows
`PATH TRACER UNAVAILABLE · <reason>` for 4 s, and the next P retries from
scratch.

## 4. Proxy scene

The tracer only understands Standard/Physical materials and stock lights,
and it **writes into what it is given**. `setScene()` attaches a BVH to every
geometry and, with `generateMissingAttributes`, adds attributes. The
tracer's camera setup also switches the camera it receives to WebGPU clip
space. So:

- **Geometry** is cloned once per source geometry and cached in a
  `WeakMap` across opens, clone BVHs included. The deferred renderer's
  geometries are never passed in. A test asserts they gain no `boundsTree`.
- **Instancing is kept.** The WebGPU backend's two-level BVH consumes
  `InstancedMesh` matrices and `instanceColor` natively. Proxies share the
  chunks' instance attributes read-only. This is the decisive difference
  from the WebGL spike (E3), which had to expand 7,806 instances into
  merged geometry.
- **Materials** map through `debug/PbrReference.js`'s `mirrorMaterial`,
  now exported so both references read G-buffer materials one way. The
  source `side` is kept.
- **Chunks:** the camera's floor ±1, within 20 m of the camera
  horizontally (lamp reach plus two cells). A chunk's own `visible` flag is
  ignored, because it is the sight-culling result. Hidden detail parts are
  respected.
- **Lit panels.** Each becomes a downward `RectAreaLight` of 1.7 × 1.0 m,
  placed **1 cm below** the panel mesh. The lit-panel material becomes a
  dark non-emissive diffuser: the E3 coplanar trap. Radiance is
  `uLampIntensity / 1.7`, so on-axis intensity equals the engine's point
  emitter. Colour is `uLampColor × lampTint(...)`, the same tint `LightField`
  casts.
- **Light culling** (E3's lesson). The candidates come from
  `ChunkManager.collectLampsNear` with the camera's floor, which is the
  engine's own cross-floor spill policy (stairs, apertures, tall
  structures). The lamps within `LIGHT_RANGE` + one cell of the camera are
  kept, nearest first, at most 64. The engine windows every fixture to zero
  at `LIGHT_RANGE`, so the dropped lamps light nothing in the raster frame
  either. A first cut that took every lamp in range on floors ±1 kept 19
  lamps here, most of them behind a slab. The policy keeps 9.
- **Flashlight** (when on): a `SpotLight` at `FLASH_HAND_OFFSET` along the
  view axis. The engine's `smoothstep(cosOuter, cosInner)` cone is mapped
  onto three's `angle`/`penumbra`, with `FLASH_RANGE`, decay 2 and a 2 cm
  disc.
- **No sky.** The clear colour is black, so escaped rays add nothing.
- **Output.** The tracer's ACES tone map at the deferred frame's base
  exposure (`gradeUniforms.exposure`). The brightness is comparable, but it
  is **not** the engine's grade or look.

## 5. Throughput: the wavefront step problem

The wavefront backend advances every live path by **one segment** per
`renderSample()` call, over at most `frameBudget` path slots (default 250k).
Its pool is capped at 128 MB of path records, about 600k slots. One call
per frame, the obvious integration, is therefore far too slow at desktop
resolutions:

| Setup (1469 × 1235 = 1.81 MP, office `review` at spawn) | Min spp after 5 s | Rate |
| --- | ---: | ---: |
| `frameBudget` 250k, 1 call per frame, 18 lights | 10 | ≈ 2 spp/s |
| `frameBudget` 2^20 (pool cap applies), adaptive calls per frame, 19 lights | 97 | ≈ 19 spp/s |
| Same, with lamps from the engine's spill policy (9 lights) | 109 | **≈ 22 spp/s** |

The adaptive stepper is additive-increase, multiplicative-decrease on the
display interval, targeting 20 ms, 1–24 calls per frame. It settled around
4 calls per frame with a median frame interval of 12.6 ms. At 1024 × 640 the
same scene ran at about 90 spp/s. The world is frozen while the view is
open, so the GPU belongs to the tracer.

## 6. Measured on real WebGPU

Hardware: the Claude desktop app's built-in browser pane (Chromium 152) on
Linux, adapter `nvidia` / `blackwell`, not a fallback adapter,
`maxBufferSize` 4 GiB, `maxStorageBufferBindingSize` 2 GiB. These are real
GPU numbers, unlike E3's SwiftShader timings.

| Item | Value |
| --- | --- |
| Scene (office `review`, level 1, spawn) | 9 chunks, 127 proxy meshes, 6,394 instances, **166,946 triangles** |
| Lights | 9 panels (the engine's spill policy; every candidate within range). The first cut, without the policy, kept 19 of 156 lamps on floors ±1 |
| Snapshot (`open()`: proxies + `setScene` BVH/TLAS/atlas, warm clone cache) | **500–560 ms**, synchronous |
| Convergence | 419 spp after ~25 s at 1.81 MP; visually clean from ~200 spp |
| Camera turn | accumulation resets to 0 and restarts (131 → 0 → 27 after 3 s, torch on) |
| Resize | canvas and camera aspect follow the window (1024 × 640, aspect 1.600) |
| Console | clean in dev and in the production build (no tracer or three warnings) |
| Re-enable after disposal | a fresh context goes live again; no leaked canvases |

The production build (`vite build` + `vite preview`) was checked
separately. The same flow went live, and only then fetched the lazy chunks
listed in §7.

## 7. Bundle cost

Build chunks, minified and gzip (level 6):

| Boot graph (loaded by every player) | Before | After |
| --- | ---: | ---: |
| `three` vendor | 626.07 kB / 156.44 kB | 644.53 kB / 160.53 kB |
| `main` | 199.43 kB / 64.32 kB | 205.15 kB / 66.27 kB |
| `graphics` + `lookProfile` | 505.69 kB / 167.75 kB | 498.80 kB / 164.42 kB |
| `mapTypes` + `lampCharacter` (split out as shared chunks) | — | 7.01 kB / 3.53 kB |
| **Total** | **1,331.19 kB / 388.51 kB** | **1,355.49 kB / 394.75 kB (+6.2 kB gzip)** |

- **The vendor chunk grew 18.5 kB (+4.1 kB gzip)** because of the WebGPU
  chunks. `three.webgpu.js` imports the shared `three.core.js`, which lives
  in the vendor chunk, so the core classes it uses are no longer
  tree-shaken away. A control build without the view reproduces the old
  vendor chunk byte for byte (same hash), so the 0.185.1 patch accounts for
  none of it. Avoiding this would mean duplicating three's core, which would
  break class identity between the two renderers.
- **`mapTypes` and `lampCharacter`** are existing code that rolldown now
  splits into shared chunks, because the lazy chunks import it too. One of
  them also hosts rolldown's `__export` helper. They are preloaded with the
  entry.

| Lazy, fetched on the first P only | Minified | gzip |
| --- | ---: | ---: |
| `three-webgpu` (three.webgpu.js + three.tsl.js) | 647.76 kB | 179.64 kB |
| `pathtracer` (three-gpu-pathtracer + three-mesh-bvh) | 296.77 kB | 83.35 kB |
| `PathTraceView` (+ proxy builder) | 7.49 kB | 3.18 kB |
| `PbrReference` (shared with F2) | 1.40 kB | 0.76 kB |

`vite.config.ts` needed care here. The old vendor rule matched everything
under `node_modules/three/`, which would have put the WebGPU build in the
boot chunk. A separate group with higher priority dragged `three.core.js`
along with it (groups capture their dependencies) and made the whole WebGPU
build a boot import. The final setup has three groups:

- `three`, priority 3, which excludes `three.(webgpu|tsl).js`;
- `three-webgpu`, priority 2;
- `pathtracer`, priority 1.

Each chunk stays under the 650 kB warning limit.

## 8. Tests

| Suite | Covers |
| --- | --- |
| `render/__tests__/pathtrace-proxy-scene.test.js` | Real office chunks (seed `review#1`): chunk and lamp selection (same-floor fallback, caller candidates take precedence), instancing kept with shared instance attributes, no game geometry handed over, clone cache across builds, sight-culling flag ignored but hidden parts respected, rect-light placement (`WALL_H − 0.03`), footprint, radiance and direction, dark panel diffuser, light cap, flashlight cone mapping and re-aim |
| `render/__tests__/pathtrace-lazy.test.js` | Off by default (no load, P not consumed), freeze-then-live lifecycle, warm reopen, PLAYING/F2/repeat guards, unavailable WebGPU, close on phase change, disable releases the context, failed start and retry, device loss, listener cleanup; `webgpuSupport` gate and adapter limits |
| `core/__tests__/settings.test.js` | Default false, persistence, coercion, not a graphics key, RESET |
| `ui/__tests__/settings-panel.test.js` | EXPERIMENTAL group placement, the "what can run" refresh rule, wiring |
| `core/__tests__/engine-family.test.js` | Engine boots with the option off, routes the setting, freezes while active, skips the deferred frame only while live |

The full suite passes (127 files, 1,549 tests), and so does `oxlint`. The
render itself is GPU-dependent and stays out of Vitest, like the PassTimer
evidence. §6 is its evidence.

## 9. Known limitations (why it stays experimental)

- **The look is not the game's.** ACES at base exposure: no auto exposure,
  grade, fog, bloom or cel shading. Lit-panel faces read dark (area lights
  are invisible to camera rays). Other matID 1 emissive fixtures blow out
  to white.
- **Static snapshot.** Streaming, lamp flicker, enemies and skinned meshes
  are not represented. Enemies are excluded. The snapshot is taken on open.
- **Radiometry.** The tracer does not window fixtures at `LIGHT_RANGE`. The
  engine's diffuser profile is approximated by the rect light's cosine
  falloff. The flashlight has no PCSS-sized source.
- **Main-thread cost.** Opening blocks for about 0.5 s (`setScene` is
  synchronous on the WebGPU backend; the WebGL backend's worker BVH is gone).
- **No denoiser or upscaler.** `OIDNDenoiser` needs `oidn-web` plus about
  1.8 MB of weights, and `FSRUpscaler` needs `@pmndrs/upscaler`. Neither is
  installed.
- **Desktop only.** Touch is excluded, as the risk register requires.
- **Not yet a calibrated reference.** P1's A/B views, region ratios and
  evidence JSON are not built. This is the viewer, not the report.

## 10. What this unlocks

- **P1** can proceed on WebGPU without ever depending on the deprecated
  WebGL class. The remaining work is the P1 comparison UI: split and
  difference views, region ratios, evidence JSON.
- **P1b's** Node-only GI report stays WebGPU-independent. It uses
  `three-mesh-bvh`, which is now a dependency anyway.
- **P6/P8** (bakes, photo mode) have a working WebGPU context to build on,
  plus OIDN once it is added.
