# World Generation Architecture

Updated on 2026-10-01 for world-gen version 28. This documents the current
module layout and runtime performance model; `design-review.md`,
`liminal-horror-design.md`, and `map-generation-research.md` preserve the
versioned design history.

## v28 — whole plan outlines

**The problem.** With the walls rounded (`lighting-pipeline.md`, "Rounded
edges"), every free wall end reads as a deliberate blade. A layout census
(12 seeds, 6×6 chunk patches, cy 0 and 1, inner 4×4 analysed) found that
most exposed ends were not planned. They were left behind by late carves:

| exposed ends per chunk | office | hotel | sewer | tower | lattice |
|---|---|---|---|---|---|
| v27 | 3.64 | 5.37 | 0.74 | 2.24 | 1.65 |
| v28 | 1.12 | 2.39 | 0.20 | 1.31 | 1.18 |

The v28 row comes from 6 seeds. An exposed end has no door lintel, stair
guard or framed mouth.

**The fixes.**
- **Stair halos open only their interior**
  (`ChunkData.carveRect(..., { ring: false })`, `structures/stairStamp.js`).
  - Office plans already reserve and route the halo rect. Sewer walls it as
    a pocket.
  - Opening the halo's outer ring as well cut the bordering side of every
    neighbouring room down to dangling ends. That caused about 62% of office
    exposed ends.
  - In sewer it also exposed the rock mass. Unwalled rock faces dropped from
    18.7 to 1.5 per chunk, and every remaining one is in a chunk that also
    holds a catalog structure (1,024 chunks measured).
  - Connectivity is unaffected. The strip cells were reachable before the
    carve, so the ring edges they were reached through are still open, and
    any path across the strip re-routes through the opened halo band.
  - The halo rect is now one helper, `stairHaloRect` in `structures/slab.js`.
    It was computed three times (stamp, office plan, sewer).
- **Paired doors stay doors** (`zones/officePlan.js carveConnection`).
  - Before, an opening next to an existing one always merged with it into a
    wide mouth. When a party wall met the shared vertex, that left the party
    wall ending as a bare blade in a two-cell gap (56% of hotel exposed
    ends).
  - Now the two openings stay two framed doors, as long as each keeps a wall
    of its own line beside it. A third door in a row still merges.
- **Room-shape cuts are at least 2×2** (`rooms/shapes.js`). Corner exchanges
  no longer leave one-cell jogs or one-cell-wide arms. Office S-jogs dropped
  from 1.67 to 1.38 per chunk.

**Evidence.**
- `stairs.test.js` floods a 12×12×5 patch as one graph. It now starts from
  the walkable cell nearest the hub, because furniture can stand on the hub
  itself.
- `district-plan.test.js` allows side-by-side doors only where a party wall
  splits them.
- Every golden, family representative and family corpus digest is re-pinned.
- `npm run audit:world -- --seeds 200 --radius 2 --wide-seeds 4 --wide-radius 6`
  passes, with the same verdicts as v27.

**Deferred.** Structure stamps (`multilevelStamp.js`, `catalog/stamp.js`)
still open their footprint ring. Keeping it closed removes most of the
remaining Hotel and Tower exposed ends. It also changes how open an atrium is
to its surroundings, so it is a design decision, not a fix.

## v27 — one walk per Tower landmark storey

**The defect.** On a Tower landmark's upper storeys, rails guard every court
edge and the long outer walls are glazed. Each participant opened its end
wall onto the ring only at the two stair-corridor rows. So the gallery walk on
the far side of a participant's stair halo reached the ring only through the
other participant's chunk. Two cases hit this:
- a split or overlook court's second long side, wherever the chunk has no
  transfer gallery or terrace;
- the nave's one-row side (the deck sits one row off centre, so one side of
  the three-row void keeps a single row).

Streaming and the layered audits saw the pair as connected, but the
chunk-storey on its own was two components. Example: seed `hashStr('exit-20')`,
chunk (−10, −1, 0), where the south walk of a nave deck floor was cut off.
Across 275 landmarks in 25 seeds, 628 of 1,650 Tower chunk-storeys (38%) were
split, in every form. The v24 nave had the same defect.

**The fix** (`towerRoomOpenings` in `structures/multilevelStamp.js`). On every
upper storey, each participant also opens its end wall at both outer gallery
rows, the rows along the footprint's long walls. No form ever voids those
rows, so each walk now meets the ring inside its own chunk. The end-wall
windows at those rows become wide mouths. Nothing else changes: the base
hall, voids, deck, rails, stairs, sockets and the descriptor stay the same.

**Evidence.** `__tests__/tower-architecture.test.js` pins the `exit-20` chunk.
It also requires `countChunkComponents(data, true) === 1` for all six
chunk-storeys of every landmark in a 16-seed scan that covers every form on
both axes. The 275-landmark corpus above now has no split storey, and neither
does a wider scan of 2,524 landmarks (15,144 chunk-storeys, 121 seeds, 17×17
chunks × 17 floors). v27 re-pins every golden and every family's
representative and corpus digest; only Tower geometry moved.

## v26 — family skeletons and the structure catalog

**The problem v26 fixes.** v25 gave each family its own interior plan, but the
frame around it was still shared. For one seed, Office, Hotel, Tower and
Lattice drew the same zone map, district edges, door positions, stair shafts
and lamp grid (border contracts, zone election and lamps never read the
family). Office and Hotel even shared every atrium and stair. Tower's
landmarks covered 0.7–2.8% of chunks and Lattice's 12–30%, so most of those
maps were a flat room-and-corridor fabric. `npm run report:families`
(`scripts/family-distinctness.mjs`, features in `src/world/familySignature.js`,
layout only) measured it:

| pair | v25 effect size | v25 seam κ | v26 effect size | v26 seam κ |
|---|---|---|---|---|
| office~hotel | 0.34 | 0.77 | 1.38 | 0.10 |
| office~tower | 1.61 | 0.78 | 1.59 | −0.14 |
| office~lattice | 1.42 | 0.69 | 1.93 | −0.15 |
| hotel~tower | 1.92 | 0.79 | 2.84 | −0.12 |
| hotel~lattice | 1.64 | 0.69 | 2.84 | −0.09 |
| tower~lattice | 1.14 | 0.70 | 1.89 | −0.13 |
| any pair with sewer | ≈ 16.9 | 0.00 | 5.6–6.1 | ≤ 0.03 |

Effect size is the centroid distance in pooled standard deviations across 17
layout features. Seam κ is Cohen's kappa of the chunk-seam wall/opening
states at the same seed and coordinates (0 = unrelated skeletons, 1 = the
same). Nearest-centroid accuracy from layout alone rose from 86% to 95% over 8
seeds × 2 windows × 3 floors. The sewer effect sizes dropped from ≈ 17 only
because v26 gives every family real verticality; sewer is still by far the
most distinct. `__tests__/family-distinctness.test.js` guards the
result: κ < 0.3 and effect > 1 for every pair, accuracy > 0.8.

**Family skeletons** (`FAMILY_SKELETONS`, applied by `worldConfigForFamily` in
`mapFamily.js`). Every non-office family re-keys all of these shared random
streams: the zone field and landmark placement, border seams, district
portals, stair slabs, the atrium planner, lamps and pillar landmarks. Each
also owns its proportions. Office keeps the base config.

| | office | hotel | tower | lattice |
|---|---|---|---|---|
| district / offset | 3×3 / 0 | 4×4 / 2 | 4×4 / 1 | 4×4 / 3 |
| district portals | doors ±3 | doors ±1, spacing 7 | 3-wide mouths | 2-wide mouths |
| room module | irregular 3–8 | guest bays 2–3 × rows 3–4, wing module 8–9, rectangular | cores 5–12 | booths 3–6, alley pitch 5–7, 45% open yards |
| generic stair chance | 0.30 | 0.24 | 0.16 (new) | 0.16 (new) |
| lamp grid / dead | 4 / 0.18 | 3 / 0.10 | 5 room grid (corridor grid kept for landmark sockets) / 0.30 | 6 / 0.34 |
| landmark halls | base | 0.5 chance | 0.95, up to 3 chunks | 0.9 |
| atrium planner | base | 18×10, 5–13 storeys, bridges 0.35 | — | — |

New carriers in the code: `office.districtOffset` and `office.portals.width`
(`zones/officePlan.js`), hotel wing and bay options (`office.hotel`,
`zones/hotelArchitecture.js`), and lattice alley pitch, extra plazas and open
yards (`office.lattice`, `zones/infrastructureArchitecture.js`).

**The structure catalog** (`src/world/structures/catalog/`). Each family owns
procedural volumes in three size classes, listed in the table below:

| size | footprint | examples |
|---|---|---|
| small | 1 chunk | light wells, stair halls, open-well stairs, drop shafts, stair cores and pylons |
| medium | an adjacent pair | light courts, Portman atria, cisterns, carceri naves, escalator spines |
| large | a 2×2 block | bureau halls, grand atria, stepwells, pressure tanks, panoptic wells, module hills |

There are 39 types: office 8, hotel 7, sewer 8, tower 8, lattice 8.
`recipes.js` lists every type with its real-world reference, and
[liminal-horror-design.md](liminal-horror-design.md#structure-catalog-v26)
has the research basis.

- **Descriptor** (`engine.js`) is one frozen plain-JSON object:
  - `family`, `kind` (`<family>Catalog`), `type`, `sizeClass`;
  - `globalBounds` (inset one cell so the walkable ring stays in the participants);
  - per-storey `levels[k].voids` and `levels[k].bridges` (inclusive global rects);
  - ground-storey `columns` and full-height `piers`;
  - an optional aligned switchback or open-well `core`, which can be enclosed with one door per storey;
  - `verticalLinks` in the canonical stair form (at least one flight per slab);
  - a single designed `deviation` (one missing bridge, one pier out of line, and so on).
- **Placement** (`index.js`) is a pure function of (root seed, family config,
  4×4 district, vertical band):
  - Bands have a per-district phase; `period` is set per family.
  - Each band runs a fixed number of salted attempts. An attempt draws a size
    class, a recipe, a footprint, a height and one of the frame's 4–8
    symmetries.
  - An attempt is accepted only if every chunk-storey it needs is free of the
    family landmark (landmarks keep precedence in `structureAt`), of earlier
    volumes and of the spawn hub.
  - No storey of a district may exceed `maxChunksPerFloor` structure chunks,
    so the stair fallback always finds a free chunk.
  - Plans are cached per district and band, keyed by config content.
- **Fail-closed analyzer** (`analyzeCatalogDescriptor`). A draft that breaks
  any of these rules becomes no structure at all:
  - no void edge on a chunk seam (seams inside a carve stay open, as the seam
    tests require);
  - decks span their void and never touch a seam;
  - piers stay off the footprint edge and off seam-adjacent cells;
  - the core stays inside one chunk's [1..12]²;
  - every flight is canonical, with a stair-safe halo on both storeys and no
    same-chunk overlap;
  - every walkable cell of every storey reaches the ring **inside each
    participant chunk on its own**.
- **Stamp** (`stamp.js`) runs at the pipeline's structure stage, in order:
  1. carve the footprint and ring, and open the owned seams;
  2. label ground hall, gallery, void and deck cells, and raise piers;
  3. guard every walkable/void edge with a rail, or with glazing on glazed
     types (decks always get rails), protected against later carves;
  4. write both slab slices, with apertures for light and AI sight;
  5. stamp the structure's own flights;
  6. enclose the core, if the type has one;
  7. carve an approach when sewer rock seals the ring.
- **Contract:** `structureAt` returns the landmark, else the catalog volume.
  `CATALOG_STRUCTURE_ADAPTERS` hold the policies (1–4 participants that exactly
  match the footprint), `catalogApertureRegions` supplies the apertures, and
  runtime validation, residency and slab reservation all go through the same
  adapters. Every void is guarded and non-lethal, so none of the lethal
  allowlists change.
- **Generic stairs everywhere:** Tower and Lattice now stamp slab stairs
  between their landmarks, and their district plans reserve the halos. Before
  v26, a Tower floor with no landmark had no way to another storey.

**Audits and accessibility evidence.**
- `audit.js` judges catalog slab pairs with `catalog/audit.js`:
  - each slice is the canonical projection of the chunk's descriptor;
  - holes fall exactly on voids;
  - every walkable/void edge is guarded.
- Family registration and `audit:world` emit a catalog kind with real fixtures
  for every family.
- In sewer chunks overlaid by a volume, modules under its voids are declared
  `overlaidModules`, and every other module must still reach the trunk on the
  real walk graph.
- `__tests__/structure-catalog.test.js` covers:
  - every recipe × orientation × height;
  - that every family places every size class;
  - identical descriptors from every participant and storey;
  - runtime validation on every storey;
  - layered audits of one volume per size class per family;
  - each stamped chunk-storey being one component;
  - a stair on every slab of every stair district.
- `npm run review:structures` now reviews the landmark plus one volume per
  size class for every family, sewer included. The 2026-09-26 sweeps passed
  57 and 456 volumes with 0 failures.

**Cost.** Mean chunk build, same corpus, catalog off → on:
- office 2.69 → 2.98 ms
- hotel 2.90 → 3.00 ms
- sewer 0.67 → 0.73 ms
- tower 2.59 → 3.22 ms
- lattice 1.45 → 1.62 ms

v26 re-pins every golden and every family's representative and corpus digest.

## v25 — distinct family architecture

The family now changes the physical plan, not just its room catalog or palette.
See [the research record](map-generation-research.md#world-gen-v25-architecture-before-dressing)
for references and the interpretation behind these rules. Older versioned
sections below describe their release; v25 supersedes fixed dimensions and
claims that Hotel uses the Office layout.

- **Office** (`zones/officeArchitecture.js`): district-level empty bullpens,
  dogleg galleries and two-cell-wide waiting loops are reserved before room
  allocation. Sites exclude stairs/atrium reservations. Waiting loops retain
  a single real central room; routing cannot erase the island. These spaces
  remain unfurnished and connect into the existing irregular room network.
- **Hotel** (`zones/hotelArchitecture.js`): an independent guest-wing graph and
  aligned suite-bay field replace Office's circulation/BSP steps. Parallel
  double-loaded wings, transverse halls, gallery loops/offset returns and open
  reception halls vary by seed. Portals, stairs and tall atrium approaches are
  routed into the graph before shared partition/connectivity validation.
- **Sewer** (`zones/sewer.js`): elongated interceptor chambers, perpendicular
  collector confluences and bypass rings around solid bulkheads form three
  structural variants. Bypasses consume the real loop budget; full-span
  collectors stay circulation even through chambers so furniture cannot
  obstruct the sightline. Existing dry, bounded seam/manhole contracts remain.
- **Tower background** (`zones/infrastructureArchitecture.js`): broad perimeter
  galleries frame large service cores, crossed by axial halls and transfer
  galleries. Perimeter-gallery, twin-core and processional-hall variants replace
  the Office BSP even on safe spawn floors and between vertical structures.
- **Tower landmarks** (`structures/tower.js`, `structures/multilevelStamp.js`): a 24×6
  nave, a 20×10 split court with transverse upper gallery, or a 22×8 overlook
  court with alternating terraces. Column bays vary with the form. All upper
  solid/void interfaces receive real guard rails, including internal courts
  and owned chunk seams; canonical stairs and skybridges connect the floors.
- **Lattice background** (`zones/infrastructureArchitecture.js`): service
  alleys outline unequal utility blocks, connected by concourses and empty
  transfer plazas. These remain solid floors; only canonical structures
  introduce actual slab holes. Tower/Lattice no longer reserve phantom Office
  stairwells or atria in their background plans.
- **Lattice landmarks** (`structures/lattice.js`, `structures/latticeStamp.js`): anchor
  bays vary within stair-safe local coordinates, producing 6–9-cell spans.
  Platforms are 3×3 landings, 5×3/3×5 piers or 5×5 junction decks selected by
  graph degree. Perimeter, approaches, lighting and guard cues derive from
  the actual platform bounds. The connected terraced graph remains canonical.

Version 25 intentionally changes all family byte streams. Tests pin physical
shape and route behavior separately from exact representative/corpus digests.
The cross-family regression disables furniture and compares only walls and
structural columns, including safe spawn chunks without any landmark; changing
texture, room role or family tag cannot pass it. Exit placement queries actual
generated family floors/risers and can relocate an objective within the same
Lattice structure when its initially elected chunk has no floor. The LIVE map
audit labels incomplete streamed samples as partial rather than treating missing
neighbour routes as a broken generated world; complete disconnected samples and
real structural errors still fail.

## v24 — the multilayer lattice district

v24 is a lattice-only byte change (every family re-pins because the version
byte folds into every digest, but only lattice geometry moved). The district
grows from a 3×3-chunk, 3-floor, 25-anchor diorama to a **4×4-chunk city
block: five terraced floors and an 8×8 anchor grid at a uniform 7-cell pitch**
(every chunk hosts a 2×2 chamber quad at locals {3, 10}). Narrow one-cell
catwalks over lethal drops remain the family's register; the higher cycle
budget (`cycleRate: [0.12, 0.25]`) makes the deck network read as a looping
block rather than a bare tree.

- **Terraced floor field** (`structures/lattice.js`): each district band picks
  one of four terracing axes (x, z, diagonal, antidiagonal) and hash-draws
  `levels-1` distinct cut positions, so grid-adjacent anchors never differ by
  more than one floor — the invariant every single-flight stair depends on.
- **Accessibility is now a stamped guarantee, not a graph claim.** v23
  physically stranded areas in every district (hashed stair directions
  disconnected from catwalks, vertical-edge decks on the wrong floor, halo
  pockets sealed behind chamber cue rails). v24 fixes the geometry: a vertical
  tree edge owns the lower anchor's cell plus the FULL upper-floor catwalk
  from the upper anchor to directly above that cell, and its stair runs from
  the lower anchor straight toward the upper anchor — directly under that
  catwalk, so the stair top always opens onto its own edge's deck. Chamber
  perimeter rails open wherever a stair halo touches them. The MST is
  conflict-resolved: when two stairs would demand the same chunk slot
  (same column, identical-or-adjacent lower floors), the heavier vertical
  candidate is excluded and Kruskal reruns — a bounded deterministic loop.
  Every adjacent floor pair is bridged by at least one stair (as many as the
  tree needs, not a fixed two).
- **Street level**: the band's bottom floor is real walkable ground
  (`CELL_OPEN`, no boundary rails) — the slab under it is intact, so the old
  fenced `CELL_VOID` plain was fake void the collision model already treated
  as floor. One-storey falls from the first catwalk layer land on the street
  (exposure ≥ 5 m); higher falls still cross their death plane.
- **Audited reachability**: the family audit gained a `reachability`
  dimension — a flood fill over the rasterized district (cells, thin walls,
  stair links, mirroring `pathfind.js`) demanding ONE component, zero
  stranded cells, and every floor populated (`lattice:unreachable-cells`).
  `__tests__/lattice-reachability.test.js` pins the same walk over the audit
  seeds end to end.

## Hotel family (additive at world-gen 23)

The fifth map family, `hotel` (`MAP_FAMILY_HOTEL`), is the second
office-fabric family: an endless residence — guest corridors, bedrooms,
bathrooms, a kitchen and living/dining rooms per district — on the exact
office pipeline. At its v23 introduction it was additive to that release:
pre-hotel family geometry did not move, and the hotel's own byte stream gained
the `HOTEL_GOLDEN` / `HOTEL_GOLDEN_DIGEST` table in `generate.test.js`. The v24
version-byte change subsequently re-pinned hotel alongside every other family.

- **Structure**: `pipeline.js` routes hotel through the office branch (stair
  slabs + canonical multilevel volumes, which read as hotel atria/light
  wells), and `structures/contract.js` `structureAt` resolves the office
  multilevel planner for it. The descriptors carry no `family` field, so all
  ownership/validation flows through the established office adapter. No
  lethal void: `requiresVoidSafety` stays tower/lattice-only. Zones are
  deliberately not re-mixed: pillar halls, warehouse courts and the
  forced-office spawn neighbourhood still elect as landmarks, and only
  `ZONE_OFFICE` fabric furnishes residentially — the "endless residence" is
  residence fabric threaded through office-scale landmarks, not a rezoned
  world.
- **Residential room roles** (`mapTypes.js` `SPACE_ROLE_BEDROOM` /
  `BATHROOM` / `KITCHEN` / `LIVING` / `DINING` / `LAUNDRY`, ids 10–15):
  the household vocabulary, with room types in `rooms/catalog.js` under the
  same anchor/whitelist/grammar contract — a bedroom HAS its bed, a bathroom
  its toilet + vanity, a kitchen its counter run + stove + fridge, a living
  room its sofa + TV wall, a dining room its table island, a laundry its
  washers. The hotel election catalog makes bedrooms the dominant named room
  (quota 5) with bathrooms threaded between (3), one of each communal room,
  linen storage, and a lobby lounge; the institutional roles
  (meeting/break/copy/server/archive/library/office) are not electable.
- **Residential furniture** (`FURN_BED`…`FURN_WASHER`, kinds 12–23): twelve
  new collision-real pieces — bed, nightstand, wardrobe, toilet, vanity sink,
  bathtub, kitchen counter, stove, fridge, TV console, armchair, washer —
  with model builders in `objects/furniture/` and dims in `constants.js`.
  The landmark fixtures (bed, bathroom porcelain, kitchen appliances, the TV
  wall, washers) join `ROLE_MARKER_KINDS`, so they never leak into ordinary
  rooms of any family; nightstand, wardrobe and armchair deliberately stay
  ordinary-theme eligible (they furnish the hotel's unmarked guest rooms).
- **Family-scoped ordinary themes** (`FAMILY_ORDINARY_THEMES` /
  `ordinaryThemesFor`): unmarked hotel rooms draw residential themes
  (sitting nook, guest wardrobe corner, parlor, stash) instead of the office
  set — no desks or whiteboards behind a hotel door. Families without an
  entry keep the office themes byte-for-byte.
- **Ambience**: a `FAMILY_PALETTES.hotel` entry (burgundy carpet, rose-cream
  wallpaper, warm tile ceiling, tungsten lamp cast, wine-dark fog) reusing
  the existing carpet/wallpaper/tile texture styles; `ROLE_LIGHT` and
  `ROLE_BAND` registers for the six residential roles (bedside amber,
  porcelain-cold bathrooms, bright kitchen task light...); debug-map role
  labels/colors in `debug/mapInspect.js`. `AudioBus` also selects a hotel
  acoustic-space profile; all five families have their own reverb/texture
  settings.
- **Selection**: `MAP_FAMILY_ORDER` appends `hotel` (code 4 — established
  codes never re-number), so the title-screen selector, `?family=hotel`, and
  the world-map tool pick it up automatically. The profile carries no knobs
  beyond `enabled`, like Office.
- Contracts are pinned in `rooms.test.js` (`hotel rooms`: election
  separation + bedroom dominance, residential furnishing whitelists, plan
  cache isolation; the quota-fill and role-byte corpora include hotel) and
  the `generate.test.js` hotel golden block.
- At introduction, release evidence in `scripts/audit-worldgen.mjs` audited all four
  non-office families — the hotel row is a forced 32-seed corpus of 3x3x3
  layered patches (a lone office-fabric chunk is not internally connected),
  registered through the office adapter namespace exactly like runtime and
  pinned by `HOTEL_RELEASE_EVIDENCE` (`first-emission`, zero-sentinel
  previous digests, `maximumHeight: null`). The current v24 evidence records
  the v23 hotel digests as its nonzero predecessors. `benchmark:map-families`
  is hotel-aware as well.

## v23 — rooms everywhere, consistent composition

The room layer now covers every map family, and the named-room mix is
guaranteed instead of merely budgeted.

- **Quota backstop** (`rooms/election.js`): after the windowed election
  walk, a dice-free second pass fills any remaining catalog quotas in the
  same deterministic shuffle order, under the same band/wall-free
  constraints. In the v22 corpus office copy rooms under-filled in 19% of
  districts and storage in 16%; now every quota fills in every district of
  the 81-district corpus, at a named-room share of 0.23 (was 0.22).
- **Lattice rooms**: the lattice catalog elects a small infrastructure-only
  mix (server / archive / storage) for the office shell around and beyond
  the structure, and the pipeline furniture pass is now unconditional
  (`pipeline.js` L5.5 — the zone gate moved into `furniture.js`). The shell
  furnishes like any other office floor; lattice decks carry no `CELL_ROOM`
  and stay bare by design.
- **Sewer chamber rooms** (`zones/sewer.js` + `SEWER_CHAMBER_CATALOG` in
  `rooms/catalog.js`): prescribed chamber rects graduate to `CELL_ROOM` with
  a synthetic district-stable space id and a salted per-chamber role roll
  (large chambers lean server, small lean storage; racks/cabinets only).
  Pockets stay `CELL_LOBBY`; unelected chambers stay bare — no office props
  underground. Sewer lamps are descriptor-cadenced, so the relabel does not
  move lighting. The family catalog itself stays empty: sewers have no
  district plan to elect over.
- **Role-byte invariant**: `SPACE_ROLE_*` only rides `CELL_ROOM`. Every
  chunk-time relabel site now clears stale role bytes — the multilevel
  stamp's footprint+ring carve, the lattice raster reset, border-threshold
  slabs (`ZoneGenerator.mark`), and stair halos. A 9×9×3 corpus across all
  five families went from 62 stale cells to 0 (pinned in `rooms.test.js`).
- **Debug map room labels** (`debug/WorldMapTool.js`,
  `debug/mapInspect.js`): role cells cluster by space id (4-connected,
  seam-crossing) and the world-map tool paints the room type at each
  cluster centroid; `room labels` toggle, on by default.
- **Furniture-aware sewer audit** (`scripts/audit-worldgen.mjs`): the
  release fixture's traversable-module contract accepts
  `COLUMN_FURNITURE`-occupied modules — chamber furniture never severs the
  walk graph (build-time component guard, pinned by the sewer no-sever
  corpus in `rooms.test.js`), so only structural columns seal a module. The
  v22 column-free contract predated chamber furnishing.
- Contracts are pinned by the extended `rooms.test.js` (per-family quota
  fill, role-byte invariant, sewer chamber graduation/furnishing/no-sever,
  lattice shell) and `debug/__tests__/mapInspect.test.js` (label clusters).
  Release evidence was re-pinned as v23 (golden tables in
  `generate.test.js`, evidence digests in `config.js`, corpus digests via
  `scripts/audit-worldgen.mjs`).

## v22 — the room catalog

Rooms became a first-class layer: `src/world/rooms/` now owns everything that
makes a carved space read as a NAMED room, and both the room mix and the room
shapes are procedural.

- **Room catalog** (`rooms/catalog.js`): the single declarative source of
  truth. Room types (anchor piece, strict whitelist, furnishing grammar as an
  op program) are shared; per-map-family catalogs decide which types exist in
  that family, their per-district quotas, and the size-banded election
  windows. Office districts elect the full institutional mix — v22 adds
  **library** (shelf runs + a reading island), **private office** (guaranteed
  desk), and **lounge** (sofas + plants) to the six v21 roles. Tower floors
  elect an infrastructure mix (server/storage-heavy, observation lounges, no
  break/copy/library) **and now run the furniture pass** (`pipeline.js`
  L5.5 gates on office OR tower), so tower rooms stopped being sterile.
  Sewer and lattice declared explicitly empty catalogs in v22. The public
  research basis is summarized in `liminal-horror-design.md`.
- **Catalog-driven election** (`rooms/election.js`, moved out of
  `officePlan.js`): the same composition-budgeted, anchor-capacity-gated
  election as v21, but the quotas and windows come from the selected family's
  catalog (`config.mapFamily.selected`); the plan cache signature includes the
  family so two families never share a district plan.
- **Grammar interpreter** (`rooms/furnish.js`, moved out of `furniture.js`):
  role grammars are data (`row` / `conference` / `workstations` / `accent`
  ops) instead of a hardcoded switch. `furniture.js` remains the thin
  per-chunk placement entry (candidate cells, margins, the per-piece
  connectivity guard). Piece-kind constants live in the catalog and are
  re-exported from `furniture.js` for the existing import surface.
- **Procedural room shapes** (`rooms/shapes.js`): after BSP fixes room
  sizes, a corner-exchange pass donates corner rectangles between adjacent
  leaves — the donor becomes an L-room, the receiver grows an alcove. Purely
  a relabeling (no holes possible); the existing fragment/merge/absorb
  passes keep any outcome valid, and the candidate scorer prunes ugly ones.
  ~40% of rooms in the default corpus are now non-rectangular, and internal
  seam-slice pattern variety rose across the whole continuity corpus
  (`continuity.test.js` pins). Knobs: `office.roomShapeChance`,
  `office.roomShapeMaxCut`.
- **Iterative plan generation** (`officePlan.js`): the base candidate pool
  (`office.planCandidates`) still competes on score, but a hard-constraint
  violation no longer fails the district outright — the planner keeps
  drawing salted candidates up to `office.planCandidateLimit` (default 12)
  until a plan satisfies every hard constraint (valid rooms, all stairs and
  multilevel approaches routed), the same finite-retry discipline the sewer
  family uses per chunk. Generation fails only if the whole budget is dry.
- Contracts are pinned by `rooms.test.js` (catalog integrity, per-family
  election separation, shape share, seed-sweep hard-constraint validation,
  tower furnishing) and the extended `roomRoles.test.js` (9-role anchor
  guarantee + whitelists). Release evidence was re-pinned as v22 (golden
  tables in `generate.test.js`, evidence digests in `config.js`, corpus
  digests via `scripts/audit-worldgen.mjs`).

## v21 — coherent room grammar

Rooms are now guaranteed to read as one place: the role a room advertises
architecturally (wainscot band, lighting register) is always backed by the
furniture inside it, and every room draws from exactly one furnishing grammar.

- **Role election** (`zones/officePlan.js` `assignSpaceRoles`) runs AFTER
  circulation, doors, and every lobby promotion settle, so a role can no
  longer go stale on a space that later becomes circulation (v20 left painted
  role bands on ~1% of promoted lobbies). Election is composition-budgeted per
  district — a deterministic shuffle of the final rooms draws from role quotas
  (one break room, one server room, up to two meeting rooms, a few
  copy/archive/storage) instead of independent per-room lotteries. Every
  candidate room must prove it can host its role's anchor furniture:
  `roomFurnishMetrics` mirrors the furnishing layer's candidate contract
  per chunk slice (margin, doorway approaches, the exact lamp-grid cells the
  lamp pass will claim, and cells bordering reserved stair/structure lobbies,
  whose perimeters the stamps may later open as wide mouths).
- **Anchor-first furnishing** (`furniture.js`): each role grammar places its
  signature piece unconditionally before any chance-gated extras — a copy room
  HAS a copier, an archive HAS its shelf rows, a meeting room HAS the table
  and whiteboard — and draws every other piece from a strict per-role
  whitelist (server rooms are racks-only; the meeting fallback to desks is
  gone). In a v20 corpus ~20% of role-room slices missed their anchor; v21
  measures zero across 4,225 chunks.
- **Ordinary-room themes**: unmarked rooms elect ONE theme — bare (25%),
  huddle, workroom, lounge, or stash — keyed on the district-stable space id,
  never on slice-local coordinates, so a room split across a chunk seam makes
  the same call in every slice (v20 furnished 12% of seam-crossing rooms on
  one side only). Each theme owns a strict piece set; the role-marker kinds
  (copier, rack, bookshelf, cooler) never appear in unmarked rooms, so those
  pieces are reliable landmarks.
- **Per-piece connectivity guard**: `addPiece` verifies the chunk's
  column-aware component count at placement time and refuses a severing piece
  (the grammar walks to the next candidate cell). This replaces the v15
  place-then-rollback pass, which could silently strip a whole room's
  furniture when an early piece completed a cut.
- Invariants are pinned by `roomRoles.test.js` (`room coherence`): anchor
  guarantee, role whitelists, one-theme-per-room, no role bands on promoted
  circulation. Release evidence was re-pinned as v21 (golden tables in
  `generate.test.js`, evidence digests in `config.js`, corpus digests via
  `scripts/audit-worldgen.mjs`).

## v20 — per-family identity rework

Each family gained its own art direction and a generation pass grounded in the
research summarized by `liminal-horror-design.md`:

- **Family palettes** (`world/familyPalette.js`): one palette per family drives
  the procedural surface textures (`render/textures.js` — carpet/wallpaper/tile
  for Office, concrete/brick/vault for Sewer, tile/panel for Tower, deck/steel
  for Lattice), the material colors (`render/gbufferMaterials.js`
  `applyFamilyMaterials`), and the deferred lighting environment
  (`DeferredRenderer.applyPalette`: fog, hemispheric ambient, rim, lamp cast,
  post grade). Engine applies it at boot and on family change; the Office
  palette is the unchanged baseline. Render-side only — not part of the
  pinned digests.
- **Sewer generation v2** (`zones/sewer.js`): the cell-filling comb is gone.
  A full-span trunk gallery, prescribed 3×3/2×2 chambers (connected before
  carving, Pittman's seeded-rooms rule), 3–5 variable dead-end service
  branches with a per-branch right-turn coin, and BFS mouth connectors for
  every open seam cell are carved out of solid column-sealed mass. Both
  root-seeded stair strips become manhole rooms (strip + halo lobby), with
  `manholeUp`/`manholeDown` labels on the actual riser cells. Sewer lamps use
  an infrastructure cadence (`lamps.js` `placeSewerLights`): tight on the
  trunk, sparse on branches, one guaranteed live tube per chamber anchor.
  Exit placement raster-validates sewer host chunks (`core/exitPlacement.js`)
  so the clearing always opens into the network.
- **Family dressing** (`objects/dressing/`): Sewer and Lattice replace the
  office layer (`sewer.js`: wall pipes, vault ribs, gutter + grates, valve
  stations, riser hazard bands + lit way-out markers; `lattice.js`: rail
  posts, kick plates with hazard paint near the deep-exposure pier, deck seam
  strips, one accent-lit landmark bollard per pier). Tower keeps the office
  layer plus deck seams and per-floor accent markers at stair landings
  (`tower.js`). Office role rooms get painted wainscot bands (`ROLE_BAND`)
  and role-driven lamp registers (`lampCharacter.js` `ROLE_LIGHT`).
- **Structure tweaks**: the Lattice arterial spine stamps two cells wide
  (`latticeStamp.js`), lattice decks get per-segment under-slung beams with
  heavier steel on the spine (`mesh.js`), and the Tower bottom hall gets an
  inset colonnade on a 3-cell bay (`multilevelStamp.js`).

The generation-byte changes (sewer layout/lamps, lattice spine, tower
colonnade, version field) were re-pinned as v20 release evidence: golden
tables in `generate.test.js`, evidence digests in `config.js`, regenerated
via the audit corpus.

## Layers

The generation stack has five layers, each with a directory:

```
src/world/
  core/          hash, rng, noise — deterministic primitives, no world types
  zones/         per-chunk 2D fabric: election + interior generators
  rooms/         the room layer: catalog, role election, shapes, furnishing
  structures/    multi-floor canonical descriptors: planners, stamps, contract
  (root)         pipeline orchestration, ChunkData, runtime streaming/meshing
```

### rooms/ — named rooms (v22, all families v23)

- `catalog.js` — piece kinds, room types (anchor / whitelist / grammar), the
  per-family catalogs (quotas + election bands), the sewer chamber catalog,
  ordinary themes. The single tuning surface for room mixes.
- `election.js` — plan-time role election over a finished office district
  plan, budgeted by the selected family's catalog, with the v23 quota-fill
  backstop pass; consumed by `zones/officePlan.js`.
- `furnish.js` — the grammar interpreter that lands collision-real furniture
  at chunk build; consumed by `furniture.js` (the per-chunk placement entry).
- `shapes.js` — the BSP corner-exchange pass that makes room shapes
  procedural (L-rooms, alcoves).

### zones/ — the 2D fabric

- `regions.js` — per-chunk zone election. A domain-warped noise field binned by
  `config.zoneBands`, overlaid by one immutable landmark footprint per 6×6-chunk
  macro district (pillar halls, warehouse courts), and a forced-office spawn
  neighbourhood. Pure function of `(cx, cz, seed, config)`.
- `officePlan.js`, `pillars.js`, `warehouse.js`, `sewer.js` — interior
  generators behind the `ZONES` registry (`index.js` / `ZoneGenerator.js`).
- `warehouseFragments.js` — warehouse wall fragments (renamed from
  `warehouseStructure.js`; it never was a "structure" in the descriptor sense).

### structures/ — canonical multi-floor descriptors

Every structure family follows one recovery scheme: split the chunk grid into
K-chunk districts, hash a per-district vertical phase, snap any floor to its
band base, and rebuild an immutable frozen descriptor from any participant
chunk — never from generated ChunkData.

- `districtBand.js` — the shared machinery (district coordinates, vertical
  band phase/base/index, `plannerHash`, participant polygon enumeration,
  `MAX_STRUCTURE_TOP_CY`, `STRUCTURE_VERTICAL_PERIOD`). Previously copied
  three times across the planners; the hash streams are unchanged.
- `multilevel.js` — office-family planner + the slice engine
  (`multilevelStructureSlice`, `chunkMultilevelRooms`), config normalization.
- `tower.js` — tower planner (adjacent pair, three floors, skybridge).
- `lattice.js` — lattice planner (4×4-chunk district, 8×8 anchors terraced
  over five floors, conflict-resolved Kruskal backbone + cycles, one stair
  per vertical edge) and its strict descriptor validator
  (`analyzeLatticeDescriptor`).
- `multilevelStamp.js`, `latticeStamp.js`, `stairStamp.js` — project
  descriptors into ChunkData rasters. All family stamps now share one entry
  contract: the pipeline resolves the descriptor via `structureAt` and passes
  it in (`stampMultilevelRooms(data, structure)`,
  `stampTowerStructure(data, structure)`,
  `stampLatticeStructure(data, structure, profile)`).
- `lethalVoid.js` — the shared lethal-void slab-half carrier
  (`lethalVoidHalfFromSlice`); tower supplies a flat death plane, lattice a
  per-cell exposure-derived one.
- `slab.js`, `stairCells.js` — stair slab contracts and per-cell stair
  descriptors.
- `contract.js` — the single structure boundary (merger of the former
  `structureContracts.js` + `structureAdapters.js`): family dispatch
  (`structureAt`, `structureOwnershipAt`), kind constants, per-family policy
  adapters, slice/ownership validation, lethal-void validation, and the
  fail-closed runtime entry `validatedRuntimeStructure`.

Sewer is deliberately the non-descriptor family: it is a per-chunk zone
generator with its own candidate-retry validation in the pipeline and audit.

### ChunkData carrier fields

The descriptor carriers on `ChunkData` are family-neutral: `data.structure`
(the frozen descriptor), `data.structureUp` / `data.structureDown` (the slab
half slices), `data.lethalVoidUp` / `data.lethalVoidDown`. They were renamed
from `multilevelStructure`/`multilevelUp`/`multilevelDown`, which had grown to
carry tower and lattice descriptors too. **Audit snapshot keys keep the
historical `multilevel*` names** — those digests are pinned release evidence
in `config.js` and must not drift on an internal rename
(`scripts/audit-worldgen.mjs`).

Two further fields belong to editor kind-lab documents
([Map Editor — Kind lab](map-editor.md#kind-lab)). `levelLabel` is the
string the LEVEL plates print in place of `storeyNumber(cy)`.
`authoredFeatures` opts a chunk out of the audit's stray window/rail rule.
The generator sets neither, and neither is digested. `data.furniture` may
hold several records for one cell, each with its own AABB under one
`COLUMN_FURNITURE`. World generation can produce such a cell too: the
conference grammar (`furnishConference`) can stack two pieces. The editor's
room builder sets `ctx.onePerCell` to refuse that; turning it on for world
generation would change the goldens. `familyPalette(id)` also resolves the
twelve `MAP_PALETTES` look palettes that those documents name in
`map.meta.palette`. These palettes are a render choice only and leave
`mapFamily` unchanged.

## Performance model

Poolrooms can prepare a full three-storey tile in a module worker ahead of
the player. On an idle streaming frame, movement selects the leading strip
one chunk beyond the load radius. The worker transfers only privately baked
rasters. At most one request is pending. A matching result enters the
existing bounded tile cache after its descriptors are frozen again.
Restart, configuration and seed changes discard stale results. A foreground
miss still builds immediately and wins any race with the worker.

The light grid indexes lit fixtures and ceiling openings by chunk. Jobs
gather only the intersecting halo, in floor, row and column order. The
direct-light rows and three bounce iterations yield at budget boundaries.
One private scratch rectangle holds the intermediate results until the
complete bounce can be published. Mapping changes discard that scratch.

Chunk builds are synchronous on the main thread, amortized at
`MAX_BUILDS_PER_FRAME` (4) by `ChunkManager.update`, with a 4 ms elapsed-time
check after each indivisible build so a slow slice cannot be followed by three
more in the same frame. The disposable title
backdrop uses `prewarmTitleBackdrop()` to synchronously build only the
radius-2, current-floor seed needed for first paint; canonical structures
discovered inside that seed still expand normally. Its full streaming plan is
left invalid, so the first title RAF schedules the normal load box and fills it
incrementally. Level starts continue to use `prewarm()`, which drains the whole
queue behind the transition overlay before control returns to the player.

Queue reconciliation, structure rediscovery, load-box filling, sorting, and
unload scans run only when the player changes chunk/floor or the seed, config
identity, reset state, or resident set invalidates the plan. Steady frames
still drain queued builds within that count/time ceiling, and each build can
discover and enqueue a complete structure volume.

Those transition/build paths are why every pure planner layer is cached. All
caches key on frozen-object identity (WeakMap) or on the full deterministic
input, so they cannot change output — only cost:

| cache | where | keyed by |
|---|---|---|
| resolved family profile | `mapFamily.resolveMapFamily` | raw profile identity → frozen normalized profile |
| office/multilevel descriptor | `multilevel.js` `STRUCTURE_CACHE` | normalized config + `(seed, district, baseCy)` |
| lattice descriptor | `lattice.js` `STRUCTURE_CACHE` | `(seed, district, baseCy, cycleRate)` — canonical profiles pin every other planner input; nulls cached too |
| lattice descriptor analysis | `lattice.js` `ANALYSIS_CACHE` | descriptor identity × profile identity |
| lattice floor geometry | `latticeStamp.js` | descriptor identity × levelCy |
| lattice slices | `latticeStamp.js` `SLICE_CACHE` | descriptor identity × `(cx, cz, lowerCy)` — a floor's `structureUp` and the floor above's `structureDown` are the same frozen object |
| lattice lethal-void halves | `latticeStamp.js` | slice identity |
| multilevel void membership | `ChunkData.js` `multilevelVoidMasks` | deeply frozen slab-slice identity → bounded `CHUNK²` byte mask; mutable/editor descriptors stay on the live scan path |
| runtime validation verdict | `contract.js` `RUNTIME_VALIDATION_CACHE` | descriptor identity × config identity × `(seed, cy)` |

Office/Hotel room-fragment repair also keeps its union-find cell groups
incrementally instead of rescanning the whole district after each union. A
680-plan equivalence corpus produced identical public plans; uncached planner
medians improved by 32.4% for Office and 26.6% for Hotel. Compiled immutable
void masks cut a structure-heavy Office prewarm by about 30–32% in the measured
Node comparison; both figures are workload evidence, not browser frame-time
guarantees.

Built chunk geometry is immutable. `Chunk.mount()` attaches the subtree,
computes its complete world matrices once, and disables both local and world
matrix auto-update on the chunk group and its descendants. Visibility and
child-detail changes do not mutate transforms.

`worldDetail` is a separate render policy over the same resident chunks and
topology. It classifies horizontal Chebyshev chunk rings as full, reduced, or
shell detail and toggles explicit semantic mesh batches. The chunk group,
structural shell, emissive/gameplay cues, collision, navigation, and complete
tall-structure visibility contract are unchanged. The manager re-walks
residents only after a chunk-origin, profile, or family change; new chunks
receive the cached classification when mounted. Exact profile rings and batch
semantics are documented in `lighting-pipeline.md`.

Floor-aware lamp lookup is also bounded by address rather than resident-map
size: `collectLampsNear` visits only chunk keys whose XZ AABBs and finite floor
reach can contribute, then applies the unchanged exact radius, stair-aperture,
and continuous-structure checks. The compatibility call without an integer
floor retains the historical resident scan.

Use the checked-in benchmarks for current measurements:

```bash
npm run benchmark:map-families -- --family lattice
npm run benchmark:render-scene -- --family lattice --profile high
```

`benchmark:map-families` reports generation percentiles, descriptor size,
observed Node heap delta, and functional streaming queue/build/resident counts.
`benchmark:render-scene` builds the real CPU-side chunk mesh graph and reports
prewarm time, visibility/detail-gated submission potential, semantic triangle
counts, and frozen-matrix state. Its counts do not include a camera frustum,
occlusion, rasterization, or GPU work, and its Node prewarm timing is not
browser frame-time evidence. Results depend on the host and workload. Without
explicit `--budget-*` arguments both commands are report-only and are not
performance acceptance gates.

The remaining cold path is the first lattice descriptor plus analysis for a
district band; caching amortizes subsequent slices but does not establish a
universal frame-time bound.

Known retained cost: a lattice-owned chunk still runs the ordinary L1–L3 zone
pipeline (usually the office interior planner) before the structure stamp
replaces its cell and edge rasters. Skipping that work is **not** byte-neutral:
the stamp resets `cols`, `spaceId`, `spaceRole`, `cellKind`, walls, passages,
features, and furniture, while other generated state remains part of the
pinned output contract. Removing the pre-stamp work therefore requires a
versioned release-evidence refresh, not an unversioned refactor.

## Fixed defects

- (v26 review) Interior dressing hung props over slab openings. Sewer gutters,
  grates, pipes and valve stations sat over catalog voids, and pipes were
  mounted on guard rails. The generic edge dressing put thresholds, radiators
  and baseboards over atrium and catalog voids; the pre-v26 office atria had
  about 60k such props. Dressing now skips every face over a floor hole, sewer
  ribs skip ceiling holes, and rails and glazing no longer count as masonry.
  Regression test: `props.test.js`, "dressing over slab openings".
- (v26 review) Stale caches when configs are edited in place.
  - The catalog band-plan key now includes the resolved family profile, so
    Lattice `cycleRate` moves its landmarks.
  - The office-plan cache signature now covers `lamps` and the family profile.
  - `resolveMapFamily` checks a content snapshot, so a profile disabled in
    place fails closed instead of resolving from cache.

- `mesh.js` bridge-beam emission assumed office/tower slices
  (`bridgeAxis`/`bridgeLine`). Lattice slices carry `bridgeCells` without
  those fields, producing NaN instance transforms that poisoned the shared
  wall batch's bounding sphere (culling breakage). The block is now guarded on
  `bridgeAxis`/`bridgeLine` presence.
- Lattice aperture re-validation in `Chunk.js` compared slices with double
  `JSON.stringify` per chunk build; the slice cache makes recomputation return
  the stamped object itself, so an identity check now short-circuits it.

## Follow-ups worth considering

- Retire the legacy office structure kinds `'bridged'`/`'openVoid'`
  (planner-written, aliased to `officeMultilevel` in `contract.js`, branched
  on in `audit.js`) in favour of one kind + a `variant` field — touches pinned
  audit vocabulary, so pair it with a release-evidence refresh.
- Move the lattice aperture-region derivation (`Chunk.js`) into the lattice
  adapter in `contract.js` so the adapter abstraction isn't inverted for one
  family.
- The office multilevel cold path would benefit from the same focused profiling
  lattice received; record host and workload before publishing numbers.
- Chunk generation/meshing could move to a worker if build spikes ever matter
  again; the pipeline is already THREE-free and pure.
