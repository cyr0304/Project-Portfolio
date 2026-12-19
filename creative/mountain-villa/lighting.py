shot = renew("08 · Cameras and daylight")
lights = renew("07 · Architectural lighting")

hero = camera("01 · Ridge house / exterior",shot,(25.6,-37.1,12.1),(.0,-1.06,2.55),44,.050)
pool_view = camera("02 · Terrace / across the water",shot,(11.09,-8.46,2.18),(-4.35,1.6,2.65),24)
arrival = camera("03 · Living pavilion / arrival",shot,(9.73,-2.65,2.42),(-3.80,1.1,1.89),26)
scene.camera = hero

world = bpy.data.worlds.get("Alpine sky | late afternoon")
if world is None:
    world = bpy.data.worlds.new("Alpine sky | late afternoon")
scene.world = world
world.use_nodes = True
nt = world.node_tree
nt.nodes.clear()
sky = nt.nodes.new("ShaderNodeTexSky")
sky.location = (-435,60)
sky_types = [item.identifier for item in sky.bl_rna.properties["sky_type"].enum_items]
sky.sky_type = "MULTIPLE_SCATTERING" if "MULTIPLE_SCATTERING" in sky_types else sky_types[0]
sky.sun_disc = False
sky.sun_elevation = radians(18)
sky.sun_rotation = radians(225)
sky.altitude = .9
sky.air_density = 1.13
sky.aerosol_density = 1.55
sky.ozone_density = 1.0
bg = nt.nodes.new("ShaderNodeBackground")
bg.location = (-110,60)
bg.inputs["Strength"].default_value = .130
out = nt.nodes.new("ShaderNodeOutputWorld")
out.location = (830,75)
nt.links.new(sky.outputs[0],bg.inputs["Color"])
tc = nt.nodes.new("ShaderNodeTexCoord")
tc.location = (-1070,-250)
sep = nt.nodes.new("ShaderNodeSeparateXYZ")
sep.location = (-850,-240)
nt.links.new(tc.outputs["Normal"],sep.inputs[0])
altitude = nt.nodes.new("ShaderNodeMath")
altitude.operation = "MULTIPLY"
altitude.location = (-657,-142)
altitude.inputs[1].default_value = -1
nt.links.new(sep.outputs["Z"],altitude.inputs[0])
gradient = ramp(nt,altitude.outputs[0],[
    (.003,(.93,.93,.91,1)),(.049,(.70,.79,.88,1)),(.144,(.38,.56,.78,1)),(.38,(.17,.31,.54,1))
],(-442,-165))
veil_vec = nt.nodes.new("ShaderNodeVectorMath")
veil_vec.operation = "MULTIPLY"
veil_vec.inputs[1].default_value = (3.3,3.3,32)
veil_vec.location = (-850,-435)
nt.links.new(tc.outputs["Normal"],veil_vec.inputs[0])
veil = nt.nodes.new("ShaderNodeTexNoise")
veil.location = (-630,-460)
veil.inputs["Scale"].default_value = 2.3
veil.inputs["Detail"].default_value = 4.1
veil.inputs["Roughness"].default_value = .61
nt.links.new(veil_vec.outputs[0],veil.inputs["Vector"])
veil_amt = ramp(nt,veil.outputs["Fac"],[(.46,(0,0,0,1)),(.73,(.47,.47,.47,1))],(-414,-445))
tinted = nt.nodes.new("ShaderNodeMixRGB")
tinted.location = (-112,-234)
tinted.inputs[2].default_value = (1.03,1.00,.963,1)
nt.links.new(veil_amt.outputs[0],tinted.inputs[0])
nt.links.new(gradient.outputs[0],tinted.inputs[1])
backdrop = nt.nodes.new("ShaderNodeBackground")
backdrop.location = (112,-124)
backdrop.inputs["Strength"].default_value = .92
nt.links.new(tinted.outputs[0],backdrop.inputs["Color"])
path = nt.nodes.new("ShaderNodeLightPath")
path.location = (106,170)
blend = nt.nodes.new("ShaderNodeMixShader")
blend.location = (585,75)
nt.links.new(path.outputs["Is Camera Ray"],blend.inputs[0])
nt.links.new(bg.outputs[0],blend.inputs[1])
nt.links.new(backdrop.outputs[0],blend.inputs[2])
nt.links.new(blend.outputs[0],out.inputs["Surface"])

sun = light("Low sun · southwest",shot,(-29,-38,19),(0,0,0),"SUN",2.38,"FFE2BB")
sun.data.angle = radians(3.6)
light("Bounce · open valley",shot,(14.8,-15.0,11),(0,0,1.3),"AREA",600,"D6E9FF",16)

for x in (-8.50,-4.82,-1.18,2.40,6.15):
    light("Eaves · soft warm grazing",lights,(x,-.775,3.13),(x,-.36,1.60),
          "AREA",50,"FFD4A1",2.55,.17)
light("Living · bounced window fill",lights,(-6.25,2.42,3.065),(-5.7,2.0,.4),
      "AREA",245,"FFE0AF",3.65,1.6)
light("Dining · ceiling bounce",lights,(2.80,3.14,3.07),(2.75,3.04,.65),
      "AREA",182,"FFE0B3",3.01,1.45)
light("Kitchen · back wash",lights,(2.50,5.22,2.95),(2.5,6.06,1.55),
      "AREA",146,"FFD8A2",3.62,.30)
light("Bedroom · soft cove",lights,(-5.08,3.47,6.22),(-5.03,3.13,4.25),
      "AREA",198,"FFDCB0",4.0,1.18)
light("Hearth · bounce",lights,(-9.09,1.76,1.12),(-8.48,1.38,1.4),
      "POINT",35,"FFD5A1",.65)

try:
    scene.render.engine = "CYCLES"
except TypeError as err:
    print(err)
scene.cycles.samples = 88
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .025
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 9
scene.cycles.diffuse_bounces = 4
scene.cycles.glossy_bounces = 5
scene.cycles.transmission_bounces = 7
scene.cycles.transparent_max_bounces = 10
scene.render.resolution_x = 2160
scene.render.resolution_y = 1440
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGB"
scene.render.image_settings.color_depth = "8"
scene.render.film_transparent = False
scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except TypeError as err:
    print(err)
scene.view_settings.exposure = .13

for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        space = area.spaces.active
        space.clip_end = 850
        space.overlay.show_overlays = False
        space.shading.type = "SOLID"
        space.shading.color_type = "MATERIAL"
        space.shading.light = "STUDIO"
        space.shading.show_cavity = True
        space.shading.cavity_type = "BOTH"
        space.region_3d.view_perspective = "CAMERA"
        space.region_3d.view_camera_zoom = 4
print("Framed hero, poolside, and arrival cameras")
