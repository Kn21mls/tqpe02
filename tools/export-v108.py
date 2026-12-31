"""Export NIS_v108 for every mode of the game.

    blender -b --factory-startup /path/to/NIS_v108.blend --python-exit-code 2 \
        -P tools/export-v108.py -- build/school-v108-raw.glb build/v108-textures [build/school-v108-light.blend]

Most surfaces of v108 are node graphs: noise, seams, stains. glTF has none of
that, so every new material is baked here, in one of three ways:
  * a sign, a sheet, a painting: its own picture, small ones joined in atlases;
  * a floor, a ceiling, wood: a square piece that repeats across the surface;
  * everything even: one colour. Those share a few materials per part of the
    school and keep the colour in the vertices, so they cost few draw calls.
Materials that v101 already had go through export_scene.py as before.
Only the in-memory scene is changed.
"""
import json
import re
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector

here = Path(__file__).resolve().parent
args = sys.argv[sys.argv.index("--") + 1:]
textures = Path(args[1]).resolve()
textures.mkdir(parents=True, exist_ok=True)
known = set(json.loads((here / "v101-material-names.json").read_text(encoding="utf-8")))
bound = set(json.loads((here.parent / "rc07-materials.json").read_text(encoding="utf-8")))

scene = next(found for found in bpy.data.scenes if found.name.endswith("Ardan F2"))
bpy.context.window.scene = scene

# ---------- what never leaves the .blend: photographs and the floor-plan display
for ob in scene.objects:
    if any(col.name.startswith("101  |  07   Схема") for col in ob.users_collection):
        ob.hide_render = True
# Four boards show a print cut out of a photograph; only the cut leaves, see bake().
PRINTS = {"IMG_4711_fix.jpg", "Ardan 16 · Книжная полка", "Ardan 27 · IT Jobs", "Ardan 31 · System Development Life Cycle"}
bpy.data.batch_remove([image for image in bpy.data.images if image.name not in PRINTS
                       and (image.name.upper().startswith("IMG_") or image.name.startswith("Ardan "))])
plan = bpy.data.images["V104 • f1_lift.png"]                 # the plan by the lift stays a blank sheet
plan.scale(8, 8)
plan.pixels.foreach_set(np.tile(np.array((.80, .79, .74, 1.), np.float32), 64))

# ---------- the wet-floor sign in the hall of 231 stands on its tips like a V: turn both boards round
sign = bpy.data.objects["102 • UNESCO • знак"].data
yellow = [i for i, m in enumerate(sign.materials) if m.name == "sign_yellow"]
spots = sorted({v for f in sign.polygons if f.material_index in yellow for v in f.vertices})
where = np.array([sign.vertices[v].co for v in spots])
far = where[np.argmax(((where - where[0])[:, :2] ** 2).sum(1))]
second = ((where - far)[:, :2] ** 2).sum(1) < ((where - where[0])[:, :2] ** 2).sum(1)
boards = [where[~second, :2].mean(0), where[second, :2].mean(0)]
for own, middle, other in ((~second, boards[0], boards[1]), (second, boards[1], boards[0])):
    where[own, :2] = 2 * middle - where[own, :2] + (other - middle) / np.linalg.norm(other - middle) * .105
for v, co in zip(spots, where):
    sign.vertices[v].co = co

# ---------- names the game knows its surfaces by
SAME = {"NIS • door_oak • свои оси": "door_oak", "NIS • desk_laminate • свои оси": "desk_laminate.001",
        "NIS • chair_beech • свои оси": "chair_beech.001", "V104 • Стекло": "glass", "106 • Стекло входа": "glass"}
LAMP = re.compile(r"^(V104 • Лампа (холл$|растр|горит|лестница)|106 • Лампа (ЛК3|тамбур|козырька)|V105 • Растр лампы)")
ROLES = [
    ("floor_f1 · ", re.compile(r"^NIS • Плитка холла")),
    ("room_108 · ", re.compile(r"Пол класса|Светлый линолеум|светлый линолеум")),
    ("floor_f2 · ", re.compile(r"[Лл]инолеум|Вставка (шалфей|синяя|терракота)")),
    ("ceiling_108 · ", re.compile(r"Плитка (1|2|3|внутренняя)|Потолок|Т профиль|Балка (белая|шва)|Подшивка")),
    ("stair_108 · ", re.compile(r"Гранит (проступь|плита|площадка|переход)|Подступёнок")),
    ("wall_108 · ", re.compile(r"Стена|Штукатурка|штукатурка|Акцент 23|• Терракота|Панель кремовая|Откос белый|NIS торец"
                               r"|Кирпич оранжевый|Облицовка сизая|Колонна (беж|охра|светлая)|сайдинг|Площадь (цоколь|край перекрытия)")),
    ("blind_108 · ", re.compile(r"Жалюзи")),
]


def role(name):
    if name.startswith("door_108 · "):
        return name
    return next((prefix + name for prefix, rule in ROLES if rule.search(name)), None)


def visible():
    return [o for o in scene.objects if o.type == "MESH" and not o.hide_render and o.visible_get() and len(o.data.polygons)]


def read(collection, name, width, kind=np.float32):
    data = np.empty(len(collection) * width, kind)
    collection.foreach_get(name, data)
    return data.reshape(-1, width) if width > 1 else data


# A mesh used with different materials by different objects becomes one mesh per set.
sets = {}
for ob in visible():
    names = tuple(s.material.name if s.material else "" for s in ob.material_slots)
    key = (ob.data.name, names)
    if key not in sets:
        same = any(other[0] == ob.data.name for other in sets)
        sets[key] = ob.data.copy() if same or ob.data.users > 1 else ob.data
    if sets[key] != ob.data:
        slots = [s.material for s in ob.material_slots]
        ob.data = sets[key]
        for slot, material in zip(ob.material_slots, slots):
            slot.link = "DATA"
            slot.material = material
    else:
        for slot in ob.material_slots:
            if slot.link == "OBJECT":
                material = slot.material
                slot.link = "DATA"
                slot.material = material

# ---------- geometry nobody can see
depsgraph = bpy.context.evaluated_depsgraph_get()


def punch_holes(ob):
    """Each hole of a locker door is a 36-triangle cylinder: keep its outer end as a hexagon."""
    me = ob.data
    sides = read(me.polygons, "loop_total", 1, np.int32)
    caps = np.flatnonzero(sides == 10)
    centers = read(me.polygons, "center", 3)[caps]
    normals = read(me.polygons, "normal", 3)[caps]
    co, starts, loops = read(me.vertices, "co", 3), read(me.polygons, "loop_start", 1, np.int32)[caps], read(me.loops, "vertex_index", 1, np.int32)
    turn = ob.matrix_world.to_3x3()
    verts, faces = [], []
    for center, normal, start in zip(centers, normals, starts):
        origin, out = ob.matrix_world @ Vector(center), (turn @ Vector(normal)).normalized()
        # The inner end looks into the locker, a hand away from its back.
        blocked, _, _, _, hit, _ = scene.ray_cast(depsgraph, origin + out * .003, out, distance=.6)
        if blocked and hit != ob and "Стекло" not in hit.name and "вещи" not in hit.name:
            continue
        ring = co[loops[start:start + 10]]
        axis = ring[0] - center
        side = np.cross(normal, axis)
        base = len(verts)
        for i in range(6):
            a = i * np.pi / 3
            verts.append(center + np.cos(a) * axis + np.sin(a) * side)
        faces.append(list(range(base, base + 6)))
    slot = me.materials[0]
    fresh = bpy.data.meshes.new(me.name)
    fresh.from_pydata([tuple(map(float, v)) for v in verts], [], faces)
    fresh.materials.append(slot)
    ob.data = fresh
    return len(caps), len(faces)


before = after = 0
for ob in visible():
    if "перфорация" in ob.name:
        ends, kept = punch_holes(ob)
        before += ends // 2
        after += kept
print(f"locker holes: {before} cylinders -> {after} hexagons")

# Rounded edges of a millimetre or two cost more triangles than the furniture itself.
edges_before = 0
for ob in visible():
    for modifier in list(ob.modifiers):
        if modifier.type != "BEVEL":
            continue
        if modifier.width >= .003 and len(ob.data.polygons) < 1500:
            modifier.segments = 1
            continue
        ob.modifiers.remove(modifier)
        edges_before += 1
        ob.data.set_sharp_from_angle(angle=.6)
print(f"fine bevels removed from {edges_before} objects")

smooth = 0
for ob in visible():
    me = ob.data
    if ob.name.startswith("mesh_") or ob.modifiers or "перфорация" in ob.name:
        continue
    triangles = int((read(me.polygons, "loop_total", 1, np.int32) - 2).sum())
    if triangles < 1500:
        continue
    # Boxes and boards fall apart under reduction; only dense rounded pieces are thinned.
    edges = read(me.edges, "vertices", 2, np.int32)
    parent = np.arange(len(me.vertices))
    while True:
        low = np.minimum(parent[edges[:, 0]], parent[edges[:, 1]])
        grown = parent.copy()
        np.minimum.at(grown, edges[:, 0], low)
        np.minimum.at(grown, edges[:, 1], low)
        grown = grown[grown]
        if (grown == parent).all():
            break
        parent = grown
    _, where, count = np.unique(parent, return_inverse=True, return_counts=True)
    dense = float((count[where] > 70).mean())
    if dense < .7:
        continue
    # Small and dense gives most: triangles per square metre tell what the eye can still tell apart.
    area = float(read(me.polygons, "area", 1).sum()) * abs(ob.matrix_world.determinant()) ** (2 / 3)
    wanted = max(500, min(triangles, 260 * (area * 20) ** .5))
    ratio = max(.12, wanted / triangles)
    if ratio > .85:
        continue
    modifier = ob.modifiers.new("Web", "DECIMATE")
    modifier.ratio = ratio
    smooth += int(triangles * (1 - ratio))
print(f"rounded pieces: about {smooth} triangles fewer")

# ---------- closed leaves that are one mesh with their porch, or have a name of their own
def loose_parts(ob):
    """The connected pieces of a mesh: which one every face belongs to, and their boxes in the world."""
    me = ob.data
    edges, parent = read(me.edges, "vertices", 2, np.int32), np.arange(len(me.vertices))
    while True:
        low = np.minimum(parent[edges[:, 0]], parent[edges[:, 1]])
        grown = parent.copy()
        np.minimum.at(grown, edges[:, 0], low)
        np.minimum.at(grown, edges[:, 1], low)
        grown = grown[grown]
        if (grown == parent).all():
            break
        parent = grown
    turn = np.array(ob.matrix_world)
    co = read(me.vertices, "co", 3) @ turn[:3, :3].T + turn[:3, 3]
    names, own = np.unique(parent, return_inverse=True)
    low, high = np.full((len(names), 3), 9e9), np.full((len(names), 3), -9e9)
    np.minimum.at(low, own, co)
    np.maximum.at(high, own, co)
    first = read(me.loops, "vertex_index", 1, np.int32)[read(me.polygons, "loop_start", 1, np.int32)]
    return own[first], low, high


def part_off(ob, faces, name):
    """Move some faces of a mesh into an object of their own."""
    pieces = []
    for wanted in (faces, ~faces):
        shape = bmesh.new()
        shape.from_mesh(ob.data)
        shape.faces.ensure_lookup_table()
        bmesh.ops.delete(shape, geom=[f for f, stays in zip(shape.faces, wanted) if not stays], context="FACES")
        pieces.append(ob.data.copy())
        shape.to_mesh(pieces[-1])
        shape.free()
    fresh = ob.copy()
    fresh.name, fresh.data = name, pieces[0]
    for collection in ob.users_collection:
        collection.objects.link(fresh)
    ob.data = pieces[1]


def left_behind(ob, reach=.1):
    """Loose pieces of a mesh that have nothing else of the school within reach: one flag per face."""
    own, low, high = loose_parts(ob)
    turn, spots = ob.matrix_world, [set() for _ in low]
    for face, part in zip(ob.data.polygons, own):
        spots[part].update(face.vertices)
    around = [other for other in visible() if other != ob]
    boxes = np.array([[other.matrix_world @ Vector(c) for c in other.bound_box] for other in around])
    least, most = boxes.min(1) - reach, boxes.max(1) + reach
    back = [other.matrix_world.inverted() for other in around]
    far = [reach / max(1e-6, min(map(abs, other.matrix_world.to_scale()))) for other in around]
    alone = np.ones(len(low), bool)
    for part, vertices in enumerate(spots):
        places = [turn @ ob.data.vertices[v].co for v in sorted(vertices)]
        near = np.flatnonzero((least <= high[part]).all(1) & (most >= low[part]).all(1))
        alone[part] = not any(around[i].closest_point_on_mesh(back[i] @ place, distance=far[i])[0] for i in near for place in places)
    # A piece may also hang on another piece of the same mesh that is held.
    while True:
        held = [part for part in np.flatnonzero(alone) if (~alone & (low <= high[part] + .02).all(1) & (high >= low[part] - .02).all(1)).any()]
        if not held:
            break
        alone[held] = False
    return alone[own], [tuple(round(float(v), 2) for v in middle) for middle in (low[alone] + high[alone]) / 2]


# The other house was moved four metres in the scene; the brackets of its windows still hang where it stood.
brackets = bpy.data.objects["102 • Исправления • кронштейны"]
hanging, spots = left_behind(brackets)
shape = bmesh.new()
shape.from_mesh(brackets.data)
shape.faces.ensure_lookup_table()
bmesh.ops.delete(shape, geom=[f for f, lost in zip(shape.faces, hanging) if lost], context="FACES")
shape.to_mesh(brackets.data)
shape.free()
print(f"brackets that hold nothing: {len(spots)} pieces left out, for example {spots[:6]}", flush=True)

PORCH = ("106 • Вход рамы", "106 • Вход стёкла", "106 • Вход приборы", "106 • Вход листы", "106 • Вход знак на двери")
porch = {name: loose_parts(bpy.data.objects[name]) for name in PORCH}
_, low, high = porch["106 • Вход рамы"]
size = high - low
panels = np.flatnonzero((size[:, 0] > .7) & (size[:, 0] < .9) & (size[:, 1] < .065) & (size[:, 2] > 2.2))
panels = sorted(panels, key=lambda i: (-round(low[i][1], 1), low[i][0]))
print("closed leaves of the main entrance:", [[round(float(v), 2) for v in (*low[i], *high[i])] for i in panels], flush=True)
moved = {name: np.full(len(own), -1) for name, (own, _, _) in porch.items()}
for name, (own, lows, highs) in porch.items():
    middle = (lows + highs) / 2
    for number, panel in enumerate(panels):
        inside = ((np.abs(middle[:, 0] - (low[panel][0] + high[panel][0]) / 2) < size[panel][0] / 2 + .02)
                  & (np.abs(middle[:, 1] - (low[panel][1] + high[panel][1]) / 2) < .16) & (highs[:, 2] < 2.33))
        moved[name][inside[own]] = number
for name in PORCH:
    ob = bpy.data.objects[name]
    solid = np.array(["ПВХ" in s.material.name or "лист" in name.lower() or "знак" in name for s in ob.material_slots])
    solid = solid[np.minimum(read(ob.data.polygons, "material_index", 1, np.int32), len(solid) - 1)]
    for number in range(len(panels)):
        for kind in ("полотно", "фурнитура"):
            faces = (moved[name] == number) & (solid == (kind == "полотно"))
            if faces.any():
                title = f"106 • Дверь входа {number + 1} {kind}" + ("" if name == "106 • Вход рамы" else " · " + name.split("Вход ")[1])
                part_off(ob, faces, title)
                solid, moved[name] = solid[~faces], moved[name][~faces]
# The library: two leaves of oak, each with its notice and its strip.
for name, title in {"Library · oak leaf": "Дверь библиотеки 1 полотно", "Library · slim meeting stile": "Дверь библиотеки 1 полотно · притвор",
                    "Library · small door notice": "Дверь библиотеки 1 полотно · лист", "Library · oak leaf.001": "Дверь библиотеки 2 полотно"}.items():
    bpy.data.objects[name].name = title
bpy.context.view_layer.update()

# ---------- doors a player can open: a leaf of its own, with a room on both sides
LEAF, FITTING = re.compile(r"двер.*(полотн|створк)", re.I), re.compile(r"двер.*(фурнитура|ручк|объявление|бумага|бирка)", re.I)
depsgraph.update()
leaves, shut = set(), []


def clear(ob, corners):
    """Rays through the leaf at knee and chest height, half a metre to each side."""
    middle = sum(corners, Vector()) / len(corners)
    flat = np.array([(c.x - middle.x, c.y - middle.y) for c in corners])
    across = np.linalg.eigh(flat.T @ flat)[1][:, 0]
    normal = Vector((float(across[0]), float(across[1]), 0)).normalized()
    for height in (-.5, .25):
        for side in (-1, 1):
            origin = middle + Vector((0, 0, height)) + normal * side * .12
            hit, _, _, _, other, _ = scene.ray_cast(depsgraph, origin, normal * side, distance=.55)
            if hit and "двер" not in other.name.lower():
                return other.name
    return None


for ob in visible():
    if not LEAF.search(ob.name) or "улиц" in ob.name or ob.name.startswith(("SM_", "102 •")):
        continue
    wall = clear(ob, [ob.matrix_world @ v.co for v in ob.data.vertices])
    if wall:
        shut.append(f"{ob.name} ({wall})")
    else:
        leaves.add(ob.name)
fittings = {ob.name for ob in visible() if FITTING.search(ob.name) and any(
    re.sub(r" (полотн\w*|створк\w*).*", "", leaf) == re.sub(r" (фурнитура|ручк\w*|объявление|бумага|бирка).*", "", ob.name) for leaf in leaves)}
for ob in visible():
    if ob.name in leaves:
        for slot in ob.material_slots:
            if slot.material and slot.material.name in known | {None} and "библиотеки" not in ob.name:
                continue
            title = "door_108 · " + slot.material.name
            if title not in bpy.data.materials:
                slot.material.copy().name = title
            slot.material = bpy.data.materials[title]
print(f"doors that open: {len(leaves)}, fittings {len(fittings)}, shut: {shut}", flush=True)

# ---------- reading materials


def upstream(sock, seen=None):
    seen = set() if seen is None else seen
    for link in sock.links:
        node = link.from_node
        if node.name in seen:
            continue
        seen.add(node.name)
        yield node, link.from_socket
        for i in node.inputs:
            if i.is_linked:
                yield from upstream(i, seen)


PLASTER = re.compile(r"\bpl[SHC]\.png$")


def plaster_of(tree):
    """The node group that lays plaster over a wall: colour, stains and 13 MB of fine relief."""
    return next((n for n in tree.nodes if n.bl_idname == "ShaderNodeGroup" and n.node_tree and any(
        i.bl_idname == "ShaderNodeTexImage" and i.image and PLASTER.search(i.image.name) for i in n.node_tree.nodes)), None)


def zoom_of(node):
    """How much the Mapping nodes stretch a picture: v101 pieces keep their UV sixteen times smaller."""
    zoom = np.ones(2)
    for other, _ in upstream(node.inputs["Vector"]):
        if other.bl_idname == "ShaderNodeMapping" and not other.inputs["Scale"].is_linked:
            zoom *= np.abs(np.array(other.inputs["Scale"].default_value[:2]))
    return zoom


def feed(sock):
    if sock.is_linked:
        return sock.links[0].from_socket
    value = sock.default_value
    return float(value) if isinstance(value, (int, float)) else tuple(value)[:3]


def shade(node):
    kind = node.bl_idname
    if kind == "ShaderNodeBsdfPrincipled":
        return {"base": feed(node.inputs["Base Color"]), "rough": feed(node.inputs["Roughness"]),
                "metal": feed(node.inputs["Metallic"]), "emit": feed(node.inputs["Emission Color"]),
                "strength": feed(node.inputs["Emission Strength"]), "alpha": feed(node.inputs["Alpha"])}
    if kind == "ShaderNodeEmission":
        return {"base": (0., 0., 0.), "emit": feed(node.inputs["Color"]), "strength": feed(node.inputs["Strength"])}
    if kind == "ShaderNodeMixShader":
        ends = [s.links[0].from_node if s.is_linked else None for s in node.inputs[1:3]]
        clear = [e is not None and e.bl_idname == "ShaderNodeBsdfTransparent" for e in ends]
        if any(clear) and not all(clear):
            rest = ends[0 if clear[1] else 1]
            if rest is None:
                return {}
            found = dict(shade(rest))
            if any(n.bl_idname in ("ShaderNodeFresnel", "ShaderNodeLayerWeight") for n, _ in upstream(node.inputs[0])):
                found["alpha"] = .22
            else:
                found["alpha"] = feed(node.inputs[0])
                found["clear_last"] = clear[1]
            return found
        solid = [e for e in ends if e is not None]
        solid.sort(key=lambda e: e.bl_idname != "ShaderNodeBsdfPrincipled")
        return shade(solid[0]) if solid else {}
    if kind == "ShaderNodeAddShader":
        for s in node.inputs:
            if s.is_linked:
                found = shade(s.links[0].from_node)
                if found:
                    return found
    if "Color" in node.inputs:
        return {"base": feed(node.inputs["Color"]),
                "rough": feed(node.inputs["Roughness"]) if "Roughness" in node.inputs else .8}
    return {}


def surface(tree):
    out = next((n for n in tree.nodes if n.bl_idname == "ShaderNodeOutputMaterial" and n.is_active_output), None)
    return out, (out.inputs["Surface"].links[0].from_node if out and out.inputs["Surface"].is_linked else None)


# ---------- the bench: one plane in an empty scene
bench = bpy.data.scenes.new("Web bench")
bench.render.engine = "CYCLES"
bench.cycles.samples = 1
bench.cycles.use_denoising = False
bench.render.bake.margin = 0
bench.render.bake.use_clear = True


used = []


def is_fresh(ob):
    """New pieces keep no vertex colours; those that came from v101 carry their shading there."""
    return not ob.name.startswith("mesh_") and not all(s.material and (s.material.name in known or s.material.name in SAME) for s in ob.material_slots)


def vertex_colours(name, tree, seen=()):
    """What the bench must wear so that a picture multiplied by a vertex colour does not turn black."""
    layers = set()
    for node in tree.nodes:
        if node.bl_idname == "ShaderNodeVertexColor":
            layers.add(node.layer_name)
        elif node.bl_idname == "ShaderNodeAttribute" and node.attribute_type == "GEOMETRY":
            layers.add(node.attribute_name)
        elif node.bl_idname == "ShaderNodeGroup" and node.node_tree and node.node_tree.name not in seen:
            layers |= set(vertex_colours(name, node.node_tree, (*seen, node.node_tree.name)))
    if seen:
        return layers
    found = {}
    for layer in layers:
        colour = np.ones(3)
        for ob, slot in uses[name].parts:
            colours = ob.data.color_attributes
            source = colours.get(layer) if layer else colours[colours.render_color_index] if len(colours) else None
            if not is_fresh(ob) or not source or source.domain != "CORNER":
                continue
            faces = read(ob.data.polygons, "material_index", 1, np.int32) == slot
            own = np.repeat(faces, read(ob.data.polygons, "loop_total", 1, np.int32))
            if own.any():
                colour = read(source.data, "color", 4)[own][:, :3].mean(0)
                break
        found[layer or "Color"] = colour
    return found


def bake(name, channel, corners, uv, normal, width, height):
    """Colour of one channel of a material on a flat piece, in linear light."""
    material = bpy.data.materials[name].copy()
    tree = material.node_tree
    out, node = surface(tree)
    source = shade(node).get(channel)
    if not isinstance(source, bpy.types.NodeSocket):
        used.append(material)
        return source
    glow = tree.nodes.new("ShaderNodeEmission")
    tree.links.new(source, glow.inputs["Color"])
    tree.links.new(glow.outputs[0], out.inputs["Surface"])
    image = bpy.data.images.new("bench", width, height, float_buffer=True, alpha=False)
    target = tree.nodes.new("ShaderNodeTexImage")
    target.image = image
    tree.nodes.active = target
    me = bpy.data.meshes.new("bench")
    order = [0, 1, 2, 3]
    face = (Vector(corners[1]) - Vector(corners[0])).cross(Vector(corners[3]) - Vector(corners[0]))
    if face.dot(Vector(normal)) < 0:
        order = [0, 3, 2, 1]
    me.from_pydata([tuple(map(float, c)) for c in corners], [], [order])
    for layer in {"bench"} | {n.uv_map for n in tree.nodes if n.bl_idname == "ShaderNodeUVMap" and n.uv_map}:
        me.uv_layers.new(name=layer)
    rect = [(uv[0], uv[1]), (uv[2], uv[1]), (uv[2], uv[3]), (uv[0], uv[3])]
    for layer in me.uv_layers:
        for loop, corner in enumerate(order):
            layer.data[loop].uv = rect[corner]
    # The picture itself is always laid across the whole piece.
    canvas = me.uv_layers.new(name="canvas")
    for loop, corner in enumerate(order):
        canvas.data[loop].uv = [(0, 0), (1, 0), (1, 1), (0, 1)][corner]
    me.uv_layers["bench"].active_render = True
    me.uv_layers.active = canvas
    for layer, colour in vertex_colours(name, tree).items():
        attribute = me.color_attributes.new(name=layer, type="FLOAT_COLOR", domain="CORNER")
        attribute.data.foreach_set("color", [*map(float, colour), 1.] * 4)
        if layer == "Color":
            me.color_attributes.active_color = attribute
            me.color_attributes.render_color_index = list(me.color_attributes).index(attribute)
    me.materials.append(material)
    ob = bpy.data.objects.new("bench", me)
    bench.collection.objects.link(ob)
    layer = bench.view_layers[0]
    layer.update()
    ob.select_set(True)
    layer.objects.active = ob
    bpy.ops.object.bake(type="EMIT", uv_layer="canvas", margin=0)
    data = np.empty(width * height * 4, np.float32)
    image.pixels.foreach_get(data)
    bench.collection.objects.unlink(ob)
    used.extend((ob, me, image, material))
    if len(used) > 160:                       # Blender walks the whole file for every single removal.
        bpy.data.batch_remove(used)
        used.clear()
    return np.clip(data.reshape(height, width, 4)[..., :3], 0, None)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x <= .0031308, x * 12.92, 1.055 * np.power(x, 1 / 2.4) - .055)


kept = {}


def keep(name, pixels, alpha=None):
    """Save a picture and load it back, so that the exporter copies the file as it is."""
    height, width = pixels.shape[:2]
    if alpha is None:                         # Thirty locker doors with one print share one file.
        for image, other in kept.get((height, width), ()):
            if np.abs(srgb(other) - srgb(pixels)).max() < .02:
                return image
    image = bpy.data.images.new(name, width, height, alpha=alpha is not None)
    data = np.ones((height, width, 4), np.float32)
    data[..., :3] = srgb(pixels)
    if alpha is not None:
        data[..., 3] = alpha
    image.pixels.foreach_set(data.ravel())
    file = textures / (re.sub(r"[^\w-]+", "_", name) + ".webp")
    image.file_format = "WEBP"
    image.save(filepath=str(file), quality=84)
    bpy.data.images.remove(image)
    loaded = bpy.data.images.load(str(file))
    loaded.name = name
    if alpha is None:
        kept.setdefault((height, width), []).append((loaded, pixels))
    return loaded


def plain(material, base, rough, metal, emit=None, strength=0., alpha=None, repeat="REPEAT", tint=None):
    """Give a material the few nodes glTF can carry. base is a colour or a picture."""
    material.use_nodes = True
    tree = material.node_tree
    if tree.animation_data:
        tree.animation_data_clear()
    tree.nodes.clear()
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    node = tree.nodes.new("ShaderNodeBsdfPrincipled")
    tree.links.new(node.outputs[0], out.inputs["Surface"])
    node.inputs["Roughness"].default_value = float(np.clip(rough, .04, 1))
    node.inputs["Metallic"].default_value = float(np.clip(metal, 0, 1))
    picture = None
    if isinstance(base, bpy.types.Image):
        picture = tree.nodes.new("ShaderNodeTexImage")
        picture.image = base
        picture.extension = repeat
        if tint is None:
            tree.links.new(picture.outputs["Color"], node.inputs["Base Color"])
        else:                                 # glTF knows this as baseColorFactor.
            mix = tree.nodes.new("ShaderNodeMix")
            mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
            mix.inputs[0].default_value = 1
            mix.inputs[7].default_value = (*[float(c) for c in tint], 1)
            tree.links.new(picture.outputs["Color"], mix.inputs[6])
            tree.links.new(mix.outputs[2], node.inputs["Base Color"])
        if alpha == "picture":
            cut = tree.nodes.new("ShaderNodeMath")
            cut.operation = "GREATER_THAN"
            cut.inputs[1].default_value = .5
            tree.links.new(picture.outputs["Alpha"], cut.inputs[0])
            tree.links.new(cut.outputs[0], node.inputs["Alpha"])
    else:
        node.inputs["Base Color"].default_value = (*[float(c) for c in base], 1)
    if isinstance(alpha, float):
        node.inputs["Alpha"].default_value = alpha
        material.surface_render_method = "BLENDED"
    if emit is not None and strength > 0:
        node.inputs["Emission Strength"].default_value = float(strength)
        if isinstance(emit, bpy.types.Image):
            glow = picture if emit is base else tree.nodes.new("ShaderNodeTexImage")
            glow.image = emit
            tree.links.new(glow.outputs["Color"], node.inputs["Emission Color"])
        else:
            node.inputs["Emission Color"].default_value = (*[float(c) for c in emit], 1)


# ---------- where every material is used
class Use:
    def __init__(self):
        self.parts, self.area, self.uv_area = [], 0., 0.
        self.low, self.high = np.full(2, 9e9), np.full(2, -9e9)
        self.normal, self.center, self.facing = np.zeros(3), np.zeros(3), np.zeros(3)


uses, counted = {}, set()
for ob in visible():
    me = ob.data
    if me.name in counted:
        continue
    counted.add(me.name)
    index = read(me.polygons, "material_index", 1, np.int32)
    area = read(me.polygons, "area", 1) * abs(ob.matrix_world.determinant()) ** (2 / 3)
    normal, center = read(me.polygons, "normal", 3), read(me.polygons, "center", 3)
    total = read(me.polygons, "loop_total", 1, np.int32)
    active = next((l for l in me.uv_layers if l.active_render), None)
    uv = read(active.data, "uv", 2) if active else None
    for i, slot in enumerate(ob.material_slots):
        faces = index == i if len(ob.material_slots) > 1 else np.ones(len(index), bool)
        if not slot.material or not faces.any():
            continue
        use = uses.setdefault(slot.material.name, Use())
        use.parts.append((ob, i))
        weight = area[faces]
        use.area += float(weight.sum())
        use.normal += (normal[faces] * weight[:, None]).sum(0)
        use.facing += (np.abs(normal[faces]) * weight[:, None]).sum(0)
        use.center += (center[faces] * weight[:, None]).sum(0)
        if uv is not None:
            own = uv[np.repeat(faces, total)]
            use.low, use.high = np.minimum(use.low, own.min(0)), np.maximum(use.high, own.max(0))
            size = total[faces]
            starts = np.concatenate([[0], np.cumsum(size)[:-1]])
            nxt = np.arange(len(own)) + 1
            nxt[starts + size - 1] = starts
            cross = own[:, 0] * own[nxt, 1] - own[nxt, 0] * own[:, 1]
            use.uv_area += float(np.abs(np.add.reduceat(cross, starts)).sum() / 2)

plans, report = {}, {"decal": 0, "tile": 0, "colour": 0, "kept": 0}


def mean(value, fallback):
    if value is None:
        return fallback
    if isinstance(value, np.ndarray):
        return value.reshape(-1, value.shape[-1]).mean(0)
    return np.array(value if isinstance(value, tuple) else (value,) * 3, float)


bpy.context.window.scene = bench
def shading_share(material):
    """The tiled ceilings let less than half of their vertex shading through, and glTF knows only all of it."""
    for node in material.node_tree.nodes if material.node_tree else ():
        if node.bl_idname != "ShaderNodeVertexColor":
            continue
        for dark in [link.to_node for link in node.outputs["Color"].links]:
            if dark.bl_idname != "ShaderNodeMix" or dark.blend_type != "MULTIPLY":
                continue
            for last in [link.to_node for link in dark.outputs[2].links]:
                if (last.bl_idname == "ShaderNodeMix" and last.blend_type == "MIX" and not last.inputs[0].is_linked
                        and last.inputs[7].is_linked and last.inputs[7].links[0].from_node == dark):
                    return last.inputs[0].default_value
    return 1.


SHARES = {material.name: shading_share(material) for material in bpy.data.materials}   # before they are made plain
GRID = {"NIS • Потолок плитка": 2.4, "NIS • Потолок плитка диагональ": .6 * 2 ** .5 * 4, "NIS • Плитка холла": 2.4}
for name, use in sorted(uses.items()):
    material = bpy.data.materials[name]
    group = plaster_of(material.node_tree) if material.node_tree else None
    if group:
        links = material.node_tree.links
        own_picture = group.inputs["Color"].is_linked or name in bound or name in SAME
        for key, target in [(l.from_socket.name, l.to_socket) for l in links if l.from_node == group]:
            if key == "Color" and own_picture:      # Painted walls of 305 and the game's own pictures stay clean.
                if group.inputs["Color"].is_linked:
                    links.new(group.inputs["Color"].links[0].from_socket, target)
                else:
                    links.remove(target.links[0])
                    target.default_value = group.inputs["Color"].default_value
            elif key == "Normal" or (key == "Roughness" and own_picture):
                links.remove(target.links[0])
                if key == "Roughness":
                    target.default_value = .6
        if own_picture:
            group = None
    if name in SAME or LAMP.search(name) or name in bound or name.startswith(("led_", "kz_led_", "fluor_tube", "Panel diffuser")) or not material.node_tree:
        report["kept"] += 1
        continue
    _, node = surface(material.node_tree)
    parts = shade(node) if node else {}
    if not parts:
        report["kept"] += 1
        continue

    def pictures(value):
        if not isinstance(value, bpy.types.NodeSocket):
            return []
        nodes = [value.node] + [n for i in value.node.inputs if i.is_linked for n, _ in upstream(i)]
        return [n for n in nodes if n.bl_idname == "ShaderNodeTexImage" and n.image]

    art = pictures(parts.get("base")) + pictures(parts.get("emit")) + pictures(parts.get("alpha"))
    # export_scene.py reads a ramp, a mix and a vertex colour. The paving stones and the
    # painted columns outside are drawn by other nodes since, and would come out white.
    base_nodes = [parts["base"].node] + [n for i in parts["base"].node.inputs if i.is_linked for n, _ in upstream(i)] \
        if isinstance(parts.get("base"), bpy.types.NodeSocket) else []
    redrawn = bool(base_nodes) and not art and not any(n.bl_idname in (
        "ShaderNodeValToRGB", "ShaderNodeMix", "ShaderNodeVertexColor", "ShaderNodeAttribute") for n in base_nodes)
    # What v101 showed well stays as it was; only its pictures on plain UV need help.
    largest = max(art, key=lambda n: n.image.size[0] * n.image.size[1], default=None)
    zoom = zoom_of(largest) if largest else np.ones(2)
    if name in known and not group and not redrawn and not (
            art and use.uv_area and ((use.high - use.low) * zoom).max() <= 1.6 and all(n.projection == "FLAT" for n in art)):
        report["kept"] += 1
        continue
    span = use.high - use.low if use.uv_area else None
    decal = bool(art) and not group and span is not None and span.max() <= 1.6 and span.min() > 1e-4 and all(n.projection != "BOX" for n in art)
    strength = parts.get("strength", 0.)
    strength = float(strength) if isinstance(strength, float) else 1.
    glows = strength > 0 and not (isinstance(parts.get("emit"), tuple) and max(parts["emit"]) == 0)
    normal = use.normal if np.linalg.norm(use.normal) > 1e-6 else np.array((0, 0, 1.))
    if decal:
        w, h = np.array(largest.image.size) * zoom
        scale = min(1., 540 * (use.area / max(use.uv_area * w * h, 1e-9)) ** .5)
        scale = min(1., 2 ** (round(np.log2(scale) * 4) / 4))    # Equal doors must get equal pictures.
        shrink = min(1, 1024 / max(w * scale * span[0], h * scale * span[1]))
        width, height = max(8, round(w * scale * span[0] * shrink)), max(8, round(h * scale * span[1] * shrink))
        rect = (*use.low, *use.high)
        corners = [(0, 0, 0), (span[0], 0, 0), (span[0], span[1], 0), (0, span[1], 0)]

        def take(channel):
            return bake(name, channel, corners, rect, (0, 0, 1), width, height)
        plans[name] = {"kind": "decal", "rect": rect}
    else:
        size = GRID.get(name, 1.6 if use.area < 6 else 2.4)
        facing = use.facing / max(use.facing.sum(), 1e-9)
        axes = (0, 1) if facing[2] >= max(facing[0], facing[1]) else (1, 2) if facing[0] > facing[1] else (0, 2)
        middle = use.center / max(use.area, 1e-9)
        step = size * (1 if name in GRID else 2)
        start = np.floor(middle / step) * step
        fixed = [a for a in range(3) if a not in axes][0]
        start[fixed] = middle[fixed]
        corners = []
        for a, b in ((0, 0), (1, 0), (1, 1), (0, 1)):
            point = start.copy()
            point[axes[0]] += a * size
            point[axes[1]] += b * size
            corners.append(point)
        by_uv = use.uv_area > 0 and isinstance(parts.get("base"), bpy.types.NodeSocket) and any(
            n.bl_idname == "ShaderNodeUVMap" or (n.bl_idname == "ShaderNodeTexCoord" and s.name == "UV")
            for i in parts["base"].node.inputs if i.is_linked for n, s in upstream(i))
        density = (use.uv_area / max(use.area, 1e-9)) ** .5 if by_uv else 0.
        rect = (0, 0, 1, 1)
        if by_uv:
            reach = size * density
            low = np.floor((use.low + use.high) / 2 / (2 * reach)) * 2 * reach
            rect = (*low, *(low + reach))
        width = height = 96

        def take(channel, px=None):
            return bake(name, channel, corners, rect, normal, px or width, px or height)
        plans[name] = {"kind": "tile", "size": size, "density": density}
    plan = plans[name]
    base = take("base")
    rough = float(mean(take("rough"), np.full(3, .7))[0])
    metal = float(mean(take("metal"), np.zeros(3))[0])
    alpha = take("alpha")
    if isinstance(alpha, np.ndarray):
        alpha = alpha[..., 0]
        if parts.get("clear_last"):
            alpha = 1 - alpha
        if alpha.min() > .97:
            alpha = 1.
        elif not decal:
            alpha = float(alpha.mean())
    elif alpha is None:
        alpha = 1.
    elif isinstance(alpha, tuple):
        alpha = float(alpha[0])
    if isinstance(alpha, float) and parts.get("clear_last") and alpha < 1:
        alpha = 1 - alpha
    emit = take("emit") if glows else None
    colour = mean(base, np.full(3, .8))
    if min(colour[0], colour[2]) > .9 and colour[1] < .06:   # what Blender paints when there is no picture
        raise SystemExit(f"{name} has lost its picture")
    if not decal:
        contrast = 0.
        if isinstance(base, np.ndarray):
            light = base.mean(-1)
            contrast = float(light.std() / max(light.mean(), .02))
        plan["contrast"] = contrast
        if name not in GRID and (contrast < .05 or use.area < .4 or (use.area < 3 and contrast < .16)):
            plan["kind"] = "colour"
        else:
            px = 1024 if use.area > 90 and not name.startswith("paving") else 512 if use.area > 4 else 256
            base = take("base", px)
    elif isinstance(base, np.ndarray) and not isinstance(alpha, np.ndarray) and np.ptp(srgb(base), axis=(0, 1)).max() < .04:
        base = None                           # An empty screen or a blank sheet needs no picture.
    if not isinstance(base, np.ndarray) and (name not in known or not decal):
        plan["kind"] = "colour" if emit is None or not isinstance(emit, np.ndarray) else plan["kind"]
    if group and plan["kind"] == "tile":      # One plaster for the whole school, each wall in its own colour.
        stock = base / np.maximum(base.reshape(-1, 3).mean(0), 1e-3)
        plan["plaster"] = min(2, int(plan["contrast"] / .12))
    plan.update(colour=colour, rough=rough, metal=metal, alpha=alpha, strength=strength if glows else 0.,
                base=stock if group and plan["kind"] == "tile" else base if plan["kind"] != "colour" else None, area=use.area,
                emit=emit if glows else None)
    report[plan["kind"]] += 1
bpy.data.batch_remove(used)
bpy.context.window.scene = scene
print("materials:", report, flush=True)

# ---------- small opaque pictures travel together, by the part of the school they hang in
def part_of(point):
    x, y, z = point
    if not (-3 < x < 142 and -98 < y < 5):
        return "street"
    return f"{1 if z < 3.3 else 2 if z < 7.1 else 3}-{int(x // 24)}-{int(-y // 24)}"


def middle_of(ob):
    return ob.matrix_world @ (sum((Vector(c) for c in ob.bound_box), Vector()) / 8)


groups = {}
for name, plan in plans.items():
    if plan["kind"] != "decal" or role(name) or name in known:
        continue
    cut = isinstance(plan["alpha"], np.ndarray)
    if not cut and not (isinstance(plan["alpha"], float) and plan["alpha"] > .97):
        continue
    if plan["strength"] or not isinstance(plan["base"], np.ndarray) or max(plan["base"].shape[:2]) > 1000:
        continue
    zones = {part_of(middle_of(ob)) for ob, _ in uses[name].parts}
    groups.setdefault((zones.pop() if len(zones) == 1 else "many") + (" вырез" if cut else ""), []).append(name)
sheets = 0
for zone, names in sorted(groups.items()):
    names.sort(key=lambda n: -plans[n]["base"].shape[0])
    while names:
        side, gap = 1024, 4
        sheet, shelf_x, shelf_y, shelf_h, placed, left = np.zeros((side, side, 4), np.float32), 0, 0, 0, [], []
        for name in names:
            h, w = plans[name]["base"].shape[:2]
            if shelf_x + w + 2 * gap > side:
                shelf_x, shelf_y, shelf_h = 0, shelf_y + shelf_h, 0
            if shelf_y + h + 2 * gap > side:
                left.append(name)
                continue
            cell = np.dstack([plans[name]["base"], plans[name]["alpha"] if zone.endswith("вырез") else np.ones((h, w))])
            sheet[shelf_y:shelf_y + h + 2 * gap, shelf_x:shelf_x + w + 2 * gap] = np.pad(cell, ((gap, gap), (gap, gap), (0, 0)), mode="edge")
            placed.append((name, shelf_x + gap, shelf_y + gap, w, h))
            shelf_x, shelf_h = shelf_x + w + 2 * gap, max(shelf_h, h + 2 * gap)
        filled = max(y + h for _, _, y, _, h in placed) + gap
        tall = next(s for s in (128, 256, 512, 1024) if s >= filled)
        image = keep(f"v108 листы {zone} {sheets}", sheet[:tall, :, :3], sheet[:tall, :, 3] if zone.endswith("вырез") else None)
        shared = bpy.data.materials.new(f"листы 108 · {zone} · {sheets}")
        plain(shared, image, .62, 0., alpha="picture" if zone.endswith("вырез") else None, repeat="EXTEND")
        for name, x, y, w, h in placed:
            plans[name].update(kind="sheet", material=shared, cell=(x / side, y / tall, w / side, h / tall))
        sheets += 1
        names = left
print("atlases:", sheets, flush=True)

# ---------- write the plain materials
plasters = {}
for name, plan in plans.items():
    if plan["kind"] == "sheet" or (plan["kind"] == "colour" and plan["alpha"] == 1. and not plan["strength"] and not role(name)):
        continue
    material = bpy.data.materials[name]
    base, alpha, emit, tint = plan["colour"], plan["alpha"], plan["emit"], None
    if plan["kind"] in ("decal", "tile") and isinstance(plan["base"], np.ndarray):
        if "plaster" in plan:
            level = plan["plaster"]
            if level not in plasters:
                grey = plan["base"].mean(-1, keepdims=True)
                plasters[level] = (keep(f"v108 штукатурка {level}", np.repeat(grey / grey.max(), 3, 2)), float(grey.max()))
            base, peak = plasters[level]
            tint = np.clip(plan["colour"] * peak, 0, 1)
        else:
            base = keep(name, plan["base"], alpha if isinstance(alpha, np.ndarray) else None)
    if isinstance(emit, np.ndarray):
        same = isinstance(plan["base"], np.ndarray) and plan["base"].shape == emit.shape and np.abs(plan["base"] - emit).mean() < .02
        emit = base if same else keep(name + " свет", emit) if plan["kind"] == "decal" else mean(emit, None)
    # Signs glow in Cycles units; the game's own night signs sit between .3 and 1.3.
    strength = min(plan["strength"], 1.3) if plan["strength"] else 0.
    plain(material, base, plan["rough"], plan["metal"], emit, strength,
          "picture" if isinstance(alpha, np.ndarray) else None if alpha == 1. else float(alpha),
          "EXTEND" if plan["kind"] == "decal" else "REPEAT" if name in GRID else "MIRROR", tint)

# ---------- even colours: few materials, the colour itself in the vertices
paints = {}


def paint(plan, zone):
    rough = min((.22, .42, .62, .85), key=lambda r: abs(r - plan["rough"]))
    metal = .8 if plan["metal"] > .5 else 0.
    key = f"краска 108 · {int(rough * 100)}{' металл' if metal else ''} · {zone}"
    if zone == "door_fit":
        key = f"door_fit_108 · {int(rough * 100)}{' металл' if metal else ''}"
    if key not in paints:
        paints[key] = bpy.data.materials.new(key)
        plain(paints[key], (1, 1, 1), rough, metal)
        node = next(n for n in paints[key].node_tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled")
        colour = paints[key].node_tree.nodes.new("ShaderNodeVertexColor")
        colour.layer_name = "Paint"
        paints[key].node_tree.links.new(colour.outputs["Color"], node.inputs["Base Color"])
    return paints[key]


lamp = bpy.data.materials["led_panel"]
# These two look for their colour in the mesh, and what was built of them later has none.
BARE = {"brick_nis_yellow": (.46, .38, .27), "panel_nis_grey": (.36, .37, .38)}
done = set()
for ob in visible():
    me = ob.data
    if me.name in done:
        continue
    done.add(me.name)
    names = [s.material.name if s.material else "" for s in ob.material_slots]
    if not any(n in plans or n in SAME or n in BARE or LAMP.search(n) for n in names):
        continue
    fresh = is_fresh(ob)
    index = read(me.polygons, "material_index", 1, np.int32)
    total = read(me.polygons, "loop_total", 1, np.int32)
    owner = np.repeat(index if len(names) > 1 else np.zeros_like(index), total)
    active = next((l for l in me.uv_layers if l.active_render), None)
    uv = read(active.data, "uv", 2) if active else np.zeros((len(me.loops), 2), np.float32)
    for i, name in enumerate(names):          # A picture may name another layer than the active one.
        material = bpy.data.materials.get(name)
        if name in plans or not material or not material.node_tree:
            continue
        layer = next((n.uv_map for n in material.node_tree.nodes if n.bl_idname == "ShaderNodeUVMap" and n.uv_map in me.uv_layers), None)
        if layer:
            uv[owner == i] = read(me.uv_layers[layer].data, "uv", 2)[owner == i]
    colours, painted = np.ones((len(me.loops), 4), np.float32), False
    if not fresh and len(me.color_attributes):
        shading = me.color_attributes[me.color_attributes.render_color_index]
        if shading.domain == "CORNER":
            colours = read(shading.data, "color", 4).copy()
        for i, name in enumerate(names):
            share = SHARES.get(name, 1.)
            if share < 1 and (colours[owner == i, :3] < 1).any():
                colours[owner == i, :3] = 1 - share * (1 - colours[owner == i, :3])
                shading.data.foreach_set("color", colours.ravel())   # in place: the other materials here read it too
    for i, name in enumerate(names):
        if name in BARE and (colours[owner == i, :3] > .97).all():
            colours[owner == i, :3] = BARE[name]
            painted = True
    zone = "door_fit" if ob.name in fittings else part_of(middle_of(ob)) if me.users == 1 else "общая"
    co = read(me.vertices, "co", 3) * np.array(ob.matrix_world.to_scale())
    corner = co[read(me.loops, "vertex_index", 1, np.int32)]
    normal = np.repeat(read(me.polygons, "normal", 3), total, 0)
    for i, name in enumerate(names):
        own = owner == i
        if LAMP.search(name):
            me.materials[i] = lamp
            continue
        if name in SAME:
            me.materials[i] = bpy.data.materials[SAME[name]]
            continue
        plan = plans.get(name)
        if not plan:
            continue
        if plan["kind"] in ("decal", "sheet"):
            low, high = np.array(plan["rect"][:2]), np.array(plan["rect"][2:])
            own_uv = (uv[own] - low) / (high - low)
            if plan["kind"] == "sheet":
                x, y, w, h = plan["cell"]
                own_uv = np.array((x, y)) + own_uv * np.array((w, h))
                me.materials[i] = plan["material"]
            uv[own] = own_uv
        elif plan["kind"] == "tile":
            if plan["density"]:
                uv[own] = uv[own] / (plan["size"] * plan["density"])
            else:
                n, p = np.abs(normal[own]), corner[own]
                flat = (n[:, 2] >= n[:, 0]) & (n[:, 2] >= n[:, 1])
                along = n[:, 0] > n[:, 1]
                uv[own] = np.where(flat[:, None], p[:, :2], np.where(along[:, None], p[:, 1:], p[:, [0, 2]])) / plan["size"]
        elif plan["alpha"] == 1. and not plan["strength"] and not role(name):
            colours[own, :3] = np.clip(plan["colour"], 0, 1)
            painted = True
            me.materials[i] = paint(plan, zone)
    pictured = any(plans.get(n, {}).get("kind") in ("decal", "sheet", "tile") for n in names)
    if pictured or active:
        for layer in list(me.uv_layers):
            me.uv_layers.remove(layer)
        me.uv_layers.new(name="UVMap").data.foreach_set("uv", uv.astype(np.float32).ravel())
    if fresh or painted:
        for attribute in list(me.color_attributes):
            me.color_attributes.remove(attribute)
    if painted:
        attribute = me.color_attributes.new(name="Paint", type="FLOAT_COLOR", domain="CORNER")
        attribute.data.foreach_set("color", colours.ravel())
        me.color_attributes.active_color = attribute
for name in list(uses):
    title = role(name)
    if title and name not in known and name not in SAME:
        bpy.data.materials[name].name = title
print("paints:", len(paints))
(textures / "plans.json").write_text(json.dumps(
    {n: {k: v if isinstance(v, (str, float, int)) else [float(x) for x in v] if k in ("colour", "rect", "cell") else None
         for k, v in p.items() if k not in ("base", "emit", "material")} for n, p in plans.items()}, ensure_ascii=False, indent=1), encoding="utf-8")

for material in bpy.data.materials:           # One UV layer is left, so no picture needs its name.
    if material.node_tree:
        for node in material.node_tree.nodes:
            if node.bl_idname == "ShaderNodeUVMap":
                node.uv_map = ""

if len(args) > 2:                             # The same school, still with its lamps, for tools/bake_v108_light.py.
    bpy.ops.wm.save_as_mainfile(filepath=str(Path(args[2]).resolve()), copy=True, compress=False)
script = here / "export_scene.py"
exec(compile(script.read_bytes(), str(script), "exec"), {"__file__": str(script)})
