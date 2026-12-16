# Yellow Rooms

A deterministic, infinitely streamed first-person liminal-space game built with
Three.js and Vite.

## Run locally

```bash
npm install
npm run dev
```

## Explore the rebuilt maps

Choose a map and seed on the title screen, then open **New Worlds**. You can
also append `?world=office&seed=0&level=1` to the local URL. This catalogue has
17 procedural families. Each exit builds the next multi-storey level. **Enter
the Rooms** starts survival. **Explore** keeps the machinery running without
the hunter or changes to a saved game. Press **I** and choose **Two routes**
to compare walks through a single seed. Use **Section** for stacked floors.

The default title, `?family=` URLs and the map editor still use the classic
streaming engine. See [New Worlds](docs/spatial/README.md) for the web
runtime, per-map design and [validation commands](docs/spatial/validation.md).

## Verification

Useful verification commands:

```bash
npm test
npm run audit:world
npm run review:structures
npm run report:liminal
npm run report:families
npm run lint
npm run build
```

`review:structures` bakes complete multilevel structure volumes (each family's
landmark plus one catalog volume per size class, sewer included) across seeds
and applies the map editor's structure audit; see [Map Editor](docs/map-editor.md#multilevel-structures).
`report:families` measures, from layout alone, how different the map families
are (centroid effect sizes, confusion matrix, same-seed seam agreement).
`report:liminal` measures every family and the editor's prototype map kinds
with the liminal metrics (loops, dead ends, space-syntax integration,
darkness and its clustering, sightlines, repetition); see
[the research update](docs/liminal-horror-design.md#research-update-2026-09-26-liminality-horror-layout-and-new-map-kinds).

The checked-in performance probes are report-only unless explicit
`--budget-*` options are supplied:

```bash
npm run benchmark:map-families
npm run benchmark:streaming -- --family office --chunks 1
npm run benchmark:render-scene -- --family office --profile high
npm run benchmark:render-scene -- --family office --profile high --models glb
```

The browser checks run against a production build using a temporary profile.
Set `CHROME_PATH` to the Chrome executable. The runner defaults to
`/usr/bin/google-chrome` and writes to `reports/browser-check` unless
`YR_RESULTS` is set. See [execution evidence](docs/refactor/execution.md)
for the optional GPU, world comparison, and video trials.

```bash
npm run build
npm run check:browser -- --full
npm run check:browser -- --routes
node scripts/verify-entry.mjs
```

The map-family probe measures headless generation and streaming behavior. The
render-scene probe measures Node-side prewarm cost and CPU-side scene
submission potential after visibility/detail gates; it is not a GPU or browser
frame-time benchmark.

The `--models glb` option measures the shipped furniture assets; the default
uses procedural fallbacks for historical comparisons. During development,
open `/scripts/model-gallery.html` to inspect all 26 shipped models individually
or together under studio lighting or the actual game pipeline. The gallery is
development-only and is excluded from the production build. See the
[model and engine review](docs/model-engine-review.md) for the latest changes
and measured geometry reductions.

## Music

Classic and New Worlds play two instrumental MIDI layers together. **The
Lights Stay On** runs under the theme for the active map. All 17 pairs loop
after 64 bars in 3/4 at 60 BPM. The **Audio → Music** slider controls both.
The PA fades under threat so footsteps and warnings stay audible.

See the [soundtrack catalogue](docs/soundtrack.md) for each arrangement,
its source edition and the licence. Rebuild the game files or export a folder
of combined MIDI scores for an external player with these commands.

```bash
npm run build:music
npm run build:music -- --mixes /tmp/yellow-rooms-mixes
```

## Debug tools

- `F2` — debug panel with four tabs (`1`-`4` to switch): **world** (top-down
  live/explore map with connectivity + seam validators, full-height multilevel
  structure/audit readouts, and the `map click` control to place the stalker or
  teleport the player), **light** (buffer channel viewer,
  live uniform tuning, pass isolation/timing, one-click `copy values`, and an
  isolated light room), **ai** (Stalker, Pursuer, and Husk inspectors, live
  params, 3D gizmos), and **perf** (fps, frame-time sparkline, draw calls,
  memory).
- `F3` — freeze/unfreeze the sim while the panel is open.
- `` ` `` (backtick) — cycles the **FPS MONITOR** setting (Settings →
  Graphics): off → fps counter → fps + stats (slowest frame, complete-frame
  draw calls, memory). It counts submitted draws. Browser presentation can
  be slower, for example under GPU or compositor load.
- `?touch=1` / `?touch=0` — force the touch or desktop UI tier.

The full F2 toolbox and its map/editor dependencies load on the first F2 press,
not in the initial game module graph. Both performance readouts aggregate all
passes in the deferred frame rather than reporting only its last fullscreen
pass.

## Blender assets

Open [Yellow Rooms.blend](assets-src/library/Yellow%20Rooms.blend) in Blender.
The [library guide](docs/blender-library.md) maps the 65 shipped models and
138 additional studies to their source scenes, catalogs and render sheets.

## Rendering and runtime quality

The deferred renderer supports physical and Classic shading with analytic
lamps, flashlight and fog. Post-process targets omit unused depth attachments,
non-overlapping half-resolution effects share compatible scratch storage, AO
and shadow masks use filtered `R8`, view normals use `RGBA8` beside the HDR
color attachment, and the outline reuses the expired lighting target. A
4K-equivalent backing-pixel ceiling prevents Retina/5K windows from multiplying
every deferred attachment without bound.

[Graphics presets and looks](docs/graphics-tables.md) are generated from the runtime definitions.
Graphics presets also select an explicit `worldDetail` profile. The profile
keeps each streamed chunk and complete tall-structure vista under the existing
visibility contract, but removes decorative and then silhouette child batches
at fog-coupled horizontal chunk rings. Static chunk transforms are frozen after
mounting, and floor-aware lamp queries address only nearby keyed chunks while
preserving stair and tall-structure spill rules. Title and pause backdrops
animate at up to 30 FPS and hold the settled frame after eight and three
seconds respectively. Input stays live. The disposable title world synchronously
prewarms only its fog-visible radius-2/current-floor seed, then fills the normal
streaming box within the per-frame count/time budget; playable levels retain
the full ready-before-control prewarm. An inline boot
screen (`index.html`, driven by `src/ui/bootLoader.js`) paints before the
bundle arrives and lifts off the first drawn title frame once the Blender
models have settled (capped at 2.5 s), and menu entries into a level cut to
the NO-CLIP card while chunk generation and lighting yield between slices.
The card remains through a first draw. BACK TO TITLE cancels a pending entry.
Use `?entry=sync` for the synchronous control. Direct calls to `startRun`
and capture replay also retain synchronous loading. See
[Lighting & Rendering Pipeline](docs/lighting-pipeline.md) for the exact pass,
detail-profile, instrumentation, and benchmark contracts.

### Camera, readability and performance checks

**Frame Rate Limit** starts at 60 FPS on new profiles. Saved limits, including
Off, survive upgrades. On a 144 Hz display, **½ Refresh** targets 72 FPS.
Auto uses the selected cadence to budget GPU work.

In the physical looks, **Advanced settings → Window Light** filters each
lamp through the frame, glass and blinds it crosses. Moving a lamp in a
generated room changes where the light falls. In **Semi-realistic** the
player also casts a soft shadow under fixtures. The handheld flashlight
stays clear of the player's body.

**Reflections → Local** shows visible ceiling panels on glossy finishes
and glass even when the lamp lies outside the camera view. **High** also
reflects nearby geometry visible on screen. **Shaft Resolution → Auto**
reduces the cost of filtered light shafts on large displays while keeping
the rest of the frame sharp.

After a production build, `npm run check:browser -- --lighting` exercises
source movement, shadow blockers, glass and reflections in an isolated
room. See [Window light and reflections](docs/lighting-pipeline.md#window-light-and-reflections).

**Reduce Flicker** softens tube changes and replaces animated transition and death static with a steady fade.
**Noise Off** also removes that static. For recording, **Camera Texture → Light** limits sensor noise and
distress grain while preserving the vignette. **Footstep Captions** describes real footsteps above or below
the player. The STARE prompt warns when keeping the beam on the Stalker will stop freezing it.
Surface and decal detail can be set separately. They take effect on the next level load.

[Verification results](docs/refactor/verification-results.md) include browser checks, the video comparison,
measured resource limits and open device tests. In a local test build, `?landmarks=1` previews optional
material treatments. Remove the parameter to get the normal materials. The trial does not edit saved maps.

### Experimental WebGPU path tracing

Open **Settings → Advanced settings → Experimental → WebGPU path tracer**.
The default is **Off**. Graphics presets leave this choice alone. Reset
Defaults turns tracing off and restores the Balanced tracing budget.

- **Viewer** freezes play when you press **P**. Look around or toggle the
  flashlight, then hold still to refine the image. The counter shows
  samples per pixel. Press **P** again to return, even during startup.
- **Realtime** traces light from nearby fixtures as you play. Your
  flashlight and its shadows respond immediately. Press **P** to compare
  with regular lighting and again to resume tracing.

Start with **Balanced**. Choose **Performance** to reduce GPU load or
**Quality** for more pixels and longer light paths. Expect some grain
while moving. Both modes use the same camera, enemies, emissive signs,
fog and color grading as regular play.

Use a desktop browser with WebGPU and worker support over HTTPS or
localhost. The menu explains missing support. If the device fails during
play, the game returns to regular lighting. Press **P** to retry. With
the setting off, the game loads no tracer worker and requests no adapter.

See the [implementation, research and verification notes](docs/pathracer/11-shared-lighting.md)
for the render pipeline, quality budgets and known limits.

### Experimental: liminal maps (off by default)

Settings → MAPS → **EXPERIMENTAL MAPS** adds the 12 liminal map families
(Stairwell, Night Lot, Showroom, Poolrooms, Library, Suburb, Terminal,
Theater, Playplace, Train, House, Funhouse) to the title MAP picker, under
EXPERIMENTAL. Their profiles stay disabled in the shipped config, so this
toggle is how a production build plays them. Their layouts are not pinned by
goldens yet: a seed may build a different world after an update.

- A shared `?family=<id>` link opens that world only while the setting is on;
  otherwise it opens office.
- Turning the setting off mid-run keeps the running world (RESTART and TRY
  AGAIN stay in it). The title picker then offers the shipped families only.
- In development, `?forceFamily=all` does the same for one page load without
  saving the setting.

## World generation

The world is generated reproducibly from a text seed. The headless generation
pipeline produces thin-wall `ChunkData`; rendering, collision, AI, minimap, and
debug tools all consume that same topology.

### Current architecture (world-gen version 28)

Office remains the default. All five shipped profiles are enabled and can be
selected on the title screen or with `?family=<name>`:

| Family | Current spatial identity | Its procedural structures (small · medium · large) |
| --- | --- | --- |
| `office` | Irregular room districts, bullpens, dogleg galleries, waiting loops, bounded halls and tall atria | stair halls, glazed light wells, sunken bullpens · light courts, twin voids, plant mezzanines · bureau great halls, carceri atria |
| `hotel` | Long double-loaded guest wings of small uniform rooms, transverse halls, reception halls and its own taller atria | open-well grand stairs, service cores, ballrooms · Portman atria, motel courts · grand and ribcage atria |
| `sewer` | Dry interceptor galleries, collector confluences, bypass rings and manhole stairs | drop shafts, weir chambers, maintenance stairs · cisterns, surge chambers · pump octagons, pressure tanks, stepwells |
| `tower` | Broad galleries around huge service cores with 3-wide district mouths, naves, courts and skybridges | service shafts, stair cores, drop galleries · carceri naves, split-level car parks · highwalk podia, panoptic wells, megastructure wells |
| `lattice` | Service alleys, open utility yards and booths, five-floor catwalk districts | stair pylons, gantry crossings, terrace steps · escalator spines, hanging decks · rooftop networks, module hills, abysses |

Version 26 gives every family its own **skeleton**. Zone maps, district
edges, door positions, stair shafts, lamp grids and room modules no longer
coincide between families for a seed; before this, Office and Hotel shared
every atrium and stair. Version 26 also adds a per-family **structure
catalog** of 39 procedural small/medium/large multi-storey volumes. Every one
has its own stairs on every slab, guarded voids, and storeys that each connect
to the surrounding floor. Tower and Lattice gained generic stairs between
their landmarks. `npm run report:families` measures how different the
families' layouts are. Version 27 fixes Tower landmarks: every upper storey
now opens both outer gallery walks onto the surrounding ring, so no
chunk-storey is cut in two. Reusing an older seed intentionally gives a new
map.
The current generator also has per-family room catalogs and palettes,
catalog-driven furnishing, family acoustics, shared structure contracts,
hard-void death/reset rules, and release evidence for every family. See
[World Generation Architecture](docs/worldgen-architecture.md) for the current
module and runtime contract.

### Finishes and dressing

Surfaces and dressing are chosen at mesh time from the generated layout,
leaving world generation and its digests untouched. Each world draws a
**finish schedule**: coordinated floor/wall/ceiling packages per room
category, applied per storey (circulation), department (rooms) and landmark.
The schedule also brings a smooth wear field, and metal transition strips
wherever a floor finish changes. Doors, window glazing, signs, failing lamps
and furniture tint read the same room context. A department hangs one door
standard, a gallery screen shares one glazing system, a sign names the room
it serves, exit signs mark the escape route, and derelict wings fail
together. See [chapter 16](docs/engine-improvement/16-surface-variety-and-immersion.md#4-semantic-coherence-a-building-not-a-patchwork).

### Historical milestones (world-gen versions 14–15)

Version 14 made the room network the dominant world fabric while retaining the
tall architectural landmarks:

- under the shipped profile, elected special pockets are usually 1-2 chunks on
  each axis; a rare hero subset expands to 3-4 chunks, and only hero pockets
  sampled as warehouse become courts. Office margins and non-adjacent election
  cap ordinary connected non-office footprints at four chunks and hero
  footprints at sixteen instead of allowing them to merge for kilometres;
- the spawn's 3x3 chunk neighbourhood is always office and the deterministic
  spawn regression requires at least 57 of its surrounding 81 chunks to remain
  office;
- warehouse interiors are wrapped by colonnades, and pillar halls use wide bays
  with coherent monumental-grid, processional-axis, broken-bay, and court
  signatures. Genuine 2.2-unit piers keep their size in rendering, collision,
  AI sight/path smoothing, placement, and maps;
- expressive-range diagnostics now produce a separate architectural verdict
  from room share, longest open run, and largest open component, beside the
  existing connectivity and seam score.

The retained tall-landmark system provides:

- one canonical root-seeded structure per horizontal district and vertical
  band, using a default 17-floor vertical period and a deterministic
  district-specific base phase, so landmarks do not all begin on the player's
  current layer; the 22x6-cell footprint necessarily crosses exactly two
  adjacent chunks and height is chosen deterministically from 4–15 storeys;
- landmark top floors are capped inclusively at floor 64 (`cy = 64`); ordinary
  generated floors, stairs, and streaming remain unbounded above and below;
- two structure kinds: **bridged** atria retain long, guarded decks on
  alternating upper floors, while **openVoid** shafts leave every intermediate
  slab open and contain no bridge; their top gallery terminates in a guarded
  axial overlook down the complete shaft;
- matching floor/ceiling masks, seam-continuous bridge decks and support beams,
  connected galleries, and plan-aware approaches reserved before office room
  allocation;
- observation windows on every real upper perimeter wall beside the owning
  void, with rails only on bridge flanks; the bottom hall has a solid floor and
  deliberately has no windows or rails, preserving an uninterrupted view up;
- structure-aware rendering, light spill, grounding, and streaming: ordinary
  vertical loading stays local, but a visible structure keeps both chunks and
  its complete base-to-top stack available for the long vertical vista;
- arbitrary-mask slab fascia meshing, void-aware navigation/minimaps, and
  layered audits that validate every structure slice, bridge seam, window,
  guard, and descriptor across the complete 4–15-storey volume.

It retains the earlier hierarchical generation system:

- deterministic stacked floors with shared slab contracts and walkable stairs;
- plan-aware office stair lobbies reserved before rooms and routed into the
  district circulation graph;
- column-stable stair-layout transforms that add variety without allowing the
  up/down stamps on one floor to overlap;
- normalized stair tuning, exact layered integrity audits, and stale-safe 3D
  streaming/navigation queues;
- a domain-warped field that characterizes bounded landmark courts as pillar or
  warehouse spaces without replacing the continuous office-room fabric;
- portal-first 3x3-chunk office districts with routed circulation, room
  allocation, explicit doors/wide passages, and plan-level validation;
- semantic cell, space, and passage metadata instead of raster-inferred doors;
- global structural warehouse bays and deterministic connectivity repair;
- independently keyed fixture/dead-lamp rolls and circulation-aware lighting;
- deterministic plan caching with defensive public snapshots.

Ambient horror pacing also has a deterministic first director slice: distant
fake-out sounds wait for a recovery period, never compete with visible/nearby
threat or a real cross-floor footfall, and sometimes abstain entirely. The same
level seed reproduces the same cue opportunities without affecting generation.

The interior architecture layer dresses the generated topology for rendering
(deterministic from global coordinates):

- redesigned joinery: stepped architrave door casings with back-bands, corner
  blocks, plinths and caps; two-panel / three-panel / louvered door leaves
  with kick plates; gallery windows with aprons and cross, single-bar, or
  venetian-blind glazing;
- interior dressing: baseboards and crown molding on every full-height wall,
  stepped bases and capitals on every post and monumental pier, brass
  threshold strips under doors and wide mouths, and ribbed radiators with
  feet and inlet pipes under the windows;
- wayfinding and occupation props: housed emissive exit signs over a subset
  of doors, hanging amber blade signs with frame rails in corridors and
  lobbies, slatted ceiling vents, wall clocks with hands, framed notice
  boards with pinned papers, and glazed corridor extinguisher cabinets.

Version 15 added collision-real furniture and semantic room roles:

- desks, chairs, conference tables, cabinets, copiers, water coolers, plants,
  and server racks occupy cells as `COLUMN_FURNITURE` navigation blockers;
  enemies, minimaps and audits treat them as blocked while the player sweeps
  each piece's precise AABB, and placement is verified to never sever a room;
- district plans elect per-space roles (meeting / break / copy / archive /
  server / storage) from each room's stable id and size, compiled into
  `ChunkData.spaceRole`; roles drive furniture composition and wall props —
  break rooms always get the water cooler and a pinned notice board, server
  rooms get rack rows and caution plates — while a quarter of ordinary rooms
  stay deliberately bare.

### Map-family profiles

Version 18 introduced the bounded **sewer**, **tower**, and **lattice** profiles.
Version 23 added **hotel**, and version 24 expanded **lattice**. Selection and
activation remain separate: selecting one profile does not enable, disable, or
otherwise change another profile. Missing selection uses office; unknown,
disabled, or incomplete explicit selections fail before family geometry or
descriptors are emitted.

Use the canonical config helper instead of hand-assembling a profile. It
returns a mutable clone, selects only the requested family, and preserves every
unrelated enable flag:

```js
import { worldConfigForFamily } from './src/world/mapFamily.js'

const sewerConfig = worldConfigForFamily('sewer')
const towerConfig = worldConfigForFamily('tower')
const latticeConfig = worldConfigForFamily('lattice')
const hotelConfig = worldConfigForFamily('hotel')
```

Pass the selected config to the headless generator or assign it as the runtime
world config before starting a level. The helper does **not** bypass a disabled
profile or its release gate.

#### Family audit commands

The office row is mandatory in every invocation and alone owns the `0.75`
office-share floor. Every enabled emitter is also audited. `--family`
additionally forces a named row when its release profile is disabled; it does
not filter out other enabled families.

```bash
npm run audit:world -- --family sewer
npm run audit:world -- --family tower
npm run audit:world -- --family lattice
npm run audit:world -- --family hotel
npm run audit:world -- --family all
```

Use the final command for the complete release view. The JSON output must keep
independent `office`, `sewer`, `tower`, `lattice`, and `hotel` entries in
`familyRows`, and both `familyVerdict.ok` and the top-level `verdict.ok` must be
`true`.

#### Versioning and atomic activation

An inert configuration or code path that cannot change emitted bytes does not
require a version bump. A family's first byte-emitting activation, or any
change to an enabled family's emitted bytes, requires all of the following in
one release change:

1. a higher `WORLD_GEN_VERSION`;
2. regenerated global pins and every relevant maximum-height pin;
3. matching family representative/corpus pins and corpus metadata, including
   profile identity and seed derivation;
4. the explicit family/kind audit adapters and independent family row; and
5. for tower or lattice, passing hard void-death and deterministic-reset
   evidence. Sewer does not depend on that exposed-void safety gate.

Missing or stale evidence blocks activation. One released world-gen version
identifies one pinned byte stream: never publish different bytes under an
already released version number.

#### Independent rollback

Rollback is a release/configuration action, not a runtime family substitution.
Create the candidate config with the canonical helper; it disables only the
named non-office family, preserves unrelated passing families, and returns to
office only when the rolled-back family was selected:

```js
import { rollbackMapFamily } from './src/world/mapFamily.js'

const candidateConfig = rollbackMapFamily('tower', currentConfig)
```

If that family emitted released bytes, the config change is only half of the
rollback. Restore the exact prior byte stream together with its prior version,
global/family/relevant maximum-height pins, corpus metadata, and audit contract,
then validate it against a trusted known-passing release record:

```js
import { validateRollbackEvidence } from './src/world/familyAudit.js'

const rollback = validateRollbackEvidence({
  scope: 'family',
  family: 'tower',
  current,
  restored,
  knownPassing,
})
if (!rollback.ok) throw new Error(rollback.reasons.join(', '))
```

`knownPassing` provenance belongs to the release workflow; synthetic fixtures
are not release pins. Do not remove a family row while its emitter remains
enabled. A shared-foundation rollback must restore one complete known-passing
office profile, pair-enumeration behavior, audit schema, byte stream, version,
and pin set—partial foundation rollback is invalid. Tower and lattice are
independent emitters but retain their shared hard-void safety prerequisite.

These audits prove deterministic release contracts, not frame-time, resident
memory, rendering, or unrestricted pathfinding performance. No performance
guarantee is implied without a separately supplied measurable budget and
matching evidence.

The [documentation index](docs/README.md) separates current reference material
from the versioned design history. Generation rationale and history live in
[Map-generation research](docs/map-generation-research.md); the research-backed
horror design review is in
[Liminal-horror spatial and systems review](docs/liminal-horror-design.md); and
the v14–v15 dressing review is in
[Interior architecture and dressing](docs/design-review.md).

## Map editor

Run the standalone editor at `/editor` during Vite development or preview. A
static host must rewrite `/editor` to `/editor.html`, or expose
`/editor.html` directly. The editor can bake the five standard map families, author finite
thin-wall maps, preview shared chunk meshes, and import/export `.yrmap` files.
Its structures section loads canonical multilevel structures as complete
volumes and reviews them storey by storey — plan overlays for the floor below,
ceiling openings, stairs and lethal voids, a vertical section view, a 3D
cutaway, a live audit with located findings, drift against the generator, and
tool protection for structure-owned cells. It also authors new structures from
templates (atria, switchback stairwells, split-level overlooks, twin voids,
repetition-anomaly wings, compression-release suites), explores the infinite
world of any family and seed as a debugger (structure atlas, inspector, debug
fills, audits), runs simulations (walk distance, paths, lamp light,
isovists, a liminal-metrics report, a lighting lab) and builds prototype map
kinds (transit underpass, parking deck, dead mall, hospital ward, school at
night). See [Map Editor](docs/map-editor.md) for its exact document and
file-format contracts.

## Main generation modules

- `src/world/zones/regions.js` — room-dominant macro fabric and bounded landmark election
- `src/world/zones/officePlan.js` — district contracts, circulation, rooms,
  scoring, validation, and chunk compilation
- `src/world/border.js` — canonical shared-edge ownership
- `src/world/topology.js` — wall and column-aware safety repair for open zones
- `src/world/rooms/` — room catalogs, election, procedural shapes, and furnishing grammars
- `src/world/structures/slab.js` — canonical vertical contracts and fallback stair election
- `src/world/structures/stairStamp.js` — lobby, aperture, guard-wall, and stair realization
- `src/world/structures/contract.js` — family-neutral structure dispatch, validation, and runtime ownership
- `src/world/structures/multilevel.js` — canonical two-chunk, 4–15-storey office/hotel structure planning
- `src/world/structures/tower.js` — bounded tower/skybridge planning
- `src/world/structures/lattice.js` — terraced lattice planning and descriptor analysis
- `src/world/structures/multilevelStamp.js` and
  `src/world/structures/latticeStamp.js` — structure projection into chunk rasters
- `src/world/audit.js` — 2D seam and canonical layered-connectivity validation
- `src/world/familyAudit.js` — family completeness, activation, evidence, and rollback contracts
- `src/world/mapFamily.js` — family selection, normalization, and rollback helpers
- `src/world/mapTypes.js` — semantic cell and passage vocabulary
- `src/world/pipeline.js` — pure public generation pipeline
- `src/world/objects/` — organized section for all object definitions:
  `joinery/` (door casings + leaves, window trim), `dressing/` (baseboards,
  wall props, signs, vents), `furniture/` (collision-real piece models);
  consumed by `src/world/mesh.js`
- `src/world/furniture.js` — collision-real furniture placement (models live
  in `src/world/objects/furniture/`)

Generation is covered by deterministic golden tests, macro-plan and seam
invariants, multi-chunk wall/navigation flood tests, region-distribution tests,
semantic-door checks, and lamp statistics. `npm run audit:world` also runs the
reproducible large seed corpus and prints its worst seeds as JSON.
