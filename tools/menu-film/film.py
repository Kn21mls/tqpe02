"""Night fly-through of the third floor for the main menu.

blender -b -Y BLOCK.blend -P film.py -- OUT_DIR MONITOR.blend [--t 0,1.2,4.5 | --range A B | --cards] [--res 1280x720] [--samples N] [--fault] [--watch] [--resume]

BLOCK.blend comes from trim.py. Frame i shows menu second TIMES[i]: 24 a second while the camera moves, 6 while it holds.
"""
import math, os, sys, time
import bmesh, bpy
from mathutils import Euler, Vector

args = sys.argv[sys.argv.index('--') + 1:]
OUT, MONITOR = args[:2]
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from flight_times import END, film_times
opt = lambda name, fallback: args[args.index(name) + 1] if name in args else fallback
RES = [int(v) for v in opt('--res', '1280x720').split('x')]
FAULT = '--fault' in args
# The first screen while nobody touches it: lamps lost from the far end, and between two
# losses somebody nearer than before. Lamp levels (missing: 1), floor bounce, where he stands.
WATCH = {
    'watch-1': ({7: 0, 8: 0, 9: 0}, .8, None),
    'watch-2': ({2: .7, 3: 0, 4: 0, 7: 0, 8: 0, 9: 0}, .5, 38.4),
    'watch-3': ({5: 0, 6: 0, 7: 0, 8: 0, 9: 0}, .55, None),
    'watch-4': ({2: .3, 3: 0, 4: 1.7, 5: 1.5, 6: .5, 7: 0, 8: 0, 9: 0}, .4, 34.0),
    'watch-5': ({2: .75, 3: 0, 4: 0, 5: 0, 6: 0, 7: 0, 8: 0, 9: 0}, .25, None),
}
watching = None
CUT = 10.36                      # the cutaway plane, below ceilings and above doors
RISE = 7.55                      # the ceiling is lifted off once the camera has passed it

sc = bpy.context.scene
clamp = lambda v, a=0., b=1.: max(a, min(b, v))
def ramp(t, a, b):
    x = clamp((t - a) / (b - a)); return x * x * (3 - 2 * x)
mix = lambda a, b, t: a + (b - a) * t

# ---- places. The corridor runs along d; n points left of the direction of travel.
def at(d, n=0., z=9.15):
    r = math.sqrt(.5); c = -5.05 + n
    return Vector(((d + c) * r, (c - d) * r, z))

LAMPS = [at(25.0 + 3.606 * i, 0, 10.95) for i in range(10)]

# ---- camera: T, position, heading (degrees, 0 = +x), pitch, lens
KEYS = [
    (0.00, at(27.6, 0, 9.18), -45, -1.0, 19.5),
    (0.60, at(28.2, 0, 9.18), -45, -1.0, 19.5),
    (1.70, at(36.0, 0, 9.18), -45, -1.0, 19.5),
    (2.80, at(48.0, -.10, 9.18), -45, -1.0, 19.5),
    (3.30, at(53.3, -.65, 9.18), -40, -1.2, 19.5),
    (3.72, at(55.75, -1.0, 9.18), -2, -1.6, 19.5),
    (4.06, at(56.44, -.65, 9.18), 40, -2.2, 19.5),
    (4.38, at(56.50, .90, 9.19), 47, -2.6, 20),
    (4.75, at(56.22, 2.05, 9.20), 46, -3.0, 21),
    (6.00, at(55.95, 2.42, 9.24), 46, -3.0, 21),
    (7.00, at(55.95, 2.42, 9.32), 47, -5.0, 21),
    (7.60, at(55.6, 1.60, 10.6), 48, -26, 21),
    (8.15, at(50.0, -8.0, 23.0), 46, -50, 22),
    (8.75, at(41.2, -13.7, 34.4), 45, -64, 23),
    (9.80, at(41.0, -14.1, 35.4), 45, -64, 23),
]
def camera_at(t):
    rows = [(k[0], (*k[1], *k[2:])) for k in KEYS]
    i = max(0, min(len(rows) - 2, sum(t >= r[0] for r in rows) - 1))
    def slope(j, c):
        if j in (0, len(rows) - 1): return 0.
        h0, h1 = rows[j][0] - rows[j-1][0], rows[j+1][0] - rows[j][0]
        s0, s1 = (rows[j][1][c] - rows[j-1][1][c]) / h0, (rows[j+1][1][c] - rows[j][1][c]) / h1
        return 0. if s0 * s1 <= 0 else 3 * (h0 + h1) / ((2*h1 + h0) / s0 + (h1 + 2*h0) / s1)   # monotone: no overshoot into walls
    h = rows[i+1][0] - rows[i][0]; x = clamp((t - rows[i][0]) / h); out = []
    for c in range(6):
        a, b = rows[i][1][c], rows[i+1][1][c]
        out.append((2*x**3 - 3*x*x + 1)*a + (x**3 - 2*x*x + x)*h*slope(i, c) + (3*x*x - 2*x**3)*b + (x**3 - x*x)*h*slope(i+1, c))
    return Vector(out[:3]), out[3], out[4], out[5]

# ---- lamp faults, a function of T only so that scrolling back replays them
def flicker(t, a, b, seed):
    if not a < t < b: return 1.
    k = math.sin((t * 61 + seed) * 1.7) * math.sin((t * 37 + seed) * 2.3)
    return .12 if k > .05 else .85
def lamp_level(i, t):
    if watching: return watching[0].get(i, 1.)
    if FAULT: return 0. if i in (3, 4, 5, 6) else .7 if i == 2 else 1.
    if i >= 6:                                      # the far end goes dark towards you, then comes back
        off = 1.98 + (9 - i) * .085; back = 2.62 + (i - 5) * .05
        if off < t < back: return .035
        return flicker(t, off - .10, off, i) * flicker(t, back, back + .12, i + 4)
    return 1. if i != 3 else flicker(t, .95, 1.35, 3)

def principled(m):
    return next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m and m.node_tree else None
def emitter(name, colour, strength):
    m = bpy.data.materials.new(name); m.use_nodes = True; t = m.node_tree; t.nodes.clear()
    e = t.nodes.new('ShaderNodeEmission'); o = t.nodes.new('ShaderNodeOutputMaterial'); t.links.new(e.outputs[0], o.inputs[0])
    e.inputs[0].default_value = (*colour, 1); e.inputs[1].default_value = strength
    return m, e
def link(name, data):
    o = bpy.data.objects.new(name, data); sc.collection.objects.link(o); return o
def plane(name, w, h, m):
    me = bpy.data.meshes.new(name); me.from_pydata([(-w/2,-h/2,0),(w/2,-h/2,0),(w/2,h/2,0),(-w/2,h/2,0)], [], [(0,1,2,3)])
    me.uv_layers.new(); me.materials.append(m); return link(name, me)

# ---- night: switch every practical and lit diffuser off, then light the few that matter
TUBE, COLD = (1., .925, .70), (.70, .86, .90)
for o in list(sc.objects):
    if o.type == 'LIGHT': bpy.data.objects.remove(o)
for m in bpy.data.materials:
    p = principled(m)
    if not p: continue
    key = m.name.lower()
    if p.inputs['Emission Strength'].default_value > 0 and not any(k in key for k in ('exit', 'plate')):
        p.inputs['Emission Strength'].default_value *= .01
    if 'lino' in key or 'floor' in key:
        p.inputs['Coat Weight'].default_value = .75; p.inputs['Coat Roughness'].default_value = .16
    if 'locker' in key or key.startswith('f3_whiteboard'):
        r = p.inputs['Roughness']
        if not r.is_linked: r.default_value = min(r.default_value, .34)
for m in bpy.data.materials:
    if m.node_tree:
        for n in m.node_tree.nodes:
            if n.type == 'EMISSION' and not n.inputs[1].is_linked: n.inputs[1].default_value *= .01

# the grade: olive lockers and a suspended ceiling
def repaint(m, colour, rough=None):
    q = principled(m)
    for link_ in list(q.inputs['Base Color'].links): m.node_tree.links.remove(link_)
    q.inputs['Base Color'].default_value = (*colour, 1)
    if rough is not None and not q.inputs['Roughness'].is_linked: q.inputs['Roughness'].default_value = rough
deps0 = bpy.context.evaluated_depsgraph_get()
for d in (30, 32, 34, 40, 46, 51.5):                # whatever the lockers are called in this map version
    for side in (1, -1):
        hit, _, _, index, o, _ = sc.ray_cast(deps0, at(d, 0, 8.5), at(0, side, 0) - at(0, 0, 0))
        m = o.data.materials[o.data.polygons[index].material_index] if hit and o.type == 'MESH' and o.data.materials else None
        if m and principled(m) and not any(k in m.name.lower() for k in ('wall', 'door', 'oak', 'wood', 'beech', 'leather', 'glass', 'тка', 'plaster', 'menu')):
            print('LOCKER', d, side, m.name); repaint(m, (.150, .158, .082), .42)
grid = bpy.data.materials.new('menu ceiling'); grid.use_nodes = True; nt = grid.node_tree; q = principled(grid)
q.inputs['Roughness'].default_value = .9
xyz = nt.nodes.new('ShaderNodeNewGeometry'); turn = nt.nodes.new('ShaderNodeVectorRotate'); turn.rotation_type = 'Z_AXIS'; turn.inputs['Angle'].default_value = math.radians(45)
brick = nt.nodes.new('ShaderNodeTexBrick'); brick.offset = 0; brick.squash = 1
for key, value in (('Scale', 1), ('Mortar Size', .010), ('Mortar Smooth', .2), ('Brick Width', .6), ('Row Height', .6), ('Bias', 0)): brick.inputs[key].default_value = value
brick.inputs['Color1'].default_value = (.36, .34, .28, 1); brick.inputs['Color2'].default_value = (.31, .29, .24, 1); brick.inputs['Mortar'].default_value = (.06, .055, .045, 1)
shift = nt.nodes.new('ShaderNodeVectorMath'); shift.inputs[1].default_value = (-(LAMPS[0].x - LAMPS[0].y) * math.sqrt(.5) + .3, 5.05 + .3, 0)
nt.links.new(xyz.outputs['Position'], turn.inputs['Vector']); nt.links.new(turn.outputs[0], shift.inputs[0]); nt.links.new(shift.outputs[0], brick.inputs['Vector']); nt.links.new(brick.outputs['Color'], q.inputs['Base Color'])
for d in (27.2, 33, 41, 47.5, 52, 55.3):
    hit, _, _, index, o, _ = sc.ray_cast(deps0, at(d, .9, 9.6), Vector((0, 0, 1)))
    if hit and o.type == 'MESH' and o.data.materials:
        slot = o.data.polygons[index].material_index
        print('CEILING', o.name, o.data.materials[slot] and o.data.materials[slot].name)
        o.data.materials[slot] = grid

lamps, faces = [], []
for i, p in enumerate(LAMPS):
    m, e = emitter(f'menu lamp {i}', (1., .97, .86), 9)
    face = plane(f'menu lamp face {i}', .60, .60, m); face.location = p - Vector((0, 0, .035)); face.rotation_euler = (math.pi, 0, math.radians(45)); faces.append(face)
    L = bpy.data.lights.new(f'menu light {i}', 'AREA'); L.shape = 'SQUARE'; L.size = .6; L.color = TUBE
    lo = link(L.name, L); lo.location = p - Vector((0, 0, .07)); lo.rotation_euler = (0, 0, math.radians(45))
    lamps.append((i, L, e))

# light returned by the polished floor: keeps the ceiling grid and the lower lockers just above black
fill = bpy.data.lights.new('menu floor bounce', 'AREA'); fill.shape = 'RECTANGLE'; fill.size = 32; fill.size_y = 2.2; fill.color = (1., .88, .64); fill.energy = 26; fill.use_shadow = False
fl = link(fill.name, fill); fl.location = at(42, -.2, 7.72); fl.rotation_euler = (math.pi, 0, math.radians(45)); fl.visible_camera = False

# ---- 305: a television nobody switched on, and the moon through its windows
screen_at = Vector((41.442, -41.035, 9.185)); facing = Vector((-1, 1, 0)).normalized()
m, tv = emitter('menu tv', (.62, .84, .82), 2.6)
t = m.node_tree; noise = t.nodes.new('ShaderNodeTexWhiteNoise'); noise.noise_dimensions = '4D'
snap = t.nodes.new('ShaderNodeVectorMath'); snap.operation = 'SNAP'; snap.inputs[1].default_value = (.012, .012, .012)
geo = t.nodes.new('ShaderNodeTexCoord'); rampn = t.nodes.new('ShaderNodeMapRange'); rampn.inputs[3].default_value = .10; rampn.inputs[4].default_value = 1.15
t.links.new(geo.outputs['Object'], snap.inputs[0]); t.links.new(snap.outputs[0], noise.inputs['Vector']); t.links.new(noise.outputs['Value'], rampn.inputs[0]); t.links.new(rampn.outputs[0], tv.inputs[1])
face = plane('menu tv face', 1.60, .90, m); face.location = screen_at + facing * .035; face.rotation_euler = facing.to_track_quat('Z', 'Y').to_euler()
L = bpy.data.lights.new('menu tv light', 'AREA'); L.shape = 'RECTANGLE'; L.size = 1.6; L.size_y = .9; L.color = COLD; L.energy = 24
tvl = link(L.name, L); tvl.location = screen_at + facing * .09; tvl.rotation_euler = (-facing).to_track_quat('Z', 'Y').to_euler()

moon = bpy.data.lights.new('menu moon', 'SUN'); moon.color = (.62, .74, .86); moon.angle = .02; moon.energy = .55
mo = link(moon.name, moon); mo.rotation_euler = Vector((.62, .50, .52)).to_track_quat('Z', 'Y').to_euler()
sky = bpy.data.lights.new('menu overhead', 'SUN'); sky.color = (.70, .78, .80); sky.angle = .5; sky.energy = 0
so = link(sky.name, sky); so.rotation_euler = Vector((-.25, .35, 1.)).to_track_quat('Z', 'Y').to_euler()
# corridor light thrown through the doorway. It only sees its own mask and the figure, so the shadow keeps a human scale.
spill = bpy.data.lights.new('menu spill', 'SPOT'); spill.color = (1., .86, .56); spill.spot_size = math.radians(40); spill.spot_blend = .3; spill.shadow_soft_size = .10; spill.energy = 0
sp = link(spill.name, spill); sp.location = at(57.1, -13.0, 8.35); sp.rotation_euler = (-(at(55.8, 8.0, 9.05) - sp.location)).to_track_quat('Z', 'Y').to_euler()
blockers = bpy.data.collections.new('menu spill blockers')
def slab(name, d0, d1, z0, z1, n):
    me = bpy.data.meshes.new(name); me.from_pydata([at(d0, n, z0), at(d1, n, z0), at(d1, n, z1), at(d0, n, z1)], [], [(0, 1, 2, 3)])
    o = bpy.data.objects.new(name, me); sc.collection.objects.link(o); blockers.objects.link(o); o.visible_camera = False
    o.visible_diffuse = o.visible_glossy = o.visible_transmission = False
    return o
masks = [slab('menu mask l', 40, 55.27, 5, 14, 1.0), slab('menu mask r', 56.87, 70, 5, 14, 1.0), slab('menu mask t', 40, 70, 9.72, 14, 1.0)]
sp.light_linking.blocker_collection = blockers; spill.specular_factor = 0
others = bpy.data.collections.new('menu everything but the masks')
for o in masks: others.objects.link(o)
for c in others.collection_objects: c.light_linking.link_state = 'EXCLUDE'
for o in sc.objects:
    if o.type == 'LIGHT' and o != sp: o.light_linking.blocker_collection = others

# ---- the hall monitor: far away under a lamp, later only a shadow in a doorway
before = set(sc.objects)
if MONITOR.endswith('.blend'):
    with bpy.data.libraries.load(MONITOR, link=False) as (src, dst): dst.objects = src.objects
    for o in dst.objects: sc.collection.objects.link(o)
else: bpy.ops.import_scene.gltf(filepath=MONITOR)
new = [o for o in sc.objects if o not in before]
for o in new:
    if o.name.startswith('Icosphere'): bpy.data.objects.remove(o)
new = [o for o in sc.objects if o not in before]
root = bpy.data.objects.new('menu monitor', None); sc.collection.objects.link(root)
for o in new:
    if o.parent is None: o.parent = root
coat = bpy.data.materials.new('menu silhouette'); coat.use_nodes = True
principled(coat).inputs['Base Color'].default_value = (.012, .011, .011, 1); principled(coat).inputs['Roughness'].default_value = .62
for o in new:
    if o.type == 'MESH':
        for s in o.material_slots: s.material = coat
        blockers.objects.link(o)

# ---- haze
v = bpy.data.materials.new('menu haze'); v.use_nodes = True; v.node_tree.nodes.clear()
vol = v.node_tree.nodes.new('ShaderNodeVolumePrincipled'); vo = v.node_tree.nodes.new('ShaderNodeOutputMaterial'); v.node_tree.links.new(vol.outputs[0], vo.inputs['Volume'])
vol.inputs['Anisotropy'].default_value = .35; vol.inputs['Color'].default_value = (.92, .95, 1, 1)
box = bpy.data.meshes.new('menu haze'); bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.to_mesh(box); bm.free(); box.materials.append(v)
haze = link('menu haze', box); haze.location = (25, -33, 9.3); haze.scale = (62, 30, 3.3); haze.rotation_euler = (0, 0, math.radians(-45))
w = bpy.data.worlds.new('menu'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs[0].default_value = (.50, .62, .70, 1); bg.inputs[1].default_value = .012

# ---- the door of 305 opens on its own as the camera turns towards it
DOOR_D, DOOR_N, HALF = 56.07, 1.09, .90
leaves = {-1: [], 1: []}
for o in [o for o in sc.objects if o.type == 'MESH' and not o.name.startswith('menu')]:
    if o.name.startswith(('mesh_218_4', 'mesh_218_5', 'mesh_218_6', 'mesh_218_7', 'Lever spindle')) or any(m and m.name.startswith(('door_oak', 'door_glass', 'brass')) for m in o.data.materials):
        c = sum((o.matrix_world @ Vector(b) for b in o.bound_box), Vector()) / 8
        n = (c.x + c.y) * math.sqrt(.5) + 5.05; d = (c.x - c.y) * math.sqrt(.5)
        if abs(d - DOOR_D) < 1. and abs(n - DOOR_N) < .35 and max(o.dimensions) < 2.6: leaves[-1 if d < DOOR_D else 1].append(o)
hinges = {}
for side, parts in leaves.items():
    h = bpy.data.objects.new(f'menu hinge {side}', None); sc.collection.objects.link(h); h.location = at(DOOR_D + side * HALF, DOOR_N, 7.66); hinges[side] = h
    bpy.context.view_layer.update()
    for o in parts: m = o.matrix_world.copy(); o.parent = h; o.matrix_parent_inverse = h.matrix_world.inverted(); o.matrix_world = m
print('DOOR leaves', {k: len(v) for k, v in leaves.items()})

# ---- the cutaway: a second set of meshes with everything above CUT removed
whole, cut = [], []
def lift_ceiling():
    if cut: return
    deps = bpy.context.evaluated_depsgraph_get()
    for o in [o for o in sc.objects if o.type == 'MESH' and not o.name.startswith('menu') and o not in new]:
        top = max((o.matrix_world @ Vector(b)).z for b in o.bound_box); low = min((o.matrix_world @ Vector(b)).z for b in o.bound_box)
        if top <= CUT: continue
        whole.append(o)
        if low >= CUT: continue
        me = bpy.data.meshes.new_from_object(o.evaluated_get(deps)); bm = bmesh.new(); bm.from_mesh(me); bm.transform(o.matrix_world)
        r = bmesh.ops.bisect_plane(bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, CUT), plane_no=(0, 0, 1), clear_outer=True)
        rim = [g for g in r['geom_cut'] if isinstance(g, bmesh.types.BMEdge)]
        if len(rim) < 4000: bmesh.ops.holes_fill(bm, edges=rim, sides=0)
        bm.to_mesh(me); bm.free(); c = link('cut ' + o.name, me); cut.append(c)

# Glass that casts shadows makes EEVEE redraw every shadow map for every sample: five times the frame time for nothing.
for o in sc.objects:
    if o.type == 'MESH' and any(m and 'glass' in m.name.lower() for m in o.data.materials): o.visible_shadow = False

# ---- renderer
sc.render.engine = 'BLENDER_EEVEE'; e = sc.eevee
e.taa_render_samples = int(opt('--samples', 48)); e.use_raytracing = True; e.ray_tracing_options.resolution_scale = '2'
e.use_fast_gi = True; e.fast_gi_method = 'GLOBAL_ILLUMINATION'; e.fast_gi_resolution = '4'
e.shadow_pool_size = '1024'
e.volumetric_tile_size = '4'; e.volumetric_samples = 64; e.use_volumetric_shadows = True; e.volumetric_end = 90; e.volumetric_start = .1
if hasattr(sc, 'compositing_node_group'): sc.compositing_node_group = None
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.view_settings.exposure = .42
sc.render.resolution_x, sc.render.resolution_y = RES; sc.render.resolution_percentage = 100
sc.render.image_settings.file_format = 'PNG'; sc.render.image_settings.compression = 15; sc.render.use_persistent_data = True
cam = bpy.data.cameras.new('menu'); co = link('menu camera', cam); sc.camera = co; cam.clip_start = .04; cam.clip_end = 400

def pose(t):
    pos, heading, pitch, lens = camera_at(t)
    co.location = pos; cam.lens = lens
    co.rotation_euler = Euler((math.radians(90 + pitch), 0, math.radians(heading - 90)))
    for i, L, em in lamps:
        k = lamp_level(i, t); L.energy = 24 * k; em.inputs[1].default_value = .004 + 10 * k
    up = t >= RISE
    if up: lift_ceiling()
    e.shadow_resolution_scale = .4 if up else 1
    for o in whole + faces: o.hide_render = up
    for o in cut: o.hide_render = not up
    noise.inputs['W'].default_value = round(t * 12) * 3.7
    sky.energy = .22 * ramp(t, RISE, 8.4)
    vol.inputs['Density'].default_value = mix(.0075, .001, ramp(t, 7.2, 8.0))
    for side, h in hinges.items(): h.rotation_euler.z = -side * math.radians(mix(7 if side < 0 else 0, 100, ramp(t, 3.15, 4.0)))
    fill.energy = 26 * (.35 if 1.98 < t < 2.7 else 1) * (1 - ramp(t, 7.2, 7.8))
    spill.energy = 1700 * ramp(t, 4.74, 5.15) * (1 - ramp(t, 6.9, 7.35))
    far = FAULT                                    # the corridor stays empty, except for the length of one lamp fault
    root.location = at(45.2, -.15, 7.66) if far else at(56.08, 1.35, 7.66) if t < 7.4 else at(41.6, .1, 7.66)
    root.rotation_euler = (0, 0, math.radians(135 + 90 - 0)) if far else (0, 0, math.radians(135)) if t < 7.4 else (0, 0, math.radians(45))
    root.scale = (1.32,) * 3 if not far and t < 7.4 else (1,) * 3
    shown = far or 4.74 < t < 7.3 or t > 8.1
    for o in new: o.hide_render = not shown

os.makedirs(OUT, exist_ok=True)
TIMES = film_times()
if '--tv' in args:               # corners of the TV in the 1600 x 900 picture, for landing-flight.js
    from bpy_extras.object_utils import world_to_camera_view
    sc.render.resolution_x, sc.render.resolution_y = 1600, 900
    for k in range(9):
        t = 5 + k * .28; pose(t); bpy.context.view_layer.update()
        seen = sorted((world_to_camera_view(sc, co, face.matrix_world @ v.co) for v in face.data.vertices), key=lambda p: (-round(p.y > .5), p.x))
        row = [(round(p.x * 1600, 1), round((1 - p.y) * 900, 1)) for p in (seen[0], seen[1], seen[3], seen[2])]
        print('TV', [round(t, 2), *(c for p in row for c in p)], ',', sep='')
    sys.exit()

# Pictures for the five mode cards: the same night from other corners.
# Menu second to borrow the light from, camera, where the figure stands, how much brighter the sky.
CARDS = {
    'mode-free': (.5, (at(37.4, .45, 9.12), 135, -3, 20), None, 1),
    'mode-hunt': (.5, (at(33.6, -.25, 8.75), -45, -1.5, 27), at(41.2, -.2, 7.66), 1),
    'mode-chaos': (9., (at(46.2, -11.6, 21.5), 45, -64, 23), None, 5),
    'mode-seek': (5.4, (at(55.6, 3.1, 8.16), 47, 7, 19), at(56.08, 1.35, 7.66), 1),
    'mode-operators': (4.6, (at(55.4, 4.3, 8.95), 4, -4, 23), None, 1),
}
def card(name):
    global FAULT
    t, (pos, heading, pitch, lens), figure, bright = CARDS[name]
    FAULT = name == 'mode-hunt'
    pose(t)
    co.location = pos; cam.lens = lens
    co.rotation_euler = Euler((math.radians(90 + pitch), 0, math.radians(heading - 90)))
    sky.energy *= bright
    if FAULT: root.location = figure
    for o in new: o.hide_render = figure is None
def watch(name):
    global watching
    watching = WATCH[name]; pose(0); fill.energy *= watching[1]
    if watching[2]:
        root.location = at(watching[2], -.12, 7.66); root.rotation_euler = (0, 0, math.radians(225)); root.scale = (1,) * 3
    for o in new: o.hide_render = not watching[2]
if '--times' in args: print('TIMES', TIMES)
if '--cards' in args:
    jobs = [(name, name + '.png') for name in CARDS]
elif '--watch' in args:
    jobs = [(name, name + '.png') for name in WATCH]
elif '--range' in args:
    a, b = int(args[args.index('--range') + 1]), int(args[args.index('--range') + 2]); jobs = [(TIMES[i], f'{i:04d}.png') for i in range(a, min(b, len(TIMES)))]
else:
    jobs = [(float(t), f"{'fault' if FAULT else 't'}{float(t):.2f}.png") for t in opt('--t', '0').split(',')]
for t, name in jobs:
    path = os.path.join(OUT, name)
    if '--resume' in args and os.path.exists(path): continue
    started = time.time(); (card if t in CARDS else watch if t in WATCH else pose)(t); sc.render.filepath = path; bpy.ops.render.render(write_still=True)
    print('FRAME', name, round(time.time() - started, 2), flush=True)
