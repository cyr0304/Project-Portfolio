import bpy
from mathutils import Vector

scene = bpy.context.scene
cam = scene.camera
origin = cam.matrix_world.translation
q = cam.matrix_world.to_quaternion()
g = bpy.context.evaluated_depsgraph_get()
print("Camera:",tuple(origin),cam.name)
frame = cam.data.view_frame(scene=scene)
x0,x1 = min(p.x for p in frame),max(p.x for p in frame)
y0,y1 = min(p.y for p in frame),max(p.y for p in frame)
for j in range(12,-1,-1):
    row = []
    for i in range(21):
        u,v = (i+.5)/21,(j+.5)/13
        d = q @ Vector((x0+(x1-x0)*u,y0+(y1-y0)*v,frame[0].z))
        hit,loc,n,index,obj,matrix = scene.ray_cast(g,origin,d.normalized(),distance=140)
        if not hit:
            row.append(".")
            continue
        name = obj.name
        if name.startswith("Old-growth pine"):
            row.append(name.split()[-1])
        elif name.startswith(("Pine stand","Upper ridge")):
            row.append("T")
        elif name.startswith(("Half-slope","Upper woodland","Wet granite")):
            row.append("_")
        elif name.startswith(("Fern","Bracken","Hazel","Moss")):
            row.append("g")
        else:
            row.append("H")
    print(" ".join(f"{cell:>2}" for cell in row))

for name, point in [
    ("Upper roof",(-6.9,.3,6.63)),("Upper bedroom",(-4,.46,4.94)),
    ("Living room",(-6.0,.415,1.95)),("Dining pavilion",(3.7,.415,1.80)),
    ("Pool",(3.7,-6.15,-.12)),("Sun deck",(-7.8,-6.32,.40))
]:
    d=Vector(point)-origin
    hit,loc,n,index,obj,matrix=scene.ray_cast(g,origin,d.normalized(),distance=d.length+.05)
    print(name,"=>",obj.name if hit else "-",round((loc-origin).length,2) if hit else None,
          tuple(round(v,2) for v in loc) if hit else None)
