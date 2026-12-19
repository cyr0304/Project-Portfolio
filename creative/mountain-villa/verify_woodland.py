import hashlib
from pathlib import Path

import bpy

scene = bpy.context.scene
window = bpy.context.window
assert scene.name == "QILAN | Forest Retreat"
assert window.workspace.name == "林冠俯瞰"
assert scene.camera.name == "03 · 林冠俯瞰"
assert len([obj for obj in scene.objects if obj.type=="CAMERA"]) == 3
assert scene.render.engine == "CYCLES"
assert not any(o.name.startswith("Cliff podium") for o in scene.objects)
trees = [o for o in scene.objects if o.name.startswith(("Old-growth pine","Pine stand","Upper ridge fir"))]
assert len(trees)>1100
assert bpy.data.objects.get("Forest entry · contour treads") is not None

for title,width,height in (
    ("林冠俯瞰",2160,1440),("穿林远望",1920,1280),("林下池畔",1920,1280)
):
    ws = bpy.data.workspaces[title]
    assert len(ws.screens[0].areas)==1
    area = ws.screens[0].areas[0]
    assert area.type=="IMAGE_EDITOR"
    img = area.spaces.active.image
    assert img is not None and img.packed_file and tuple(img.size)==(width,height)
    path = Path(bpy.data.filepath).with_name("栖岚_林隐_"+title+".png")
    assert hashlib.sha256(path.read_bytes()).digest()==hashlib.sha256(img.packed_file.data).digest()
    print("Packed",title,width,height)

preview = next(a.spaces.active for a in bpy.data.workspaces["三维预览"].screens[0].areas if a.type=="VIEW_3D")
assert preview.shading.type=="MATERIAL" and preview.use_local_camera and preview.camera.name.startswith("02")
print(scene.name,len(scene.objects),"editable objects;",len(trees),"tree instances")
