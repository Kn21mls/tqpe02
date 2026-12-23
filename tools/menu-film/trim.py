# blender -b -Y SOURCE.blend -P trim.py -- OUT.blend : keeps the third-floor block (corridor, 305) plus the dark roofs around it
import bpy,sys,bmesh
from mathutils import Vector
out=sys.argv[sys.argv.index('--')+1]
sc=max(bpy.data.scenes,key=lambda s:len(s.objects))
for s in list(bpy.data.scenes):
    if s!=sc: bpy.data.scenes.remove(s)
LO=Vector((3,-55,7.15));HI=Vector((46,-11,14))
def in_block(p):
    r=.5**.5; d=(p[0]-p[1])*r; n=(p[0]+p[1])*r+5.05
    return 22.6<d<59.6 and -10.3<n<9.3
def inside(l,h): return all(h[i]>LO[i] and l[i]<HI[i] for i in range(3))
def bounds(o):
    c=[o.matrix_world@Vector(b) for b in o.bound_box]
    return [min(v[i] for v in c) for i in range(3)],[max(v[i] for v in c) for i in range(3)]
keep=[];roof=[];crop=[];kill=[]
for o in sc.objects:
    if o.type=='LIGHT':
        p=o.matrix_world.translation
        (keep if inside(p,p) and not o.hide_render else kill).append(o);continue
    if o.type=='CAMERA': (keep if 'A03' in o.name else kill).append(o);continue
    if o.type not in('MESH','FONT','CURVE') or o.hide_render: kill.append(o);continue
    l,h=bounds(o)
    if inside(l,h):
        keep.append(o)
        if any(l[i]<LO[i]-1.5 or h[i]>HI[i]+1.5 for i in range(3)) or not all(in_block((x,y)) for x in(l[0],h[0]) for y in(l[1],h[1])): crop.append(o)
    else: kill.append(o)
print('KEEP',len(keep),'CROP',len(crop),'KILL',len(kill))
for o in keep:
    if o.parent:
        m=o.matrix_world.copy();o.parent=None;o.matrix_world=m
bpy.data.batch_remove(kill)
bpy.ops.outliner.orphans_purge(do_recursive=True)
for o in crop:
    if o.type!='MESH':continue
    if o.data.users>1:o.data=o.data.copy()
    n0=len(o.data.polygons)
    bm=bmesh.new();bm.from_mesh(o.data);mw=o.matrix_world
    dead=[f for f in bm.faces if not in_block(mw@f.calc_center_median()) or not inside([min((mw@v.co)[i] for v in f.verts) for i in range(3)],[max((mw@v.co)[i] for v in f.verts) for i in range(3)])]
    bmesh.ops.delete(bm,geom=dead,context='FACES')
    bm.to_mesh(o.data);bm.free()
    if n0>3000 or len(o.data.polygons)<20: print('  crop',o.name,n0,'->',len(o.data.polygons),[m.name for m in o.data.materials if m][:4])
bpy.ops.outliner.orphans_purge(do_recursive=True)
for i in bpy.data.images:
    if i.size[0]>1024: i.scale(1024,max(1,int(1024*i.size[1]/i.size[0])));i.pack()
for o in sc.objects:
    if o.type=='LIGHT':print('L',o.name,o.data.type,round(o.data.energy,1),[round(v,2) for v in o.data.color],[round(v,2) for v in o.matrix_world.translation],round(getattr(o.data,'size',0),2))
print('LEFT',len(sc.objects),sum(len(o.data.polygons) for o in sc.objects if o.type=='MESH'),len(bpy.data.materials),len(bpy.data.images),'world',sc.world and sc.world.name,sc.view_settings.view_transform,sc.view_settings.look,sc.view_settings.exposure)
bpy.ops.wm.save_as_mainfile(filepath=out,compress=False)
