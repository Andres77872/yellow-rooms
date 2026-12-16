# Creatures in Yellow Rooms

Spatial v2 uses a [catalogue of 51 creatures](../src/entities/bestiary.json).
Each map has one body per role. Seeds, floor counts and level changes within a map
keep its trio. **Explore** disables encounters.

## The cast

| Map and family ID | Stationary hazard | Persistent follower | Ambusher |
| --- | --- | --- | --- |
| Office (`office`) | Carbon Bloom | The In-tray | Busy Signal |
| Sewer (`sewer`) | Grease Trap | Backwash | Runnel |
| Tower (`tower`) | Beacon | Blackout | Crosswind |
| Lattice (`lattice`) | Dead Load | Spool | Rivet |
| Hotel (`hotel`) | No Vacancy | Late Checkout | Valet |
| Stairwell (`stairwell`) | Vertigo | Half Step | Handrail |
| Night Lot (`nightlot`) | Expired | Flatbed | High Beams |
| Showroom (`showroom`) | Fitting Room | Loveseat | Anglepoise |
| Poolrooms (`poolrooms`) | Undertow | Tidekeeper | Afterimage |
| Library (`babel`) | Concordance | Index | Errata |
| Suburb (`suburb`) | Open House | Topiary | Yard Dog |
| Terminal (`terminal`) | Unclaimed | Ground Control | Final Approach |
| Theater (`theater`) | Standing Ovation | Requiem | Fly Loft |
| Playplace (`playplace`) | Ball Return | Stacker | Hopscotch |
| Train (`train`) | Red Signal | Night Freight | The Collector |
| House (`house`) | Small Hours | Nightlight | Attic Lace |
| Funhouse (`funhouse`) | Laugh Track | Last Ride | Shatterstep |

The map determines the anatomy. In Office a fan of copies grows from a column
of ink, a drawer-backed mollusc walks on eight fingers, and a rotary dial
perches on a bundle of telephone cords. In Library the corresponding shapes
are a tongue-marked lectern, a segmented booklouse and a four-winged bird
with a pen nib for a beak.

## Encounter rules

The role names below are stable code and file identifiers. The maps share
[distances and timers](../src/core/constants.js), [hazard and sight rules](../src/entities/behavior.js)
and [follower pacing](../src/entities/pursuerLogic.js). Speeds are relative to
the walking speed of the explorer.

- `husk` anchors at a clear site and keeps the same facing. Inside 3.5 m
  the field drains 16–40 percentage points of sanity per second, increasing
  towards the body. Contact within 0.76 m is lethal. Solid barriers block
  damage. An unseen hazard can retire when its area is left behind. New
  Worlds also retires a hazard if a moving room removes its support.
- `pursuer` moves at 55–65% of walking speed, tracks across floors and ignores
  the flashlight. Contact within 0.85 m is lethal. After falling more than
  50 m behind or stalling for two seconds, it looks for a connected position
  19–36 m away. Cover is preferred. A failed placement keeps the current
  actor and route alive. The minimum applies to every new placement.
- `stalker` first tries to appear after 10 s, at 8–14 m. A visible approach
  needs at least 11 m. After a 0.65 s warning it moves at 117–132% of walking
  speed and catches within 0.92 m. The flashlight can briefly pin it. Cover
  or a separation of 21 m breaks its sight. During the next three seconds
  it can investigate its last observation. Reacquiring the player resets
  the countdown. Otherwise it vanishes and waits 14 s before trying again.

The spatial engine shares a [navigation worker](../src/spatial/pathWorker.js) between
the three roles. It checks that an ambusher can emerge from cover before its
initial timer expires. If a follower needs to cross stacked floors, the route
can include up to 128 m of walking while the 19–36 m placement band stays
unchanged. The main thread checks each placement against the current
floor and player position before accepting a worker response. Checkpoints
include the actors' positions, orientations, last observations and timers.

## Inspect the models

Run `npm run dev` and open `/scripts/model-gallery.html?family=office`.
Select a map to see its three creatures. Use **Model** to isolate one,
**Enemy clip** to change the pose, and **Lighting** to compare studio
and low lighting. Drag to orbit, scroll to zoom and use **Reset view**
to return to the starting angle. **Furniture + Office** restores the
mixed reference grid. The gallery is development-only.

## Edit and export

1. Open [assets-src/enemies.blend](../assets-src/enemies.blend) in Blender
   (verified with 5.3.1). Use the **View Layer** selector at the top right
   to switch between the 17 maps. Each trio uses the same stage with the
   stationary creature on the left, follower in the middle and ambusher on
   the right. Keep other maps excluded in that layer. Enable **Bones** in
   Viewport Overlays to see the rig and solo an NLA track to preview a clip.
   The saved tracks are muted for the rest pose.
2. Under `YR_ENEMIES`, each native
   collection has a `yr_kind` of `<family>_<role>` and a `yr_name` matching
   the catalogue. Preserve one armature per collection and between one and
   four influences per vertex, with weights summing to one.
3. Work relative to the armature. The floor is local Z = 0 in Blender.
   The face points towards Blender −Y, exported as glTF +Z. Put actions
   in the armature's NLA tracks, with the prefix `<family>_<role>.`.
   Animate the bones in place. The game controls the actor's position and yaw.
4. Save the source and run `npm run build:enemies` with Blender on PATH.
   The [exporter](../scripts/blender/build_enemies.py) reads the saved
   collections in a separate scene. It checks dimensions, skin weights,
   facing, triangles, bytes, names and clips. It writes a 17-row preview
   to `/tmp/yr_enemies_preview.png`. Set `YR_SKIP_PREVIEW=1` to skip the render.
5. Review the changed GLBs in the gallery. When a silhouette changes,
   refit the corresponding row of [enemyCapsules.json](../src/render/enemyCapsules.json).
   Each segment stores the two local XYZ endpoints followed by its radius.
   The first three segments form the full fit. The fourth fits the entire
   body independently for the low shadow tier.

The default output is `public/models/enemies/<family>/<role>.glb`.
Office retains the three original URLs directly under `public/models/enemies/`.
To validate an edited copy without writing to the shipped directory, use

```bash
YR_ENEMY_SOURCE=/path/to/edited.blend blender --background --factory-startup \
  --python-exit-code 1 --python scripts/blender/build_enemies.py -- \
  /tmp/yr-check - /tmp/yr-sheet.png
```

The middle argument can also be an unused `.blend` path to save a copy of
the native collection. Each figure must fit in 3,200 triangles and fewer
than 150,000 bytes. Export preserves the soles and culls buried faces only
within a single bone's parts. Shading, weights and rotation keys are compacted
by [yr_shading.py](../scripts/blender/yr_shading.py).

## Runtime and animation

Each trio has eight clips, sampled at 15 Hz from 30 fps actions.

| Role | In-place actions | Response |
| --- | --- | --- |
| `husk` | `idle`, `cornered` | Local warning movement in the damage field |
| `pursuer` | `idle`, `crawl` | Gait follows actual speed |
| `stalker` | `idle`, `walk`, `run`, `reach` | Speed selects the gait. The attack layers over it from 7 m to 2.5 m |

[EnemyAnimator](../src/render/enemyAnimator.js) advances a shared gait phase
using ground speed divided by stride length. Walk, run and crawl use 1.41,
3.0 and 0.76 m per cycle. A relocation resets speed. A pinned attacker holds
its clips and blend weights. The reach action is converted to an additive
pose against the armature's rest transforms.

[enemyModels.js](../src/render/enemyModels.js) requests three files for
the selected family. It merges each figure's coloured primitives into one
skinned mesh and clones an independent skeleton for playback. The game uses a visible silhouette if a model is missing, cannot be decoded
or takes more than three seconds to load. A late rig replaces the silhouette
without changing the encounter. Leaving the map disposes its rigs and ignores
stale results. Explore always runs without enemies.

## Verification

```bash
npm test -- src/render/__tests__/bestiary.test.js src/render/__tests__/enemy*.test.js src/spatial/__tests__/actors.test.js
npm run build
npm run check:spatial -- --pursuit
```

The catalogue tests load all 51 files, compare normalized geometry without
materials, check rig weights and joint-only clips, sample animations and
measure capsule coverage. The gameplay tests cover contact through walls,
lost sight, resuming a chase, stale worker replies and the minimum distance
during relocation. The browser probe exercises the production pursuit worker.
