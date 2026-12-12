# Enemy asset pipeline (Blender → GLB)

The three entity figures (`Stalker`, `Pursuer`, `Husk` in `src/entities/`) are
modelled in Blender and shipped as skinned, animated glTF binaries, one file
per entity, under `public/models/enemies/<name>.glb`. They replace the
procedural capsule silhouettes in `src/render/geometries.js`, which remain the
fallback while the GLBs load or if a fetch fails.

## Editing and exporting

Open [the master](../assets-src/library/Yellow%20Rooms.blend) and select
`YR · Characters`. Each of the three collections contains its own armature,
weighted parts and NLA actions. Preserve the bone names and track names
used by the [game loader](../src/render/enemyAnimator.js). The figures on
`YR / 14 Cast` are display instances. Additional figures are documented
in the [library guide](blender-library.md).

The existing `npm run build:enemies` command exports the saved native
collection in a separate session. `YR_ENEMY_SOURCE` can point to an
edited copy. The optional second positional argument after `--` copies
the collection to a new file. `YR_SKIP_PREVIEW=1` skips the Cycles sheet.
The master remains unchanged. The batch export reads vertex groups,
bone transforms, materials and actions from the file, then checks skin
weights, dimensions, clip names and budgets.

The exporter culls surfaces covered by parts attached to the same bone.
The soles remain visible during a stride. Each figure must stay below
150,000 bytes and at or below 3,200 triangles.

The Principled materials preserve the signature colours. Stalker wears a
near-black suit with a pale head and hands. Pursuer has a dark red body,
bony ridges and pinpoint eyes. The ash-coloured Husk has a hollow face.
The export keeps the eye highlights at a multiplier of 1.0.

## The figures

The smooth forms use tapered limbs, shaped skulls and raised surface details.

- **Stalker** (~2.27 u): tailored black suit with pinched waist, hem, lapels,
  a dim shirt V, tie and button; a forward hunch that carries an elongated
  pale neck and a blank egg head (faint brow/cheekbone relief, no features)
  ahead of the shoulders; slightly-too-long arms with shirt cuffs and
  long-fingered pale hands reaching the knees; dress shoes the trouser hems
  sink into.
- **Pursuer** (~1.25 u tall, 1.32 × 1.56 footprint): a starved crawler — long
  low body with a ribcage keel, rib ridges and a raked vertebra ridge running
  onto the skull; four spider limbs whose elbows/knees rear up above the back
  with bone spurs; three-clawed hands/feet; a skull slung low with a hinged
  jaw wider than the head, ragged tooth rows and pinpoint pale eyes in dark
  sockets.
- **Husk** (~1.8 u): emaciated ash figure, shoulders hiked around a bowed
  hood whose open front sinks into a dark void; chevron rib ridges, sternum,
  collarbones and spine bumps; thin tapered limbs with pressed-through
  kneecaps and bony elbows; long dangling hands.

The limbs that bend hardest (Stalker knees, Pursuer elbows and knees) carry
extra sweep rings either side of the joint so a bend keeps its volume.

| Figure | Bones | GLB bytes | Triangles |
| --- | ---: | ---: | ---: |
| stalker | 21 | 117,712 | 2,950 |
| pursuer | 18 | 121,528 | 3,166 |
| husk | 21 | 105,984 | 2,860 |

## Rig

The armatures and bone rolls are stored in the Blender file. Limb bones
follow the centre of the limb.
The humanoids share one naming scheme (`hips`, `spine`, `chest`, `neck`,
`head`, `shoulder_L/R`, `upperarm_*`, `forearm_*`, `hand_*`, `fingers_*`,
`thigh_*`, `shin_*`, `foot_*`); the Pursuer's root is its mid `spine`, with a
backward `pelvis`, a `jaw` hinged under the skull, and `upperarm/forearm/hand`
+ `thigh/shin/foot` per side. `_L` is +u.

The source meshes store one to four influences per vertex. Weights sum to
one. Keep the lapels and ribs weighted with the underlying torso. The
Stalker's lower hem follows both thighs so it moves apart on long strides.
The export checks these weights with `audit_skin`.

## Clips

The NLA tracks contain eight in-place actions at 30 fps. Sampling every
second frame produces 15 Hz clips. The game owns the movement of the root.

| Figure | Clip | Loop | Used when |
| --- | --- | ---: | --- |
| stalker | `idle` | 4 s | standing (breath, slow head tilt, curling fingers) |
| stalker | `walk` | 1.1 s | moving below the run threshold (stiff stride, level cocked head) |
| stalker | `run` | 1 s | fast in the dark (pitched forward, arms pinned back, flight phase) |
| stalker | `reach` | 2 s | **additive** overlay: arms rise toward the player as it closes in |
| pursuer | `idle` | 3.2 s | holding (heave, owl-slow head roll, jaw snaps, tapping claws) |
| pursuer | `crawl` | 1 s | moving (diagonal skitter, snaking body, chattering jaw) |
| husk | `idle` | 5 s | watching (sway, shallow breath, dangling arms, twitching fingers) |
| husk | `cornered` | 1.4 s | the player lingers close (cowering, forearms up, trembling) |

Gaits plant their feet: each leg sweeps back at constant speed through a
stance phase (walk 60 %, run 36 % with a flight phase, crawl 62 %), the hips
drop to keep the planted foot on the floor, and the Pursuer's limbs yaw about
their roots so planted claws stay at floor height. The quick gaits are
authored over 1 s only to get 15 samples per stride; playback speed comes from
the runtime.

## Export and compaction

Rigged figures export with `export_skins`, `export_animations`
(`ACTIONS` mode, only this armature's NLA tracks) and forced 2-frame
sampling. `yr_shading.compact_glb` then:

- repacks `WEIGHTS_0` from float to normalized `UNSIGNED_BYTE` with
  largest-remainder rounding, so every vertex still sums to exactly 255;
- drops animation channels that hold their node's rest value for the whole
  clip (the exporter keeps them; three.js restores unbound properties to
  rest anyway) and stores rotation keys as normalized `SHORT` quaternions
  (core glTF 2.0);
- shares identical keyframe-time accessors, strips the `stalker.` style
  action prefix from clip names, and repacks every surviving accessor into its
  own tightly packed buffer view.

## Runtime path

`src/render/enemyModels.js` loads the GLBs at engine boot. For a rigged GLB,
`bakeEnemyRig` merges the figure's primitives into ONE `SkinnedMesh` (the
furniture bake's per-vertex part `color` and `surface`, plus `skinIndex` /
`skinWeight`) bound to the glTF skeleton, and keeps that bone hierarchy and
the clips as a **rig template**. The same merged geometry, in its bind pose,
also serves the static path (the gallery, the non-skinned fallback).

The Engine calls `upgradeEnemyModels(library, entities, entityModel,
entityModelSkinned)`. For each rigged entity, `createEnemyRig` clones the
template (`SkeletonUtils.clone`: an independent skeleton on the shared
geometry) and builds an `EnemyAnimator`; `upgradeRig` (`src/entities/body.js`)
replaces the capsule object in the scene graph with the rig, keeping its
position, facing and visibility, and drops the capsule's origin-centring
offset (`meshYOffset 0`). Entities keep driving `entity.mesh` exactly as
before.

Rendering: `entityModelSkinned` is the matID-2 `entityModel` G-buffer
material with `USE_SKINNING`. Its RawShaderMaterial vertex shader does
linear-blend skinning from the uniforms three binds for every `SkinnedMesh`
(`bindMatrix`, `bindMatrixInverse`, `boneTexture`). The flashlight shadow
pass renders through a `MeshDepthMaterial` override, which skins on its own,
so the torch shadow follows the pose. Rigged meshes skip frustum culling:
authored poses leave the bind-pose bounds, and there are only three.

Animation (`src/render/enemyAnimator.js`): after the AI update, the Engine
calls `enemy.animate(dt, playerPos)`. The animator measures the entity's
ground speed (ignoring relocations), reads its `stateLabel` and distance to
the player, and asks a pure per-kind policy for a pose:

- **Stalker:** idle when still, `walk` / `run` by speed (hysteresis 2.7 ↔
  3.3 u/s), `reach` weighted in from 7 u to 2.5 u, and **hold** while the
  flashlight pins it (`frozen`). Hold eases playback to zero in ~0.1 s,
  freezing clip time, gait and even the crossfade, so it stands exactly as it
  was caught.
- **Pursuer:** `crawl` whenever it moves, else `idle`.
- **Husk:** `cornered` while the player crowds it, else `idle`.

The animator drives action time itself. Base clips crossfade by weights that
always sum to 1 (no sag toward the bind pose). Every gait shares one phase
that advances at `speed / stride` loops per second (`ENEMY_CLIPS` strides,
measured from the rig: walk 1.41 m, run 3.0 m, crawl 0.76 m per loop), so
feet plant and walk ↔ run blends stay in step. It is clamped so a creeping
entity still steps and a sprinting one slides slightly rather than blurring.
Overlays are converted to additive against the REST pose, so weight 0 is the
base pose exactly. An invisible entity costs nothing.

Until the library loads (or if a GLB is missing), entities keep the capsule
silhouette and their flat per-entity materials; a GLB without a skin takes
the static `upgradeModel` path. All paths share the placement contract, so
nothing shifts when the swap happens.

`scripts/model-gallery.html` (served by `npm run dev`) shows every model; its
*Enemy clip* selector plays any clip at its authored cadence under studio or
game lighting.

## Invariants

Enforced by `src/render/__tests__/enemy-models.test.js` and
`src/render/__tests__/enemy-rig.test.js`:

- one GLB per entity (`stalker`, `pursuer`, `husk`), every primitive
  materialized; geometry origin on the floor (`minY ≈ 0`), front facing +z,
  footprint and height inside the design budgets mirrored from
  `build_enemies.py`;
- no cameras/lights/required extensions/UVs/textures; every primitive carries
  a normalized `UNSIGNED_BYTE` VEC4 `COLOR_0`; ≤ 3,200 triangles and
  < 150,000 bytes per figure;
- exactly one skin; `JOINTS_0` and unit-sum normalized-byte `WEIGHTS_0` on
  every primitive; clip names equal the runtime `ENEMY_CLIPS` table; channels
  target joints only (in place), rotations as normalized `SHORT`;
- the rig bakes to one skinned draw; clones pose independently; base weights
  sum to 1 through crossfades; walk/run share the gait phase; a held rig does
  not move; the reach overlay at weight 0 reproduces the base pose and at
  weight 1 raises the hands forward; the entity swap keeps placement.
