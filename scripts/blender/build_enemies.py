# Yellow Rooms — enemy asset pipeline (verified with Blender 5.3.1).
#
# Exports native armatures, weights and actions from the Blender master.
# Each family owns three native collections in assets-src/enemies.blend.
#
#   blender --background --factory-startup --python scripts/blender/build_enemies.py
#
# Optional positional args after `--`:
#   -- <glbOutDir> <blendOut> <previewPng>
# <blendOut> optionally saves the source collection to a new path.
# YR_ENEMY_SOURCE selects a different native .blend.
# `-` skips a positional slot (e.g. `-- <glbOutDir> - <previewPng>`).
#
# Frame contract (same as the furniture pipeline):
#   game local frame: u = width (x), v = depth (front toward +v), y = up,
#   origin at the footprint centre on the FLOOR (entities stand at y=0).
#   In Blender (Z-up, glTF +Y-up export) we build at (x=u, y=-v, z=y), so the
#   exported model faces glTF +Z — the direction entities face at rotation.y=0.
#
# The runtime multiplies the surface colours with COLOR_0 from yr_shading.
# Clip names and dimensions must agree with src/render/enemyAnimator.js and
# the export contract tests. Source armatures store the clips in NLA tracks.

import json
import os
import sys

import bpy
from mathutils import Vector

SCRIPT = os.path.abspath(__file__)
REPO = os.path.dirname(os.path.dirname(os.path.dirname(SCRIPT)))
sys.dont_write_bytecode = True  # no scripts/blender/__pycache__ in the tree
if os.path.dirname(SCRIPT) not in sys.path:
    sys.path.insert(0, os.path.dirname(SCRIPT))
import yr_kit  # noqa: E402
import yr_shading  # noqa: E402  (shared painted-shading + GLB compaction)

ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT_DIR = (os.path.abspath(ARGV[0]) if len(ARGV) > 0 and ARGV[0] != "-"
           else os.path.join(REPO, "public", "models", "enemies"))
BLEND_OUT = os.path.abspath(ARGV[1]) if len(ARGV) > 1 and ARGV[1] != "-" else None
PREVIEW_OUT = os.path.abspath(ARGV[2]) if len(ARGV) > 2 and ARGV[2] != "-" else "/tmp/yr_enemies_preview.png"

SOURCE = os.environ.get("YR_ENEMY_SOURCE", os.path.join(REPO, "assets-src", "enemies.blend"))


def dominant_bone(obj):
    """Face index -> the bone most of its corners follow (cull grouping)."""
    names = {g.index: g.name for g in obj.vertex_groups}
    best = []
    for v in obj.data.vertices:
        g = max(v.groups, key=lambda e: e.weight, default=None)
        best.append(names.get(g.group) if g else None)
    polys = obj.data.polygons
    face = []
    for p in polys:
        votes = {}
        for vi in p.vertices:
            votes[best[vi]] = votes.get(best[vi], 0) + 1
        face.append(max(votes, key=votes.get))
    return lambda i: face[i]


def audit_skin(obj, arm, name):
    """Every vertex follows 1..MAX_INFLUENCES bones with unit total weight."""
    known = {g.index for g in obj.vertex_groups if g.name in arm.data.bones}
    for v in obj.data.vertices:
        ws = [e.weight for e in v.groups if e.group in known and e.weight > 0]
        if not ws or len(ws) > MAX_INFLUENCES or abs(sum(ws) - 1.0) > 1e-3:
            raise RuntimeError(f"{name}: vertex {v.index} has bad skin weights {ws}")


FPS = 30
MAX_INFLUENCES = 4
CLIPS = {
    "husk": ("idle", "cornered"),
    "pursuer": ("idle", "crawl"),
    "stalker": ("idle", "walk", "run", "reach"),
}
# Wings, antennae and trailing tails spread beyond the actor's core.
BOUNDS = {"husk": (1.36, 1.30, 2.18), "pursuer": (1.52, 1.82, 1.66),
          "stalker": (1.84, 1.94, 2.48)}
TOL = 0.1  # small allowance for overhanging detail
TRI_BUDGET = 3200
# Skin (JOINTS_0 + unit-sum u8 WEIGHTS_0: 8 B/vertex) and the clips (SHORT
# quaternions at 15 Hz, rest channels pruned) roughly double the static figure.
BYTE_BUDGET = 150_000

# Rigged export: skins + every NLA-stashed clip, sampled every other frame
# (15 Hz at FPS 30; glTF LINEAR interpolation between samples).
ANIM_EXPORT = dict(
    export_skins=True,
    export_influence_nb=MAX_INFLUENCES,
    export_animations=True,
    export_animation_mode="ACTIONS",
    # Only this figure's NLA tracks — never every action in the file.
    export_anim_single_armature=False,
    export_force_sampling=True,
    export_frame_step=2,
    export_optimize_animation_size=True,
    export_reset_pose_bones=True,
    export_rest_position_armature=True,
    export_leaf_bone=False,
)

# Painted-shading tuning per figure: thin limbs want a short occlusion reach;
# eyes stay pure signal colour.
PAINT = {
    "stalker": dict(ao_dist=0.14, grad_floor=0.8, rim=0.03),
    "pursuer": dict(ao_dist=0.16, grad_floor=0.78, rim=0.04),
    "husk": dict(ao_dist=0.14, grad_floor=0.8, rim=0.035),
}


def build_all():
    with open(os.path.join(REPO, "src", "entities", "bestiary.json"), encoding="utf8") as f:
        cast = json.load(f)
    names = [f"{family}_{kind}" for family in cast for kind in CLIPS]
    sel_kw = yr_kit.gltf_selection_kwargs()
    scene = bpy.context.scene
    scene.render.fps = FPS
    _, assets = yr_kit.native_assets(SOURCE, "enemies", names, BLEND_OUT)
    built = []
    materials = {}
    for name in names:
        family, kind = name.split("_")
        ew, ed, eh = BOUNDS[kind]
        if assets[name]["yr_name"] != cast[family][kind]:
            raise ValueError(f"{name}: catalogue and native character name differ")
        scene.name = "Runtime • " + name
        col = assets[name]
        arm, = [o for o in col.objects if o.type == "ARMATURE"]
        inverse = arm.matrix_world.inverted()
        parts = sorted((o for o in col.objects if o.type == "MESH"),
                       key=lambda o: (o.get("yr_order", 10000), o.name))
        for obj in parts:
            local = inverse @ obj.matrix_world
            obj.parent = None
            # Match a newly created delivery object when decomposing the pose.
            obj.rotation_mode = "XYZ"
            obj.matrix_world = local
            for mod in list(obj.modifiers):
                if mod.type == "ARMATURE":
                    obj.modifiers.remove(mod)
            if obj.data.users > 1:
                obj.data = obj.data.copy()
            for i, mat in enumerate(list(obj.data.materials)):
                obj.data.materials[i] = yr_shading.delivery_material(mat, materials)
        arm.location = (0, 0, 0)
        for track in arm.animation_data.nla_tracks:
            track.mute = False
        bpy.context.view_layer.update()
        for o in bpy.context.view_layer.objects:
            o.select_set(False)
        for o in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        # Bake part transforms into the meshes BEFORE joining (same contract as
        # the furniture pipeline: origin at the footprint centre on the floor).
        # Vertex groups merge by bone name.
        bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
        bpy.ops.object.join()
        obj = bpy.context.view_layer.objects.active
        obj.location = (0, 0, 0)
        obj.name = "enemy_" + name
        obj.data.name = "mesh_" + name

        # Footprint/height audit against the design budget.
        bb = [obj.matrix_world @ v.co for v in obj.data.vertices]
        xs = [v.x for v in bb]
        ys = [v.y for v in bb]
        zs = [v.z for v in bb]
        w = max(xs) - min(xs)
        d = max(ys) - min(ys)
        h = max(zs) - min(zs)
        if w > ew + TOL or d > ed + TOL:
            raise RuntimeError(f"{name}: footprint {w:.3f}x{d:.3f} exceeds {ew:.3f}x{ed:.3f}+tol")
        if h > eh + 0.05:
            raise RuntimeError(f"{name}: height {h:.3f} exceeds {eh:.3f}")
        if min(zs) < -0.005:
            raise RuntimeError(f"{name}: dips below floor ({min(zs):.3f})")
        # Facing +v (Blender -Y): the front half must reach further than the back.
        if -min(ys) <= max(ys):
            raise RuntimeError(f"{name}: front extent does not exceed back extent")

        keys = yr_shading.paint(
            obj, height=max(zs),
            keep_bright={"yr_enemy_eyePale", "yr_enemy_iceEye", "yr_enemy_goldEye", "yr_enemy_ember"},
            **PAINT[kind])
        # The figure moves: keep soles, and only cull faces buried inside
        # parts that follow the same bone.
        culled = yr_shading.cull_hidden(obj, floor=False, group=dominant_bone(obj))
        triangles = yr_shading.triangle_count(obj)
        yr_shading.audit_triangles(obj, name)
        audit_skin(obj, arm, name)
        if triangles > TRI_BUDGET and os.environ.get("YR_NO_BUDGET") != "1":
            raise RuntimeError(f"{name}: {triangles} triangles exceeds the {TRI_BUDGET}-triangle budget")

        obj.parent = arm
        mod = obj.modifiers.new("rig", "ARMATURE")
        mod.object = arm
        clips = CLIPS[kind]

        # Preserve the original public URLs for Office.
        folder = OUT_DIR if family == "office" else os.path.join(OUT_DIR, family)
        os.makedirs(folder, exist_ok=True)
        path = os.path.join(folder, kind + ".glb")
        yr_kit.activate(obj)
        arm.select_set(True)
        prefix = name + "."
        _before, size = yr_shading.export_glb(
            path, sel_kw, extra=ANIM_EXPORT,
            rename_animation=lambda n: n[len(prefix):] if n.startswith(prefix) else n)
        exported = yr_shading.glb_animation_names(path)
        if sorted(exported) != sorted(clips):
            raise RuntimeError(f"{name}: exported clips {exported} != authored {clips}")
        if size >= BYTE_BUDGET and os.environ.get("YR_NO_BUDGET") != "1":
            raise RuntimeError(f"{name}: {size} bytes exceeds the {BYTE_BUDGET}-byte budget")
        print(f"[yr] {name:<8} {w:.2f}x{d:.2f}x{h:.2f}  tris={triangles:<5} culled={culled:<4} "
              f"shade={keys:<5} bones={len(arm.data.bones)} clips={','.join(clips)}  {size} B")
        built.append(arm)

    return built


def render_preview(built):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    rows = len(built) // 3
    scene.render.resolution_x = 1440
    scene.render.resolution_y = rows * 580
    # Present one trio per row without overlapping models from different sets.
    for i, arm in enumerate(built):
        arm.location = ((i % 3 - 1) * 2.33, 0, -2.87 * (i // 3))
        arm.rotation_euler.z = 0.29
        for track in arm.animation_data.nla_tracks:
            track.mute = True
        for bone in arm.pose.bones:
            bone.rotation_quaternion = (1, 0, 0, 0)
            bone.location = (0, 0, 0)
    scene.render.filepath = PREVIEW_OUT
    scene.world = bpy.data.worlds.new("yr_enemy_world")
    bg = yr_shading.ensure_nodes(scene.world).nodes.get("Background")
    bg.inputs[0].default_value = (0.55, 0.54, 0.48, 1.0)  # dim backrooms mustard-grey
    bg.inputs[1].default_value = 0.4

    def light(loc, energy, size, target, color=(1, 1, 1)):
        bpy.ops.object.light_add(type="AREA", location=loc)
        lo = bpy.context.active_object
        lo.data.energy = energy
        lo.data.size = size
        lo.data.color = color
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()
        for col in list(lo.users_collection):
            col.objects.unlink(lo)
        scene.collection.objects.link(lo)
        return lo

    for row in range(rows):
        z = 1.0 - 2.87 * row
        light((1.5, -3.6, z + 2.5), 385, 3, (0, 0, z), (1.0, 0.95, 0.86))
        light((-3.0, 1.3, z + 1.8), 280, 3, (0, 0, z), (0.72, 0.84, 1.0))

    bpy.ops.object.camera_add()
    cam = bpy.context.active_object
    mid = 1.16 - 2.87 * (rows - 1) / 2
    cam.location = (0, -8, mid)
    cam.rotation_euler = (Vector((0, 0, mid)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = max(7.12, rows * 2.87)
    scene.camera = cam

    bpy.ops.render.render(write_still=True, scene=scene.name)
    print(f"[yr] preview -> {PREVIEW_OUT}")


def main():
    if not bpy.app.background:
        raise RuntimeError("This batch entry point requires a fresh background session")
    yr_kit.wipe_factory_scene()
    built = build_all()
    if os.environ.get("YR_SKIP_PREVIEW") != "1":
        render_preview(built)
    print("[yr] done")


if __name__ == "__main__":
    main()
