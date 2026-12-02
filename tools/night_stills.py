"""Night stills of the school for the site backgrounds (lobby, map corrections, link previews).

    blender -b <copy of the master .blend> -P tools/night_stills.py -- <out_dir> list
    blender -b <copy> -P tools/night_stills.py -- <out_dir> preview [shot ...]
    blender -b <copy> -P tools/night_stills.py -- <out_dir> final [shot ...]

`list` prints cameras, lights, emissive materials and colour settings. `preview` and `final`
switch the copy to night lighting and render the shots below. Nothing is saved back to the
.blend: run it on a copy anyway. On a small GPU, render one shot per Blender process: a full
shadow pool can make EEVEE silently reuse the previous frame.
"""
import math
import sys
import zlib
from pathlib import Path

import bpy
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out = Path(args[0] if args else "night_out").resolve()
mode = args[1] if len(args) > 1 else "list"
only = set(args[2:])
out.mkdir(parents=True, exist_ok=True)
scene = bpy.context.scene


def enum_items(owner, prop):
    return [i.identifier for i in owner.bl_rna.properties[prop].enum_items]


def emission_strength(mat):
    if not mat or not mat.use_nodes or not mat.node_tree:
        return 0.0
    best = 0.0
    for node in mat.node_tree.nodes:
        if node.type == "EMISSION":
            best = max(best, node.inputs[1].default_value)
        elif node.type == "BSDF_PRINCIPLED":
            strength = node.inputs.get("Emission Strength")
            color = node.inputs.get("Emission Color") or node.inputs.get("Emission")
            if strength and color:
                c = color.default_value
                if color.is_linked or max(c[0], c[1], c[2]) > 0.001:
                    best = max(best, strength.default_value)
    return best


def collection_path(ob):
    return ", ".join(c.name for c in ob.users_collection)


def list_scene():
    print("BLENDER", bpy.app.version_string, "engine:", scene.render.engine)
    print("engines:", enum_items(scene.render, "engine"))
    vs = scene.view_settings
    print("view:", vs.view_transform, "look:", vs.look, "exposure:", vs.exposure, "gamma:", vs.gamma)
    print("looks:", enum_items(vs, "look"))
    print("white balance:", [p for p in ("use_white_balance", "white_balance_temperature", "white_balance_tint") if hasattr(vs, p)])
    print("file formats:", enum_items(scene.render.image_settings, "file_format"))
    world = scene.world
    if world and world.use_nodes:
        for node in world.node_tree.nodes:
            extra = ""
            if node.type == "BACKGROUND":
                extra = f" color={tuple(round(v, 3) for v in node.inputs[0].default_value)} linked={node.inputs[0].is_linked} strength={node.inputs[1].default_value:.3f}"
            print("world node:", node.type, node.name, extra)
    print("\nCAMERAS")
    for ob in sorted((o for o in scene.objects if o.type == "CAMERA"), key=lambda o: o.name):
        loc = tuple(round(v, 2) for v in ob.matrix_world.translation)
        rot = tuple(round(math.degrees(v), 1) for v in ob.matrix_world.to_euler())
        print(f"  {ob.name!r} loc={loc} rot={rot} lens={ob.data.lens:.1f} [{collection_path(ob)}]")
    print("\nLIGHTS by collection")
    groups = {}
    for ob in scene.objects:
        if ob.type != "LIGHT":
            continue
        key = (collection_path(ob), ob.data.type)
        g = groups.setdefault(key, [0, 0.0, ob.name])
        g[0] += 1
        g[1] += ob.data.energy
    for (coll, kind), (n, energy, example) in sorted(groups.items(), key=lambda kv: -kv[1][0]):
        print(f"  {n:4d} x {kind:5s} sum={energy:9.1f}  [{coll}]  e.g. {example!r}")
    print("\nEMISSIVE MATERIALS")
    users = {}
    for ob in scene.objects:
        if ob.type == "MESH":
            for slot in ob.material_slots:
                if slot.material:
                    users.setdefault(slot.material.name, []).append(ob.name)
    for mat in bpy.data.materials:
        s = emission_strength(mat)
        if s > 0 and mat.name in users:
            print(f"  {mat.name!r} strength={s:.2f} objects={len(users[mat.name])} e.g. {users[mat.name][:3]}")
    print("\nSIGN-LIKE OBJECTS")
    for ob in scene.objects:
        low = ob.name.lower()
        if any(k in low for k in ("выход", "exit", "шығу", "sign", "табличк", "указат")):
            print(f"  {ob.name!r} {ob.type} loc={tuple(round(v, 2) for v in ob.matrix_world.translation)} [{collection_path(ob)}]")


if mode == "list":
    list_scene()
    sys.exit(0)

# ---------------------------------------------------------------- night lighting

# Shots: key -> (camera name, exposure offset in EV).
SHOTS = {
    "corridor": ("V16_05 • Математический коридор", 0.25),
    "hall": ("V57 · За шкафчиками · к гардеробу", 0.1),
    "corridor-f2": ("V58 · Коридор второго этажа", 0.0),
    "atrium": ("cam_ref_chandelier", 0.0),
    "gallery": ("cam_glass_gallery", -0.1),
    "exit-f2": ("V74 • Физика, вход 2→3", 0.0),
    "exit-f1": ("Фото A_4129 • двери 122 и «ВЫХОД»", 0.0),
}
KEEP_SHARE = 38          # % of ceiling panels left on
DAYLIGHT = ("заполнение", "закат", "сумерк", "окон", "контрольн", "sun", "dusk")
# Lit fixture material -> the same fixture switched off.
FIXTURES = {
    "kz_led_panel_600_on": "kz_led_panel_600_off",
    "led_panel": "led_off",
    "fluor_tube": "V15 • выключенный плафон",
    "Panel diffuser": "led_off",
}
BLINDS = ("blind", "roller_blind", "stair_blind", "vertical_blind")


def kept(name):
    return zlib.crc32(name.encode("utf-8")) % 100 < KEEP_SHARE


def daylight(ob):
    text = (ob.name + " " + collection_path(ob)).lower()
    return ob.data.type == "SUN" or any(word in text for word in DAYLIGHT)


def set_emission(mat, factor):
    if not mat or not mat.node_tree:
        return
    for node in mat.node_tree.nodes:
        if node.type == "EMISSION":
            node.inputs[1].default_value *= factor
        elif node.type == "BSDF_PRINCIPLED":
            strength = node.inputs.get("Emission Strength")
            if strength:
                strength.default_value *= factor


def dark_material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs[0].default_value = (0.55, 0.55, 0.53, 1)
    return mat


def night():
    from mathutils.kdtree import KDTree

    # The master keeps a keyed sunset-to-dusk transition; keys would restore daylight values at render time.
    for block in [*bpy.data.lights, scene.world, *(m.node_tree for m in bpy.data.materials if m.node_tree)]:
        if block and block.animation_data:
            block.animation_data_clear()
    if scene.world.node_tree and scene.world.node_tree.animation_data:
        scene.world.node_tree.animation_data_clear()
    # Many lights overflow the shadow pool on a small GPU and leave a stale frame behind.
    pools = enum_items(scene.eevee, "shadow_pool_size")
    scene.eevee.shadow_pool_size = max(pools, key=int)

    world = scene.world
    tree = world.node_tree
    output = next(n for n in tree.nodes if n.type == "OUTPUT_WORLD" and n.is_active_output)
    sky = tree.nodes.new("ShaderNodeBackground")
    sky.inputs[0].default_value = (0.0035, 0.0048, 0.0085, 1)
    sky.inputs[1].default_value = 1.0
    for link in list(output.inputs[0].links):
        tree.links.remove(link)
    tree.links.new(sky.outputs[0], output.inputs[0])

    on_positions, all_positions = [], []
    counts = {"off": 0, "kept": 0, "dimmed": 0}
    for ob in scene.objects:
        if ob.type != "LIGHT" or ob.hide_render:
            continue
        light = ob.data
        if daylight(ob):
            ob.hide_render = True
            counts["off"] += 1
            continue
        if light.type == "POINT":
            light.energy *= 0.55
            light.use_shadow = light.energy > 20
            counts["dimmed"] += 1
            continue
        ceiling = light.type == "AREA" and max(light.size, getattr(light, "size_y", 0)) <= 1.3
        if ceiling:
            all_positions.append(ob.matrix_world.translation.copy())
            if kept(ob.name):
                light.energy *= 0.9
                on_positions.append(ob.matrix_world.translation.copy())
                counts["kept"] += 1
            else:
                ob.hide_render = True
                counts["off"] += 1
            continue
        text = ob.name.lower()
        light.energy *= 0.6 if ("площадк" in text or "дальнего" in text) else 0.18
        light.use_shadow = False
        counts["dimmed"] += 1
    print("lights:", counts)

    on_tree, all_tree = KDTree(max(1, len(on_positions))), KDTree(max(1, len(all_positions)))
    for i, p in enumerate(on_positions):
        on_tree.insert(p, i)
    for i, p in enumerate(all_positions):
        all_tree.insert(p, i)
    on_tree.balance()
    all_tree.balance()

    switched = 0
    for ob in scene.objects:
        if ob.type != "MESH" or ob.hide_render:
            continue
        names = [slot.material.name if slot.material else "" for slot in ob.material_slots]
        lit = {i for i, n in enumerate(names) if n in FIXTURES}
        if not lit:
            continue
        mesh = ob.data
        dark_index = {}
        for i in lit:
            dark = dark_material(FIXTURES[names[i]])
            if dark.name not in [m.name if m else "" for m in mesh.materials]:
                mesh.materials.append(dark)
            dark_index[i] = [m.name if m else "" for m in mesh.materials].index(dark.name)
        mw = ob.matrix_world
        for poly in mesh.polygons:
            if poly.material_index not in lit:
                continue
            centre = mw @ poly.center
            near_on = on_tree.find(centre)[2] if on_positions else 99.0
            near_any = all_tree.find(centre)[2] if all_positions else 99.0
            if near_on is None or near_on > 1.2 or near_on > near_any + 0.05:
                poly.material_index = dark_index[poly.material_index]
                switched += 1
        mesh.update()
    print("fixture faces switched off:", switched)

    for mat in bpy.data.materials:
        low = mat.name.lower()
        if any(b in low for b in BLINDS):
            set_emission(mat, 0.0)
        elif "grid_bronze" in low:
            set_emission(mat, 0.15)
        elif "exit" in low or "выход" in low or "красн" in low or "указател" in low:
            set_emission(mat, 1.7)
        elif "graphs" in low:
            set_emission(mat, 0.6)
        elif "тёплая нить" in low or "стекло подвесок" in low:
            set_emission(mat, 0.6)
        elif "рассеиватель" in low:
            set_emission(mat, 0.3)


def measure(path):
    import numpy as np
    img = bpy.data.images.load(str(path), check_existing=False)
    px = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(px)
    px = px.reshape(-1, 4)
    luma = (0.2126 * px[:, 0] + 0.7152 * px[:, 1] + 0.0722 * px[:, 2]).mean()
    alpha = px[:, 3].mean()
    bpy.data.images.remove(img)
    return float(luma), float(alpha)


def save_scaled(src, dst, width, fmt, quality, height=None):
    """Scale (and centre-crop to `height`) an 8-bit render without re-applying the view transform."""
    import numpy as np
    img = bpy.data.images.load(str(src), check_existing=False)
    w, h = img.size
    scaled_h = round(h * width / w)
    img.scale(width, scaled_h)
    if height and height < scaled_h:
        px = np.empty(width * scaled_h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        top = (scaled_h - height) // 2
        rows = px.reshape(scaled_h, width, 4)[scaled_h - top - height:scaled_h - top]
        crop = bpy.data.images.new("crop", width, height)
        crop.colorspace_settings.name = img.colorspace_settings.name
        crop.pixels.foreach_set(rows.ravel())
        bpy.data.images.remove(img)
        img = crop
    img.filepath_raw = str(dst)
    img.file_format = fmt
    img.save(filepath=str(dst), quality=quality)
    bpy.data.images.remove(img)


def render(final):
    night()
    r = scene.render
    r.resolution_x, r.resolution_y = (1920, 1080) if final else (640, 360)
    r.resolution_percentage = 100
    r.film_transparent = False
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "RGB"
    scene.eevee.taa_render_samples = 64 if final else 16
    base_exposure = -0.6
    for key, (camera_name, ev) in SHOTS.items():
        if only and key not in only:
            continue
        cam = bpy.data.objects.get(camera_name)
        if not cam:
            print("missing camera", camera_name)
            continue
        scene.camera = cam
        scene.view_settings.exposure = base_exposure + ev
        path = out / f"{key}{'' if final else '_preview'}.png"
        r.filepath = str(path)
        bpy.ops.render.render(write_still=True)
        luma, alpha = measure(path)
        print(f"rendered {key}: mean luma {luma:.3f} alpha {alpha:.2f}", flush=True)
        if final:
            publish(key, path)


def publish(key, path):
    """Site files: WebP 1600 and 800 px wide; the corridor also becomes the 1200x630 link preview."""
    save_scaled(path, out / f"night-{key}.webp", 1600, "WEBP", 90)
    save_scaled(path, out / f"night-{key}-800.webp", 800, "WEBP", 86)
    if key == "corridor":
        save_scaled(path, out / "og-image.jpg", 1200, "JPEG", 86, height=630)


if mode == "convert":   # re-encode finished renders without rendering again
    for key in SHOTS:
        if (out / f"{key}.png").exists() and (not only or key in only):
            publish(key, out / f"{key}.png")
            print("published", key)
else:
    render(final=(mode == "final"))
