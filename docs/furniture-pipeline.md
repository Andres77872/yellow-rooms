# Furniture asset pipeline (Blender → GLB)

The 23 furniture models are shipped as individual glTF binaries under
`public/models/furniture/`. The same driver builds the twelve prop packs.
See the [furniture manifest](../public/models/furniture/manifest.json) for
dimensions, object names, sources and placement limits.

## Editing the models

Open [the Blender master](../assets-src/library/Yellow%20Rooms.blend) and
choose a source scene such as `YR · Furniture`. See the
[scene index](blender-library.md) for the other packs. Floor origins,
contact points, collision proxies and material keys are stored in the
collections. The display plinths have their own scale.

## Pack builder (`build_pack.py`)

The exporter reads the `YR_<PACK>` collection from the master. The pack
specs supply identifiers, collision limits, surface names and budgets.
Missing collections and mismatched identifiers fail the export. The legacy
primitive functions in the specs are inactive.

For an automated export of a saved pack, the existing commands are
`npm run build:pack -- furniture` or `npm run build:furniture`. The latter
maps its positional arguments to `--out`, `--blend` and `--preview`. The
generic command supports `--source PATH` for a separate edited pack,
`--out DIR` for staging, `--no-preview` to skip the Cycles sheet, and
`--blend PATH` to write a pack copy to a **new** file. The export never
saves over the working scene. The old `YR_SAVE_BLEND` switch has no effect.

The delivery mesh is a copy with modifiers evaluated and each part
transformed relative to its origin. The game frame has +Y up and +Z
forward. The default output directory is `public/models/<pack>/`.
The furniture limit is 20,000 triangles and 650,000 bytes. The current 23
models use 19,356 triangles and 615,640 bytes.

The four placement classes are **B** for centred props up to 2.1 m high
and below 1.2 m half-extent, **C** for large props with collision boxes
inside claimed cells, **D** for edge kits, and **E** for fixtures with a
socket. Blender empties use the `yr_marker` property to distinguish
`col_<n>` boxes, `occ_A` and `occ_B` shadow proxies and
`socket_<type>_<n>` points. Sockets export as glTF node extras.

### `floor_z`

`yr_shading.paint()`, `cull_hidden()` and its buried-face test take
`floor_z` (default 0, the floor contract): the virtual floor plane and the
gradient base. A kit that extends below its origin (a pool ladder, a sunk
stringer) passes its lowest z instead of lifting the mesh and lowering it
again. `floor_z=None` turns the floor rules off: paint() drops the virtual
floor and starts the gradient at the mesh's lowest z, and cull_hidden() no
longer removes faces for lying on or under a floor. build_pack always
passes a number (the spec's `floor_z`, default 0).

### Pack manifest

A pack records its generator, budget, total triangle and byte counts and a
list of model files. Keep a stable identifier, origin and dimensions for
every replacement. Verify the actual surface and eye clearance in a seeded
world after changing a model.

## Painted vertex shading (`COLOR_0`)

The delivery pass in `scripts/blender/yr_shading.py` bakes a vertical
gradient and soft contact shadows using 56 hemisphere samples with a
default reach of 0.26 m. Warm edge highlights and a cooler cavity tint
separate metal, upholstery and wood under dim lighting. The table uses
a gentler gradient for its broad top. LEDs and designated screen surfaces
retain a neutral multiplier.

The editable Blender scenes retain their Principled materials. During
export, the evaluated copy receives a per-corner colour multiplier. The
GLB stores the base colour in `baseColorFactor` and the shading in
normalized `UNSIGNED_BYTE` `COLOR_0`. `bakeFurnitureGeometry` multiplies
these at load time. The packer shares identical attribute arrays and
stores indices below 255 in a single byte per index.

Labels, notes, key fields and whiteboard strokes use thin mesh details.
After the occlusion bake, `cull_hidden()` removes faces against the floor
or buried inside other parts, such as the undersides of books on a shelf.

## Runtime path

The [spatial model loader](../src/spatial/render/staticModel.js) loads only
the assets requested by the selected level. It resolves `props/` from
`public/worlds/` and other packs from `public/models/`. The [view](../src/spatial/render/view.js)
groups repeated placements by asset and moving assembly. The spatial
generator owns the contact geometry, so validate both visible meshes and
the traversable space.

To inspect the assets, run `npm run dev` and open
`/scripts/model-gallery.html`. Then run the [catalogue and clearance checks](spatial/validation.md).
