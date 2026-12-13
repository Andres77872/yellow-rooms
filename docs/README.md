# Documentation

## Current improvement plan

Start with the [Yellow Rooms refactor plan](refactor/README.md) for the
11 December 2026 audit of `6a3df65` (world generator 28). It links the
[research synthesis](refactor/research.md), [proposed architecture](refactor/architecture.md),
[visual direction](refactor/visual-direction.md), [verification protocol](refactor/verification.md)
and [YouTrack backlog](refactor/backlog.md). Follow
[YR-1](https://arz.youtrack.cloud/issue/YR-1) for live progress.
The [execution report](refactor/execution.md) records the measurements, remaining
release checks, [world comparisons](../reports/refactor-2026-12-11/gallery.html) and changed files.

## Reference history

The earlier reference review used `WORLD_GEN_VERSION = 26` and the
editor and rendering sources from 2026-09-26. The map editor, liminal-horror, lighting and
furniture entries were updated on 2026-10-02 (`WORLD_GEN_VERSION = 28`) for
the twelve liminal kind-lab prototypes and their prop packs.

## Current reference

- [Engine improvement research](engine-improvement/README.md) — September 2026
  source audit and primary-source research for semi-realistic materials,
  illumination, modeling, renderer choices, performance requirements, and a
  staged refactor plan. Includes [reference projects and examples](engine-improvement/08-reference-projects.md)
  for games, rendering, animation, and content workflows. The revised plan
  (chapter 12) is implemented; see the
  [implementation record](engine-improvement/13-implementation-record.md) and
  [shadows, quality tiers and visual style](engine-improvement/14-shadows-quality-style.md).
- [Experimental path tracing](pathracer/11-shared-lighting.md) documents the
  shared WebGPU worker and deferred lighting integration, the quality
  options and the browser checks. The [original study](pathracer/README.md) reviewed
  [three-gpu-pathtracer](https://github.com/gkjohnson/three-gpu-pathtracer)
  (WebGL and the new WebGPU backend). Covers what it can and cannot do for
  this engine, a feature-by-feature fit, measured experiments (bundle cost,
  blue noise vs IGN, headless path tracing of real chunks, and a Monte Carlo
  check of the cell-graph GI), ranked integration proposals and a roadmap.
- [Model and engine review](model-engine-review.md) — September 2026 model
  polish, loading/rendering/runtime fixes, comparison metrics, visual QA tools,
  the 2026-09-22 engine architecture/runtime review, and the 2026-09-22
  audio, lighting and anime art-direction pass (with A/B measurements).
- [World Generation Architecture](worldgen-architecture.md) — map families,
  v26 family skeletons and the per-family structure catalog (39 procedural
  small / medium / large volumes), room and structure layers, cache/runtime
  behavior, audits, and current follow-ups.
- [Lighting & Rendering Pipeline](lighting-pipeline.md) — deferred passes,
  render-target lifetimes, lamp-field behavior, authored lamp tints and
  per-map palettes, graphics/detail tiers, frame-wide instrumentation, and
  render-scene benchmark scope.
- [Map Editor](map-editor.md) — editor routes, the reworked shell (tabs,
  tool rail, command palette, tooltips on every control, shortcut sheet), the
  structure catalog browser (find / stamp every family's types), document
  semantics, tools,
  multilevel structure review (section view, audits, drift, protection),
  authored structure templates, explore/debug mode, simulations and the
  liminal report, the kind lab (17 prototype kinds; how to write one; the
  FloorPlan helpers; per-map palettes, level labels, lamp tints, props and
  stacked furniture cells), the 2026-09-26 structure review findings, and
  the version-1 `.yrmap` binary layout with its optional sections.
- [Furniture asset pipeline](furniture-pipeline.md) — Blender → GLB build for
  the collision-real furniture kinds and the box-builder fallback contract,
  the generic pack builder (`build_pack.py`, manifest schema 1), and the
  twelve prop packs of the liminal kind-lab maps (registry, loaders, tests).
- [Enemy asset pipeline](enemy-pipeline.md) — Blender → GLB build for the
  Stalker, Pursuer, and Husk figures: analytic skinning, authored clips, the
  AI-driven animator, and the capsule-fallback contract.

## Versioned design history

- [Map-generation research](map-generation-research.md) — the v7–v14 planning
  and expressive-range research. Its current-status note identifies which
  follow-ups shipped later.
- [Liminal-horror spatial and systems review](liminal-horror-design.md) — the
  research basis, v14 direction, and historical v18 MVP boundary, followed by
  current v24 status annotations and the 2026-09-26 research updates (liminal
  properties, horror layout rules, metrics measured per family, the lighting
  lab, prototype map kinds, ranked generator recommendations, and the v26
  structure catalog with its verticality rules and measured family
  distinctness). The 2026-10-02 update adds measured rows for the twelve
  liminal kind-lab prototypes and their gaps against each map document's
  targets.
- [Liminal maps research](liminal_maps/README.md) — 2026-10-01 research on
  twelve new map types (one document each), the shared engine systems they
  need, anomalies and threats, alternates, and the Blender production plan
  and asset manifest. All twelve now exist as editor kind-lab prototypes.
- [Interior architecture and dressing review](design-review.md) — the v14–v15
  implementation record, with a source-path and feature-status map for v24.

Source code and tests are authoritative when a historical section describes an
older release. The current generator version lives in
`src/world/constants.js`; active profile defaults and release evidence live in
`src/world/config.js`.
