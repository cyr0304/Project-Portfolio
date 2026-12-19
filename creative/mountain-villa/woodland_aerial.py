import bpy
from mathutils import Vector

scene = bpy.context.scene
source = next(obj for obj in scene.objects if obj.type=="CAMERA" and obj.name.startswith("01"))
cam = source.copy()
cam.data = source.data.copy()
cam.name = "03 · 林冠俯瞰"
source.users_collection[0].objects.link(cam)
cam.location = (36.5,-43.0,51.9)
cam.rotation_euler = (Vector((-1.2,.3,2.3))-cam.location).to_track_quat("-Z","Y").to_euler()
cam.data.lens = 45
cam.data.shift_y = .014
scene.camera = cam
