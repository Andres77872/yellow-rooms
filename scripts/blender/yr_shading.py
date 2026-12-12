# Yellow Rooms — shared "painted" vertex shading + GLB compaction for the
# Blender asset pipelines (build_pack.py + packs/*.py, build_enemies.py).
#
# Anime background painters shade props with soft value gradients rather than
# texture detail: a little darker toward the floor, a cool cavity tone where
# parts meet, a faint warm catch-light along convex top edges. We fake that
# per vertex and store it as a COLOR_0 multiplier; the runtime bake
# (src/render/furnitureModels.js bakeFurnitureGeometry) multiplies it with the
# material baseColorFactor, so the part palette stays the single colour source.
#
# The game already runs SSAO, so the baked occlusion is deliberately gentle
# (multiplier ~0.60..1.0): it adds painted form, never crushes to black.
#
# Import-safe helper module (no bpy side effects at import).

import json
import math
import struct

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

SHADE_ATTR = "yr_shade"


# --- Materials -------------------------------------------------------------------

def socket(sockets, identifier):
    """Node socket by its stable identifier (names repeat across data types:
    ShaderNodeMix has three inputs called "A")."""
    for s in sockets:
        if s.identifier == identifier:
            return s
    raise KeyError(f"no socket {identifier!r} in {[s.identifier for s in sockets]}")


def ensure_nodes(idblock):
    """Node tree for a Material/World on every Blender we support: 5.x always
    has one (use_nodes is deprecated, removal planned for 6.0); older builds
    need use_nodes switched on to create it."""
    if getattr(idblock, "node_tree", None) is None and hasattr(idblock, "use_nodes"):
        idblock.use_nodes = True
    return idblock.node_tree


def shaded_material(name, rgb, metallic=0.0, roughness=0.78):
    """Principled material whose Base Color = ColorAttribute x constant.

    That exact node pattern (Mix/MULTIPLY, factor 1) is what the glTF exporter
    recognizes as `baseColorFactor` + `COLOR_0`, and Cycles/EEVEE show the
    painted shading on the evaluated delivery mesh.
    """
    m = bpy.data.materials.new(name)
    ensure_nodes(m)
    # Closed meshes: single-sided export (smaller JSON, correct semantics).
    m.use_backface_culling = True
    nodes, links = m.node_tree.nodes, m.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    attr = nodes.new("ShaderNodeVertexColor")
    attr.layer_name = SHADE_ATTR
    attr.location = (-520, 260)
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.location = (-260, 260)
    socket(mix.inputs, "Factor_Float").default_value = 1.0
    socket(mix.inputs, "B_Color").default_value = (rgb[0], rgb[1], rgb[2], 1.0)
    links.new(attr.outputs["Color"], socket(mix.inputs, "A_Color"))
    links.new(socket(mix.outputs, "Result_Color"), bsdf.inputs["Base Color"])
    m.diffuse_color = (rgb[0], rgb[1], rgb[2], 1.0)
    return m


def delivery_material(material, cache):
    """Read the artist's Principled values and preserve the runtime surface key."""
    if material not in cache:
        name = "yr_" + material["yr_surface"]
        bsdf = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        cache[material] = shaded_material(
            name, tuple(bsdf.inputs["Base Color"].default_value)[:3],
            bsdf.inputs["Metallic"].default_value, bsdf.inputs["Roughness"].default_value)
        if cache[material].name != name:
            raise ValueError(f"Duplicate runtime surface {name} on {material.name}")
    return cache[material]


# --- Painted vertex shading ---------------------------------------------------------

def _radical_inverse(i):
    bits = 0.0
    f = 0.5
    while i:
        bits += f * (i & 1)
        i >>= 1
        f *= 0.5
    return bits


def _hemisphere(n):
    """Deterministic cosine-weighted hemisphere (Hammersley), z = normal."""
    dirs = []
    for i in range(n):
        u = (i + 0.5) / n
        phi = math.tau * _radical_inverse(i + 1)
        r = math.sqrt(u)
        dirs.append((r * math.cos(phi), r * math.sin(phi), math.sqrt(max(0.0, 1.0 - u))))
    return dirs


def _smoothstep(e0, e1, x):
    t = min(1.0, max(0.0, (x - e0) / (e1 - e0)))
    return t * t * (3 - 2 * t)


def paint(obj, height=None, ao_dist=0.26, ao_floor=0.68, ao_gamma=1.18,
          grad_floor=0.83, grad_span=0.72, rim=0.052, rays=56, floor_weight=0.5,
          min_value=0.64, cool=(0.10, 0.04), warm=(0.012, 0.035), keep_bright=(),
          floor_z=0.0):
    """Bake the painted multiplier into a CORNER float color attribute.

    obj        joined mesh at the identity transform, Blender Z-up, floor z=0.
    height     model height for the vertical gradient (defaults to its bbox).
    ao_dist    occlusion search radius in metres (plus a virtual floor at z=0).
    ao_floor   multiplier at full occlusion (remapped AO range ao_floor..1).
    grad_floor multiplier at the floor end of the vertical gradient.
    grad_span  fraction of the height over which the gradient reaches 1.
    rim        lift for convex up-facing bevel/shoulder normals (the painted
               top-edge catch light); flat faces sit at 1 - rim.
    floor_weight  share of occlusion the virtual floor contributes: the game's
               SSAO already grounds every piece, so the bake only hints at it.
    min_value  floor of the final multiplier (never crush toward black).
    cool/warm  (red, green) cut in shadow; (green, blue) cut on the rim, so
               cavities read slightly cool and catch-lights slightly warm.
    keep_bright material names left at 1.0 (LEDs, eyes: pure signal colours).
    floor_z    z of the virtual floor plane and of the gradient's base: 0 for
               the floor contract, the model's min z for kits that extend
               below their origin (a pool ladder, a sunk stair stringer).
               None drops the virtual floor and bases the gradient on the
               mesh's own min z.

    Values are keyed per (vertex, corner normal): corners that already share
    a vertex AND normal get the same colour, so the exporter never has to
    split extra vertices for the colour attribute.
    """
    mesh = obj.data
    verts = [v.co.copy() for v in mesh.vertices]
    polys = [tuple(p.vertices) for p in mesh.polygons]
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    # The gradient base and virtual floor plane (0 = the floor contract);
    # floor_z=None has no floor plane, so the gradient starts at the mesh.
    zmin = floor_z if floor_z is not None else min((v.z for v in verts), default=0.0)
    if height is None:
        height = max((v.z for v in verts), default=1.0) - zmin
    height = max(height, 1e-3)

    corner_normals = [Vector(cn.vector) for cn in mesh.corner_normals]
    bright_idx = {i for i, m in enumerate(mesh.materials) if m and m.name in keep_bright}
    loop_poly = [0] * len(mesh.loops)
    for p in mesh.polygons:
        for li in p.loop_indices:
            loop_poly[li] = p.index

    hemi = _hemisphere(rays)
    cache = {}
    colors = np.ones((len(mesh.loops), 4), dtype=np.float32)
    eps = min(0.0025, 0.001 + height * 0.001)
    for li, loop in enumerate(mesh.loops):
        if mesh.polygons[loop_poly[li]].material_index in bright_idx:
            continue
        vi = loop.vertex_index
        n = corner_normals[li]
        key = (vi, round(n.x, 3), round(n.y, 3), round(n.z, 3))
        rgb = cache.get(key)
        if rgb is None:
            rgb = _shade_point(bvh, verts[vi], n, hemi, eps, ao_dist, ao_floor, ao_gamma,
                               height, zmin, grad_floor, grad_span, rim, cool, warm,
                               floor_weight, min_value, floor_z is not None)
            cache[key] = rgb
        # A cool bounce in recesses and warm grazing wear on convex edges.
        # Object space fixes the variation to the part during motion.
        p = verts[vi]
        face = mesh.polygons[loop_poly[li]]
        key_name = mesh.materials[face.material_index].name
        grain = 0.5 + 0.5 * math.sin(p.x * 7.1 + p.y * 3.7 + p.z * 11.3)
        if key_name.endswith(('woodMid','shelfWood','woodDark','mahogany','laminate')):
            tint = (1.0, 0.97 + 0.025 * grain, 0.92 + 0.06 * grain)
        elif key_name.endswith(('legMetal','applianceSteel','chrome','valveBrass')):
            tint = (0.935 + 0.06 * max(n.z, 0), 0.965, 1.0)
        elif key_name.endswith(('sofaCushion','fabric','towel','blanket','seatPlush','moquette')):
            roll = 0.94 + 0.06 * abs(n.z)
            tint = (roll, roll, 0.97 + 0.03 * grain)
        elif key_name.startswith('yr_enemy_'):
            tint = (0.97 + 0.03 * grain, 0.965 + 0.035 * grain, 1.0)
        else:
            tint = (0.97 + 0.03 * grain, 0.985 + 0.015 * grain, 1.0)
        colors[li, 0:3] = [max(0.60, c * t) for c, t in zip(rgb, tint)]

    attr = mesh.color_attributes.get(SHADE_ATTR)
    if attr is not None:
        mesh.color_attributes.remove(attr)
    attr = mesh.color_attributes.new(SHADE_ATTR, "FLOAT_COLOR", "CORNER")
    attr.data.foreach_set("color", colors.ravel())
    mesh.color_attributes.active_color = attr
    mesh.color_attributes.render_color_index = mesh.color_attributes.find(SHADE_ATTR)
    return len(cache)


def _shade_point(bvh, p, n, hemi, eps, dist, ao_floor, gamma, height, zmin,
                 grad_floor, grad_span, rim, cool, warm, floor_weight, min_value,
                 floor_plane=True):
    if n.length < 1e-6:
        n = Vector((0, 0, 1))
    n = n.normalized()
    a = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
    t = a.cross(n).normalized()
    b = n.cross(t)
    origin = p + n * eps
    occl = 0.0
    for dx, dy, dz in hemi:
        d = t * dx + b * dy + n * dz
        hit = dist
        weight = 1.0
        loc, hn, _i, hd = bvh.ray_cast(origin, d, dist)
        if loc is not None:
            # Starting inside another part (a leg sunk into a top): the ray
            # meets a back face. Treat it as contact — fully occluded.
            hit = 0.0 if hn.dot(d) > 0 else hd
        if floor_plane and d.z < -1e-4 and origin.z > zmin - 1e-4:
            tf = (origin.z - zmin) / -d.z
            if tf < hit:
                hit, weight = tf, floor_weight
        if hit < dist:
            f = hit / dist
            occl += weight * (1.0 - f) * (1.0 - f)
    ao = 1.0 - occl / len(hemi)
    ao_m = ao_floor + (1.0 - ao_floor) * (ao ** gamma)

    h = (p.z - zmin) / (height * grad_span)
    g = grad_floor + (1.0 - grad_floor) * _smoothstep(0.0, 1.0, h)

    # Catch light on convex top edges: bevel strips / shoulders whose normal
    # sits between up and sideways. Flat tops and walls both stay at 1 - rim.
    up = max(0.0, n.z)
    lift = math.sin(math.pi * min(1.0, up / 0.95)) if 0.05 < up < 0.95 else 0.0
    e = (1.0 - rim) + rim * lift

    m = max(min_value, min(1.0, ao_m * g * e))
    dark = 1.0 - m
    r = m * (1.0 - cool[0] * dark)
    gg = m * (1.0 - cool[1] * dark) * (1.0 - warm[0] * lift)
    bb = m * (1.0 - warm[1] * lift)
    return (r, gg, bb)


# --- Hidden-face culling ----------------------------------------------------------------

def _buried(bvh, p, n, eps=0.003, probes=((0, 0, 1), (0.7, 0, 0.7), (-0.7, 0, 0.7),
                                          (0, 0.7, 0.7), (0, -0.7, 0.7)), group=None, key=None,
            floor_z=0.0):
    """True when a point just off the surface sits inside another closed part
    (every probe ray meets a back face — of a face in the same `group`, when
    one is given) or under the floor."""
    if n.length < 1e-6:
        return False
    n = n.normalized()
    a = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
    t = a.cross(n).normalized()
    b = n.cross(t)
    origin = p + n * eps
    if floor_z is not None and origin.z < floor_z - 1e-4:
        return group is None
    for dx, dy, dz in probes:
        d = (t * dx + b * dy + n * dz).normalized()
        loc, hn, hi, _d = bvh.ray_cast(origin, d, 4.0)
        if loc is None or hn.dot(d) <= 0:
            return False
        if group is not None and group(hi) != key:
            return False
    return True


def cull_hidden(obj, floor=True, group=None, floor_z=0.0):
    """Delete faces nobody can ever see: faces lying on the floor facing down,
    and faces whose corners, edge midpoints and centre are all sunk inside
    another part (book bottoms on shelves, leg tops inside table tops, joint
    spheres inside limbs). Run AFTER paint() so occlusion saw closed parts.

    Skinned figures move, so a face hidden in the rest pose can surface later:
    `floor=False` keeps soles that lift off the floor mid-stride, and `group`
    (face index -> key, e.g. its dominant bone) only counts a face as buried
    when every enclosing face shares its key, so a torso patch under a
    shoulder cap survives the shrug that uncovers it.
    `floor_z` moves the floor plane both rules use (a kit whose origin sits
    above its lowest point); `floor_z=None` disables the floor rules.
    Returns the number of faces removed."""
    mesh = obj.data
    verts = [v.co.copy() for v in mesh.vertices]
    polys = [tuple(p.vertices) for p in mesh.polygons]
    bvh = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    doomed = []
    for poly in mesh.polygons:
        n = poly.normal
        pts = [verts[i] for i in poly.vertices]
        if floor and floor_z is not None and n.z < -0.95 and max(p.z for p in pts) < floor_z + 0.003:
            doomed.append(poly.index)
            continue
        probes = pts + [(pts[i] + pts[(i + 1) % len(pts)]) / 2 for i in range(len(pts))]
        probes.append(poly.center)
        # Pull probes slightly toward the centre so contact edges shared with
        # a visible neighbour face do not count as buried by accident.
        c = poly.center
        key = group(poly.index) if group else None
        if all(_buried(bvh, c + (q - c) * 0.96, n, group=group, key=key, floor_z=floor_z) for q in probes):
            doomed.append(poly.index)
    if not doomed:
        return 0
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bm.faces.ensure_lookup_table()
    bmesh.ops.delete(bm, geom=[bm.faces[i] for i in doomed], context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(mesh)
    bm.free()
    mesh.update()
    return len(doomed)


# --- GLB compaction ---------------------------------------------------------------------

_GLB_MAGIC = 0x46546C67
_JSON = 0x4E4F534A
_BIN = 0x004E4942
_COMP = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
_NCOMP = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def _short_floats(obj, table):
    if isinstance(obj, float):
        key = "@@yrf%d@@" % len(table)
        f32 = np.float32(obj)
        text = np.format_float_positional(f32, unique=True, trim="-")
        if float(np.float32(float(text))) != float(f32):  # paranoia: exact f32 round-trip
            text = repr(float(f32))
        table[key] = text
        return key
    if isinstance(obj, dict):
        return {k: _short_floats(v, table) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_short_floats(v, table) for v in obj]
    return obj


def _accessor_bytes(js, binchunk, acc):
    """The tightly packed bytes of a (non-interleaved, non-sparse) accessor."""
    if "sparse" in acc or acc.get("bufferView") is None:
        raise RuntimeError("sparse / view-less accessor not supported by compact_glb")
    view = js["bufferViews"][acc["bufferView"]]
    size = np.dtype(_COMP[acc["componentType"]]).itemsize * _NCOMP[acc["type"]]
    stride = view.get("byteStride", 0) or size
    if stride != size:
        raise RuntimeError("interleaved accessor not supported by compact_glb")
    start = view.get("byteOffset", 0) + acc.get("byteOffset", 0)
    return binchunk[start:start + size * acc["count"]]


def _quantize_weights(data):
    """Skin weights -> normalized UNSIGNED_BYTE rows summing to exactly 255
    (largest remainder), so quantization never breaks the unit-sum rule."""
    total = data.sum(axis=1, keepdims=True)
    w = np.where(total > 0, data / np.where(total > 0, total, 1), [[1.0, 0.0, 0.0, 0.0]])
    scaled = w * 255.0
    out = np.floor(scaled)
    short = (255 - out.sum(axis=1)).astype(np.int64)
    order = np.argsort(-(scaled - out), axis=1, kind="stable")
    rows = np.arange(len(out))
    for k in range(4):
        pick = short > k
        out[rows[pick], order[pick, k]] += 1
    return out.astype(np.uint8)


_REST = {"translation": [0.0, 0.0, 0.0], "rotation": [0.0, 0.0, 0.0, 1.0], "scale": [1.0, 1.0, 1.0]}


def _compact_animations(js, data, tol=2e-5):
    """Drop channels that hold their node's rest value for the whole clip (the
    exporter keeps them; three.js restores unbound properties to rest anyway),
    and store rotation keys as normalized SHORT quaternions (core glTF 2.0)."""
    for anim in js.get("animations", []):
        keep = []
        for ch in anim["channels"]:
            path = ch["target"].get("path")
            node = js["nodes"][ch["target"]["node"]]
            smp = anim["samplers"][ch["sampler"]]
            acc = js["accessors"][smp["output"]]
            if path in _REST and smp.get("interpolation", "LINEAR") != "CUBICSPLINE":
                vals = _read_accessor_from(data[smp["output"]], acc)
                rest = np.array(node.get(path, _REST[path]))
                if path == "rotation":
                    # q and -q are the same rotation.
                    same = np.minimum(np.abs(vals - rest).max(axis=1), np.abs(vals + rest).max(axis=1))
                else:
                    same = np.abs(vals - rest).max(axis=1)
                if same.max() <= tol:
                    continue
            keep.append(ch)
        used = sorted({ch["sampler"] for ch in keep})
        remap = {old: new for new, old in enumerate(used)}
        anim["samplers"] = [anim["samplers"][i] for i in used]
        for ch in keep:
            ch["sampler"] = remap[ch["sampler"]]
        anim["channels"] = keep
        for ch in keep:
            if ch["target"].get("path") != "rotation":
                continue
            ai = anim["samplers"][ch["sampler"]]["output"]
            acc = js["accessors"][ai]
            if acc["componentType"] != 5126:
                continue
            vals = _read_accessor_from(data[ai], acc)
            q = vals / np.maximum(np.linalg.norm(vals, axis=1, keepdims=True), 1e-12)
            data[ai] = np.rint(np.clip(q, -1.0, 1.0) * 32767.0).astype(np.int16).tobytes()
            acc["componentType"] = 5122
            acc["normalized"] = True
            acc.pop("min", None)
            acc.pop("max", None)
    js["animations"] = [a for a in js.get("animations", []) if a["channels"]]
    if not js["animations"]:
        js.pop("animations")


def _read_accessor_from(raw, acc):
    dtype = np.dtype(_COMP[acc["componentType"]])
    arr = np.frombuffer(raw, dtype=dtype).reshape(acc["count"], _NCOMP[acc["type"]]).astype(np.float64)
    if acc.get("normalized"):
        arr /= float(np.iinfo(dtype).max)
    return arr


def _accessor_refs(js):
    """Yield (container, key) pairs that hold an accessor index."""
    for mesh in js.get("meshes", []):
        for prim in mesh["primitives"]:
            for k in prim["attributes"]:
                yield prim["attributes"], k
            if "indices" in prim:
                yield prim, "indices"
            for target in prim.get("targets", []):
                for k in target:
                    yield target, k
    for skin in js.get("skins", []):
        if "inverseBindMatrices" in skin:
            yield skin, "inverseBindMatrices"
    for anim in js.get("animations", []):
        for smp in anim["samplers"]:
            yield smp, "input"
            yield smp, "output"


def compact_glb(path, rename_animation=None):
    """Repack COLOR_0 as normalized UNSIGNED_BYTE VEC4 (4 B/vertex instead of
    the exporter's 12 B float VEC3 / 8 B ushort VEC4) and print every JSON
    float as its shortest exact float32 literal. Skinned exports also get
    WEIGHTS_0 as unit-sum normalized UNSIGNED_BYTE (4 B instead of 16 B),
    rest-valued animation channels dropped, SHORT rotation keys and shared
    keyframe-time accessors. `rename_animation(name)` rewrites clip names.
    Every surviving accessor gets its own tightly packed bufferView.
    Returns (before, after)."""
    raw = open(path, "rb").read()
    magic, _ver, _length = struct.unpack_from("<III", raw, 0)
    if magic != _GLB_MAGIC:
        raise RuntimeError(f"{path}: not a GLB")
    jlen, jtype = struct.unpack_from("<II", raw, 12)
    assert jtype == _JSON
    js = json.loads(raw[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack_from("<II", raw, off)
    assert btype == _BIN
    binchunk = raw[off + 8: off + 8 + blen]

    accessors = js["accessors"]
    data = [_accessor_bytes(js, binchunk, acc) for acc in accessors]
    repacked = set()
    for mesh in js["meshes"]:
        for prim in mesh["primitives"]:
            # Small Blender material groups fit in core glTF byte indices.
            # Preserve the all-ones restart sentinel as required by glTF.
            ix = prim.get('indices')
            if ix is not None and accessors[ix]['componentType'] in (5123, 5125):
                ids = np.frombuffer(data[ix], dtype=_COMP[accessors[ix]['componentType']])
                if ids.size and int(ids.max()) < 255:
                    data[ix] = ids.astype(np.uint8).tobytes()
                    accessors[ix]['componentType'] = 5121
            ai = prim["attributes"].get("COLOR_0")
            acc = accessors[ai] if ai is not None else None
            if acc is not None and ai not in repacked and not (acc["componentType"] == 5121 and acc["type"] == "VEC4"):
                vals = _read_accessor_from(data[ai], acc)
                out = np.full((acc["count"], 4), 255, dtype=np.uint8)
                out[:, :3] = np.clip(np.rint(np.clip(vals[:, :3], 0.0, 1.0) * 255.0), 0, 255)
                data[ai] = out.tobytes()
                acc.update(componentType=5121, type="VEC4", normalized=True)
                acc.pop("min", None)
                acc.pop("max", None)
                repacked.add(ai)
            ai = prim["attributes"].get("WEIGHTS_0")
            acc = accessors[ai] if ai is not None else None
            if acc is not None and ai not in repacked and acc["componentType"] == 5126:
                data[ai] = _quantize_weights(_read_accessor_from(data[ai], acc)).tobytes()
                acc.update(componentType=5121, normalized=True)
                acc.pop("min", None)
                acc.pop("max", None)
                repacked.add(ai)
    _compact_animations(js, data)
    for anim in js.get("animations", []):
        if rename_animation:
            anim["name"] = rename_animation(anim["name"])

    # Identical index patterns, normals, colours and time arrays can share
    # an accessor within a file. Never alias vertex data with index storage.
    order, remap, seen = [], {}, {}
    for holder, key in _accessor_refs(js):
        old = holder[key]
        if old in remap:
            holder[key] = remap[old]
            continue
        acc = accessors[old]
        sig = None
        if key in ("input", "indices", "NORMAL", "COLOR_0"):
            sig = (key, acc["componentType"], acc["type"], acc["count"],
                   acc.get("normalized", False), data[old])
            if sig in seen:
                remap[old] = seen[sig]
                holder[key] = seen[sig]
                continue
        remap[old] = len(order)
        if sig is not None:
            seen[sig] = remap[old]
        order.append(old)
        holder[key] = remap[old]

    blob = bytearray()
    views, new_accessors = [], []
    for old in order:
        acc = dict(accessors[old])
        while len(blob) % 4:
            blob.append(0)
        acc.pop("byteOffset", None)
        acc["bufferView"] = len(views)
        # Frozen contract: buffer, byteLength, byteOffset is the exporter's own
        # key order (the committed GLBs use it). Changing it rewrites every
        # GLB's JSON without changing its content, so leave it alone.
        views.append({"buffer": 0, "byteLength": len(data[old]), "byteOffset": len(blob)})
        blob.extend(data[old])
        new_accessors.append(acc)
    while len(blob) % 4:
        blob.append(0)
    js["accessors"] = new_accessors
    js["bufferViews"] = views
    js["buffers"][0]["byteLength"] = len(blob)

    table = {}
    text = json.dumps(_short_floats(js, table), separators=(",", ":"), ensure_ascii=False)
    for key, lit in table.items():
        text = text.replace('"%s"' % key, lit)
    jbytes = bytearray(text.encode("utf-8"))
    while len(jbytes) % 4:
        jbytes.append(0x20)
    total = 12 + 8 + len(jbytes) + 8 + len(blob)
    with open(path, "wb") as f:
        f.write(struct.pack("<III", _GLB_MAGIC, 2, total))
        f.write(struct.pack("<II", len(jbytes), _JSON))
        f.write(jbytes)
        f.write(struct.pack("<II", len(blob), _BIN))
        f.write(blob)
    return len(raw), total


def export_glb(path, sel_kw, extra=None, rename_animation=None):
    """Shared glTF export settings for both pipelines (+ compaction). Rigged
    enemies pass `extra` to turn skins/animations back on."""
    kwargs = dict(
        filepath=path,
        export_format="GLB",
        export_apply=True,
        use_active_scene=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_skins=False,
        export_morph=False,
        # Flat part colours: UV seams would only duplicate vertices.
        export_texcoords=False,
        export_normals=True,
        export_materials="EXPORT",
        # COLOR_0 = the painted multiplier the materials multiply in.
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=False,
        export_active_vertex_color_when_no_material=False,
    )
    kwargs.update(sel_kw)
    if extra:
        kwargs.update(extra)
    bpy.ops.export_scene.gltf(**kwargs)
    return compact_glb(path, rename_animation)


def audit_triangles(obj, name, min_area=1e-9):
    """Fail the build on zero-area triangles (the vitest contract rejects
    them: they have no usable face normal for winding/outline checks)."""
    mesh = obj.data
    mesh.calc_loop_triangles()
    bad = [t.index for t in mesh.loop_triangles if t.area < min_area]
    if bad:
        raise RuntimeError(f"{name}: {len(bad)} degenerate triangles (e.g. #{bad[0]})")


def triangle_count(obj):
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def glb_animation_names(path):
    """Clip names stored in a GLB (export audit)."""
    raw = open(path, "rb").read()
    jlen = struct.unpack_from("<I", raw, 12)[0]
    return [a.get("name", "") for a in json.loads(raw[20:20 + jlen]).get("animations", [])]
