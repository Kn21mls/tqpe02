# blender -b -Y Object02_Dezhurny.blend -P monitor.py -- OUT.blend : the figure alone, light enough for an 8 GB machine
import bpy, sys
out = sys.argv[sys.argv.index('--') + 1]
def owner(o):
    while o.parent: o = o.parent
    return o.name
kill = [o for o in bpy.data.objects if owner(o) != 'CTRL_Dezhurny' or o.type in ('LIGHT', 'CAMERA')]
bpy.data.batch_remove(kill)
deps = bpy.context.evaluated_depsgraph_get()
for o in [o for o in bpy.data.objects if o.type == 'MESH' and len(o.data.polygons) > 6000]:
    m = o.modifiers.new('menu', 'DECIMATE'); m.ratio = max(.06, 5000 / len(o.data.polygons))
print('FIGURE', len(bpy.data.objects), [o.name for o in bpy.data.objects])
bpy.ops.outliner.orphans_purge(do_recursive=True)
deps = bpy.context.evaluated_depsgraph_get()
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(deps)); o.modifiers.clear(); o.data = me
bpy.ops.outliner.orphans_purge(do_recursive=True)
print('POLYS', sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'))
bpy.ops.wm.save_as_mainfile(filepath=out, compress=True)
