import sys
from pathlib import Path

import bpy

output, width, samples, shot = sys.argv[sys.argv.index("--") + 1:]
scene = bpy.context.scene
if not scene.name.startswith("QILAN"):
    raise RuntimeError("The active scene is not the ridge house.")
scene.camera = next(obj for obj in scene.objects if obj.type == "CAMERA" and obj.name.startswith(shot))
scene.render.engine = "CYCLES"
scene.render.resolution_x = int(width)
scene.render.resolution_y = round(int(width) * 2 / 3)
scene.render.resolution_percentage = 100
scene.cycles.samples = int(samples)
scene.cycles.use_denoising = True
scene.cycles.adaptive_threshold = .047 if int(samples) < 40 else .018
scene.render.filepath = str(Path(output).resolve())
settings = bpy.context.preferences.addons["cycles"].preferences
try:
    settings.compute_device_type = "CUDA"
    settings.refresh_devices()
    devices = [device for device in settings.devices if device.type == "CUDA"]
    if not devices:
        raise RuntimeError("No CUDA devices")
    for device in settings.devices:
        device.use = device.type == "CUDA"
    scene.cycles.device = "GPU"
    print("Ridge device: CUDA", [device.name for device in devices], flush=True)
    bpy.ops.render.render(write_still=True)
except (RuntimeError, TypeError) as error:
    print("CUDA unavailable:", error, flush=True)
    scene.cycles.device = "CPU"
    bpy.ops.render.render(write_still=True)
