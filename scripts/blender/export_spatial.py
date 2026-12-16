"""Export selected static assets from the master's authored collections.

blender -b --factory-startup --disable-autoexec -noaudio "assets-src/library/Yellow Rooms.blend" \
    --python-exit-code 1 --python scripts/blender/export_spatial.py -- public/worlds/props

Never saves the opened .blend. Each GLB is loaded locally by the requesting world.
"""
import json
import sys
from pathlib import Path

import bpy
from mathutils import Vector


PACK = {
    "Circulation": ["Call panel", "Emergency light", "Porch lantern", "Public address horn", "Wall clock"],
    "Street and lot": ["Payphone", "Road sign", "Cart corral", "Sedan · Headlights"],
    "Skyline": ["Power pylon", "Water tower", "Regional jet", "Control tower"],
    "Suburb and house": [
        "Instant camera", "Hedge", "Garden shed", "Lawn sprinkler", "Swing set",
        "Library globe", "Basketball hoop", "Ball of thread",
    ],
    "Rail and funhouse": ["Station booth", "Still carousel", "Poster frame", "Pendulum"],
    "Terminal and retail": ["Station line map", "Checkout", "Gate sign", "FIDS bank", "Department sign"],
    "Theater and mirrors": ["Chandelier", "Follow spot", "Stage batten", "Counterweight arbor"],
    "Water and play": [
        "Height chart", "Bubble pod", "Birthday banner", "Prize wall", "Wash station",
        "Lane float", "Plant room pump",
    ],
}


# Extra static objects placed in the multi-storey layouts.
for category, additions in {
    "Circulation": [
        "Wall bracket",
        "Lift landing",
        "Handrail terminal"
    ],
    "Street and lot": [
        "Bus shelter",
        "Fuel island",
        "Traffic lights"
    ],
    "Skyline": [
        "Filling station",
        "Radio mast",
        "Store pylon"
    ],
    "Suburb and house": [
        "Attic hatch",
        "Chalk",
        "Corner store",
        "Trampoline",
        "Reading closet",
        "Laundry chute",
        "Above ground pool",
        "Tape measure"
    ],
    "Rail and funhouse": [
        "Hanging strap",
        "Midway booth",
        "Ride car",
        "Water tap",
        "Fare gate paddles",
        "Tunnel ribs",
        "Straight track"
    ],
    "Terminal and retail": [
        "5 seat beam",
        "7 seat metro run",
        "Belt and scanner",
        "Duty free",
        "Full gate podium",
        "Gondola run",
        "LED panel",
        "Pallet rack",
        "Queue stanchion",
        "Split-flap board",
        "Walk-through arch"
    ],
    "Theater and mirrors": [
        "Auditorium seat up",
        "Call board",
        "Dressing room mirror",
        "Iron curtain",
        "Plain mirror",
        "Distorting mirror"
    ],
    "Water and play": [
        "Foam roller",
        "Fortress gate",
        "Noren",
        "Pool ladder",
        "Ticket counter"
    ]
}.items():
    PACK[category].extend(additions)


def export(directory):
    directory.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for pack, names in PACK.items():
        for name in names:
            collection = bpy.data.collections[f"{pack} • {name}"]
            key = name.split(" · ")[0].lower().replace(" ", "-")
            scene = next(s for s in bpy.data.scenes if collection in s.collection.children_recursive[:])
            bpy.context.window.scene = scene
            bpy.ops.object.select_all(action="DESELECT")
            for obj in collection.all_objects:
                if obj.name in bpy.context.view_layer.objects:
                    obj.select_set(True)
            bpy.context.view_layer.update()
            meshes = [o for o in bpy.context.selected_objects if o.type in {"MESH", "CURVE", "FONT"}]
            points = [m.matrix_world @ Vector(corner) for m in meshes for corner in m.bound_box]
            size = [max(v[i] for v in points) - min(v[i] for v in points) for i in (0, 2, 1)]
            dest = directory / (key + ".glb")
            result = bpy.ops.export_scene.gltf(
                filepath=str(dest), export_format="GLB", use_selection=True, use_active_scene=True,
                export_apply=True,
                export_animations=False, export_cameras=False, export_lights=False, export_yup=True,
            )
            if result != {"FINISHED"}:
                raise RuntimeError((key, result))
            manifest[key] = dict(source=collection.name, size=[round(x, 4) for x in size],
                                 bytes=dest.stat().st_size)
    (directory / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    export(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
