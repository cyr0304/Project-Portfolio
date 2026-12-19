import sys
from pathlib import Path

import bpy

out = Path(sys.argv[sys.argv.index("--")+1]).resolve()
scene = bpy.context.scene
window = bpy.context.window
main = bpy.data.workspaces["主视角"]
pool = bpy.data.workspaces["池畔视角"]
assert window.workspace == main
existing = {ws.name for ws in bpy.data.workspaces}
bpy.ops.workspace.duplicate()
glimpse = next(ws for ws in bpy.data.workspaces if ws.name not in existing)


def gallery(workspace,title,filename,expected_size):
    path = out.with_name(filename)
    img = bpy.data.images.load(str(path),check_existing=True)
    assert tuple(img.size) == expected_size
    img.name = "栖岚 · 林隐 · "+title
    img.pack()
    img.filepath = "//"+path.name
    img.use_fake_user = True
    workspace.name = title
    area = next(a for a in workspace.screens[0].areas if a.type=="IMAGE_EDITOR")
    v = area.spaces.active
    v.image = img
    v.use_image_pin = True
    v.show_region_toolbar = False
    v.show_region_ui = False


gallery(main,"林冠俯瞰","栖岚_林隐_林冠俯瞰.png",(2160,1440))
gallery(glimpse,"穿林远望","栖岚_林隐_穿林远望.png",(1920,1280))
gallery(pool,"林下池畔","栖岚_林隐_林下池畔.png",(1920,1280))
main_area = next(a for a in window.screen.areas if a.type=="IMAGE_EDITOR")
with bpy.context.temp_override(window=window,area=main_area,
                               region=next(r for r in main_area.regions if r.type=="WINDOW")):
    if bpy.ops.image.view_all.poll():
        bpy.ops.image.view_all(fit_view=True)
canopy = next(o for o in scene.objects if o.type=="CAMERA" and o.name.startswith("03"))
pool_cam = next(o for o in scene.objects if o.type=="CAMERA" and o.name.startswith("02"))
scene.camera = canopy
scene.render.filepath = "//栖岚_林隐_林冠俯瞰.png"
for name in ("三维预览","建模"):
    ws = bpy.data.workspaces[name]
    v = next(a.spaces.active for a in ws.screens[0].areas if a.type=="VIEW_3D")
    v.use_local_camera = name == "三维预览"
    if v.use_local_camera:
        v.camera = pool_cam
        v.region_3d.view_rotation = pool_cam.rotation_euler.to_quaternion()
        v.region_3d.view_distance = 22
    else:
        v.region_3d.view_rotation = canopy.rotation_euler.to_quaternion()
        v.region_3d.view_distance = 44
    v.region_3d.view_perspective = "CAMERA"
    v.region_3d.view_location = (-.6,-.8,2.05)

bpy.context.view_layer.update()
bpy.context.preferences.filepaths.save_version = 0
assert window.workspace == main
bpy.ops.wm.save_as_mainfile(filepath=str(out),compress=True)
print("Saved three packed cameras and the editable woodland scene:",out)
