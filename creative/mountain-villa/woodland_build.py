import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

sys.path.insert(0,str(Path(__file__).resolve().parent))
from common import box, collection, light, scene, srgb
from woodland_ground import EYE, TARGET, FORWARD, make_ground
from woodland_vegetation import forest, understory


def remove_old_site():
    for name in ("05 · Mountains and granite ledge","06 · Pines and firs"):
        coll = bpy.data.collections[name]
        for obj in list(coll.objects):
            bpy.data.objects.remove(obj,do_unlink=True)
        bpy.data.collections.remove(coll)
    obsolete = (
        "Cliff podium","Podium ·","Sun deck · shadow reveal","Sun deck balustrade",
        "East drop balustrade","Waterline · concealed terrace light","Mountain approach ·",
        "Ledge · wild grasses","Umbrella ·","Bounce · open valley",
    )
    for obj in list(scene.objects):
        if obj.name.startswith(obsolete):
            bpy.data.objects.remove(obj,do_unlink=True)
    for img in list(bpy.data.images):
        if img.name.startswith("栖岚 ·"):
            bpy.data.images.remove(img,do_unlink=True)
    bpy.data.collections["06b · Roof garden and alpine planting"].name = "04c · 屋顶与庭院种植"
    bpy.data.objects["Structural raft"].name = "Terrace and pool · concealed structural raft"


def orient_camera(obj,eye,target,lens,shift=0):
    obj.location = eye
    obj.rotation_euler = (Vector(target)-obj.location).to_track_quat("-Z","Y").to_euler()
    obj.data.lens = lens
    obj.data.shift_y = shift
    obj.data.clip_end = 480
    obj.data.passepartout_alpha = .97


def fog_volume():
    coll = collection("08b · 林间空气")
    mat = bpy.data.materials.new("Air | cool humid forest depth")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    pos = nt.nodes.new("ShaderNodeNewGeometry")
    pos.location = (-810,100)
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = tuple(FORWARD)
    dot.location = (-570,140)
    nt.links.new(pos.outputs["Position"],dot.inputs[0])
    depth = nt.nodes.new("ShaderNodeMapRange")
    depth.interpolation_type = "SMOOTHSTEP"
    depth.clamp = True
    depth.inputs["From Min"].default_value = -23
    depth.inputs["From Max"].default_value = 51
    depth.inputs["To Min"].default_value = .00055
    depth.inputs["To Max"].default_value = .0105
    depth.location = (-322,144)
    nt.links.new(dot.outputs["Value"],depth.inputs["Value"])
    height = nt.nodes.new("ShaderNodeSeparateXYZ")
    height.location = (-572,-132)
    nt.links.new(pos.outputs["Position"],height.inputs[0])
    layer = nt.nodes.new("ShaderNodeMapRange")
    layer.interpolation_type = "SMOOTHSTEP"
    layer.clamp = True
    layer.inputs["From Min"].default_value = -1
    layer.inputs["From Max"].default_value = 33
    layer.inputs["To Min"].default_value = 1.0
    layer.inputs["To Max"].default_value = .36
    layer.location = (-323,-121)
    nt.links.new(height.outputs["Z"],layer.inputs["Value"])
    mult = nt.nodes.new("ShaderNodeMath")
    mult.operation = "MULTIPLY"
    mult.location = (-65,115)
    nt.links.new(depth.outputs["Result"],mult.inputs[0])
    nt.links.new(layer.outputs["Result"],mult.inputs[1])
    scatter = nt.nodes.new("ShaderNodeVolumeScatter")
    scatter.location = (141,110)
    scatter.inputs["Color"].default_value = (.75,.86,.81,1)
    scatter.inputs["Anisotropy"].default_value = .39
    nt.links.new(mult.outputs[0],scatter.inputs["Density"])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (386,110)
    nt.links.new(scatter.outputs[0],out.inputs["Volume"])
    air = box("Forest air · thin depth haze",coll,(-1.5,36,18),(207,192,74),mat,0)
    air.display_type = "WIRE"
    air.hide_select = True


def light_and_cameras():
    cam_coll = bpy.data.collections["08 · Cameras and daylight"]
    cam_coll.name = "08 · 林间光线和镜头"
    hero = next(o for o in cam_coll.objects if o.type=="CAMERA" and o.name.startswith("01"))
    hero.name = "01 · 穿林远望"
    orient_camera(hero,EYE,TARGET,43.5,.026)
    close = next(o for o in cam_coll.objects if o.type=="CAMERA" and o.name.startswith("02"))
    close.name = "02 · 林下池畔"
    orient_camera(close,(10.98,-8.46,2.06),(-4.54,1.58,2.55),23.4)
    scene.camera = hero

    sun = next(o for o in cam_coll.objects if o.type=="LIGHT" and o.data.type=="SUN")
    sun.name = "Afternoon · sun over the canopy"
    sun.location = (-36,-31,38)
    sun.rotation_euler = (-sun.location).to_track_quat("-Z","Y").to_euler()
    sun.data.energy = 2.63
    sun.data.color = srgb("FFE5C8")
    sun.data.angle = math.radians(4.6)
    sky = next(n for n in scene.world.node_tree.nodes if n.type=="TEX_SKY")
    sky.sun_elevation = math.radians(33)
    sky.sun_rotation = math.radians(227)
    sky.aerosol_density = 1.51
    sky_bg = next(link.to_node for link in scene.world.node_tree.links if link.from_node==sky)
    sky_bg.inputs["Strength"].default_value = .153
    scene.world.name = "Mountain forest | late afternoon"
    light("Glade · soft open sky above the pool",cam_coll,(.8,-5.8,15.1),(-.1,-2.4,.5),
          "AREA",2200,"D5E9F3",10)
    light("Woodland gap · warm poolside bounce",cam_coll,(-12.0,-10.9,9.30),(-3.4,-3.2,1.62),
          "AREA",420,"FFF1D5",5.1)
    light("Forest opening · reflected light on the foreground",cam_coll,(24.5,-30.7,11.7),(13.2,-16.8,1.5),
          "AREA",3100,"DAE8D1",11.3)
    light("Forest opening · light on the underside of the canopy",cam_coll,(23.7,-29.8,4.1),(11.1,-16.5,11.0),
          "AREA",960,"CBD8BD",9.5)
    light("Forest opening · soft trunk light",cam_coll,(11.1,-7.82,8.3),(-15.9,2.7,7.1),
          "AREA",850,"DDE9D3",8.2)
    light("Upper woodland · light through the crown gap",cam_coll,(-4.0,21.5,30.0),(-2.8,12.5,9.7),
          "AREA",5100,"D4E6D5",13.6)

    scene.view_settings.exposure = .26
    scene.cycles.volume_bounces = 1
    scene.cycles.volume_step_rate = 1.3
    scene.render.resolution_x = 2160
    scene.render.resolution_y = 1440
    scene.render.resolution_percentage = 100
    scene.render.filepath = "//栖岚_林隐_穿林远望.png"
    for name in ("三维预览","建模"):
        work = bpy.data.workspaces[name]
        v = next(a.spaces.active for a in work.screens[0].areas if a.type=="VIEW_3D")
        v.region_3d.view_location = (-.5,-.6,2.38)
        v.region_3d.view_rotation = hero.rotation_euler.to_quaternion()
        v.region_3d.view_distance = 30
        v.region_3d.view_perspective = "CAMERA"
        v.region_3d.view_camera_zoom = 17 if name=="三维预览" else 13
        v.clip_end = 480


remove_old_site()
make_ground()
forest()
understory()
light_and_cameras()
fog_volume()
scene.name = "QILAN | Forest Retreat"
scene["Project"] = "栖岚 · 林隐 | QILAN FOREST RETREAT"
scene["Design notes"] = "A villa nestled in a cut halfway up a densely wooded mountain, with a sheltered pool and a stepped forest entry."
bpy.context.view_layer.update()
bpy.data.orphans_purge(do_local_ids=True,do_linked_ids=False,do_recursive=True)
output = Path(sys.argv[sys.argv.index("--")+1]).resolve()
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(output),compress=True)
print("Woodland variant:",len(scene.objects),"objects; camera:",scene.camera.name)
