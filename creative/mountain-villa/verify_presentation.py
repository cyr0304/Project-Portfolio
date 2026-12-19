import hashlib
from pathlib import Path

import bpy

project = Path(bpy.data.filepath)
window = bpy.context.window
scene = window.scene
assert window.workspace.name == "主视角"
assert scene.name == "QILAN | Ridge House"
assert scene.render.engine == "CYCLES"
assert len(scene.objects) == 990
assert sorted(obj.name[:2] for obj in scene.objects if obj.type == "CAMERA") == ["01", "02"]

for title, filename, size in (
    ("主视角", "栖岚_主视角.png", (2160, 1440)),
    ("池畔视角", "栖岚_池畔视角.png", (1920, 1280)),
):
    screen = bpy.data.workspaces[title].screens[0]
    assert len(screen.areas) == 1
    area = screen.areas[0]
    assert area.type == "IMAGE_EDITOR"
    image = area.spaces.active.image
    assert image is not None and tuple(image.size) == size and image.packed_file
    assert hashlib.sha256(image.packed_file.data).digest() == hashlib.sha256(
        project.with_name(filename).read_bytes()
    ).digest()
    print(title, size, "embedded image matches the original PNG")

for title, mode in (("三维预览", "MATERIAL"), ("建模", "SOLID")):
    screen = bpy.data.workspaces[title].screens[0]
    area = next(area for area in screen.areas if area.type == "VIEW_3D")
    shading = area.spaces.active.shading
    assert shading.type == mode, (title, shading.type)
    if mode == "MATERIAL":
        assert shading.use_scene_lights and shading.use_scene_world and scene.eevee.use_raytracing
    print(title, shading.type, "saved")

print("Verified the opening workspace and all four project tabs")
