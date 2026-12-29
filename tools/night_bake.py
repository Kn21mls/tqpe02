"""Night-only lighting for Cycles irradiance and the browser fixture atlas."""
import json


def configure_night(bpy, output):
    scene = bpy.context.scene
    scene.world = bpy.data.worlds.new("Web night")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (.17, .15, .13, 1)
    bg.inputs[1].default_value = .021
    for obj in scene.objects:
        if obj.type != "LIGHT":
            continue
        light = obj.data
        if light.animation_data:
            light.animation_data_clear()
        name = obj.name.lower()
        hides_daylight = any(word in name for word in ("sun", "dusk", "dawn", "window", "закат", "сумерк", "окон", "заполнение", "контрольн"))
        if light.type == "SUN" or hides_daylight:
            obj.hide_render = True
        elif light.type == "AREA":
            light.energy *= .72
            light.color = (1, .955, .89)
        elif light.type == "POINT":
            light.energy *= .28
    # Switch on the existing recessed hallway panels. Their faces are the emitters,
    # so the bake and the web reflections use the same visible sources.
    for name in ("led_off", "kz_led_panel_600_off"):
        corridor_panels = bpy.data.materials.get(name)
        if not corridor_panels or not corridor_panels.node_tree:
            continue
        if corridor_panels.node_tree.animation_data:
            corridor_panels.node_tree.animation_data_clear()
        for node in corridor_panels.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED":
                node.inputs["Emission Color"].default_value = (1, .97, .92, 1)
                node.inputs["Emission Strength"].default_value = 2.8
    fixture_faces = []
    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in scene.objects:
        if obj.type != "MESH" or obj.hide_render or not obj.visible_get():
            continue
        materials = [slot.material.name if slot.material else "" for slot in obj.material_slots]
        fixtures = {i for i, name in enumerate(materials)
                    if name.startswith(("led_panel", "led_off", "fluor_tube", "Panel diffuser", "kz_led_panel_600_",
                                        "NIS2  |  lampglass", "A • Линейная лампа", "V104 • Лампа холл"))}
        if not fixtures:
            continue
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        world = obj.matrix_world
        for face in mesh.polygons:
            if face.material_index in fixtures and abs((world.to_3x3() @ face.normal).normalized().z) > .7:
                fixture_faces.append([tuple(world @ mesh.vertices[i].co) for i in face.vertices])
        evaluated.to_mesh_clear()
    (output / "night-fixtures.json").write_text(json.dumps(fixture_faces), encoding="utf-8")
    for material in bpy.data.materials:
        if not material.node_tree:
            continue
        if material.node_tree.animation_data:
            material.node_tree.animation_data_clear()
        for node in material.node_tree.nodes:
            strength = node.inputs.get("Emission Strength") if node.type == "BSDF_PRINCIPLED" else node.inputs[1] if node.type == "EMISSION" else None
            if strength is None:
                continue
            name = material.name
            if "blind" in name or "screen" in name:
                strength.default_value *= .015
            elif name.startswith(("drop_", "led_rim", "values_panel")):
                strength.default_value *= .27
            elif name.startswith(("led_panel", "fluor_tube", "Panel diffuser")):
                strength.default_value *= .55
