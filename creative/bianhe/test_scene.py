"""Read-only .blend checks: camera cuts, geometry, movement, no external dependencies."""
import bpy,math,os,sys,json,hashlib
from pathlib import Path
from collections import Counter
from mathutils import Vector
base=Path(__file__).resolve().parent
sys.path.insert(0,str(base/'src'))
import cameras
s=bpy.context.scene
sha=lambda q:hashlib.sha256(Path(q).read_bytes()).hexdigest()
assert (s.render.resolution_x,s.render.resolution_y,s.render.resolution_percentage,s.render.fps,s.render.fps_base,s.frame_start,s.frame_end)==(3840,2160,100,24,1.,1,1440)
assert not [p for p in bpy.utils.blend_paths(absolute=True) if p],list(bpy.utils.blend_paths(absolute=True))
cams=sorted(m.frame for m in s.timeline_markers if m.camera)
assert cams==[1,217,433,697,913,1177]
meshes=[o for o in s.objects if o.type=='MESH']
counts=Counter(o.get('motion','volume') for o in meshes)
assert counts['boat']==14 and counts['volume']==2
assert all(o.animation_data for o in meshes if o.get('motion') in ('flag','boat','branch'))
assert all(o.data.shape_keys and len(o.data.shape_keys.key_blocks)==3 for o in meshes if o.get('motion')=='flag')
frames=[]
for k,a,b,*_ in cameras.SHOTS:
    for f in (a,(a+b)//2,b):
        s.frame_set(f)
        o=s.camera
        assert o.name==k,(f,k,o.name)
        eye,aim,lens=cameras.camera(f)
        assert (o.location-Vector(eye)).length<.01
        assert o.data.lens==lens
        assert (o.rotation_quaternion@Vector((0,0,-1))).dot((Vector(aim)-Vector(eye)).normalized())>.9999
        frames.append([f,k,lens])
t=sum(len(p.vertices)-2 for o in meshes for p in o.data.polygons)
assert t>1_650_000
data=dict(model=Path(bpy.data.filepath).name,sha256=sha(bpy.data.filepath),blender=bpy.app.version_string,render_engine=s.render.engine,
  mesh_objects=len(meshes),triangles=t,vertices=sum(len(o.data.vertices) for o in meshes),motion=counts,camera_keys=frames,external_linked_files=list(bpy.utils.blend_paths(absolute=True)),
  native_size=[s.render.resolution_x,s.render.resolution_y],frames=s.frame_end-s.frame_start+1,fps=s.render.fps)
print('MODEL_QC',json.dumps(data,ensure_ascii=False))
