stone_palette = [
    ("Ashlar | fog", ("777974","91928A","ACACA1")),
    ("Ashlar | charcoal", ("525953","6F756D","8E9186")),
    ("Ashlar | lichen", ("666658","828371","AAA992")),
    ("Ashlar | mica", ("878278","A19B8F","B6B1A4")),
    ("Ashlar | shadow", ("575952","77786E","939487")),
]
for name, colors in stone_palette:
    textured(name, colors, .86, 4.6, 45, .024, (1.1,1.1,2.8))

for name, colors in [
    ("Limestone | ivory", ("969184","BCB7A9","D7D1C1")),
    ("Limestone | dune", ("8D8679","AEA597","D1C9B8")),
    ("Limestone | pearl", ("A19D92","C3BEB0","DAD6CC")),
    ("Limestone | smoke", ("8B877E","A9A69D","C6C4BA")),
    ("Limestone | oat", ("928776","B4AA98","D0C4B2")),
]:
    textured(name, colors, .55, 2.4, 82, .004, (1.2,.9,3))

textured("Concrete | sandblasted", ("8C8B81","B7B5A8","CDCCBF"), .66, 1.7, 73, .009)
textured("Concrete | shadow joint", ("51534E","65685F","7D7E72"), .87, 2.7, 48, .006)
textured("Plaster | shell", ("9D9587","D5CCC0","E4DACC"), .84, 4.1, 125, .003)
textured("Oak | honey", ("93643E","BB8955","D2AA78"), .43, 3, 7, .003, (.28,9.4,9))
textured("Oak | toasted", ("765135","A0714C","C29965"), .45, 3, 9, .004, (.26,11,9))
textured("Oak | vertical", ("715037","A0744D","C59463"), .47, 3, 12, .003, (9,8,.25))
textured("Teak | exposed", ("6D543F","927254","B0936B"), .49, 3.4, 17, .006, (9,.34,8))
textured("Walnut | oiled", ("473126","6C4C37","98714D"), .37, 3.4, 19, .005, (.33,10,8))
textured("Basalt | honed", ("242D2E","404948","616A64"), .32, 2.9, 58, .006)
textured("Linen | oat", ("A59D8D","DDD2BD","E9DFCC"), .82, 6, 142, .003)
textured("Linen | chalk", ("B4AE9F","DAD4C8","F3E9D9"), .78, 5, 148, .0026)
textured("Textile | sage", ("4B5949","768773","A2A98A"), .79, 5, 112, .003)
textured("Textile | saddle", ("865C3E","B4865E","CCA777"), .75, 5, 120, .003)
textured("Textile | clay", ("875744","AD735A","C68B6A"), .83, 5, 112, .003)
textured("Textile | graphite", ("373A37","54574E","77776B"), .78, 5, 100, .003)
textured("Soil | pebbles", ("33362A","55513E","817964"), .94, 8, 35, .029)
textured("Roof | standing seam zinc", ("353C3C","4C5251","666F6B"), .62, 2.4, 63, .004)
solid("Metal | charcoal", "282E2E", .33, .62)
solid("Metal | anodized bronze", "5F4A35", .29, .71)
solid("Metal | brushed steel", "A7B0AD", .22, .86)
solid("Ceramic | chalk", "C8BDA5", .31)
solid("Ceramic | forest", "536354", .29)
solid("Ceramic | charcoal", "343A35", .28)
solid("Paper | ivory", "D7D1C0", .74)
solid("Deep grout", "454A42", .86)
emit("Light | warm opal", "FFD4A1", 3.8)
emit("Light | recessed linear", "FFD5A3", 3.2)
emit("Light | pool lens", "AFEBF2", 2.7)
emit("Light | ember", "FFA45A", 5)

mat, nt, shader = solid("Glazing | low iron", "C7DDDA", .13)
ns, lk = nt.nodes, nt.links
ns.remove(shader)
trans = ns.new("ShaderNodeBsdfTransparent")
trans.location = (-70,100)
trans.inputs["Color"].default_value = (.977,.991,.993,1)
gloss = ns.new("ShaderNodeBsdfGlossy")
gloss.location = (-70,-35)
gloss.inputs["Color"].default_value = (.83,.90,.90,1)
gloss.inputs["Roughness"].default_value = .075
fr = ns.new("ShaderNodeFresnel")
fr.location = (-450,235)
fr.inputs["IOR"].default_value = 1.46
refl = ns.new("ShaderNodeMath")
refl.operation = "MULTIPLY"
refl.location = (-240,235)
refl.inputs[1].default_value = .63
lk.new(fr.outputs[0],refl.inputs[0])
mix = ns.new("ShaderNodeMixShader")
mix.location = (245,95)
lk.new(refl.outputs[0],mix.inputs[0])
lk.new(trans.outputs[0],mix.inputs[1])
lk.new(gloss.outputs[0],mix.inputs[2])
lk.new(mix.outputs[0],next(n for n in ns if n.type == "OUTPUT_MATERIAL").inputs["Surface"])

mat, nt, p = solid("Water | wind over the infinity edge", "97D6CF", .115)
p.inputs["Base Color"].default_value = (.67,.94,.91,1)
p.inputs["Transmission Weight"].default_value = .99
p.inputs["IOR"].default_value = 1.333
ripple = texture_node(nt, 4.1, 3.5, (.53,2.7,1), (-490,90))
chop = texture_node(nt, 11.0, 3, (1,1,1), (-490,-220))
normal1 = bump(nt,p,ripple.outputs["Fac"],.29,.034,(30,100))
normal2 = bump(nt,p,chop.outputs["Fac"],.20,.009,(190,20))
nt.links.new(normal1.outputs[0],normal2.inputs["Normal"])

mat, nt, p = solid("Water | overflow curtain", "397C76", .20)
p.inputs["Base Color"].default_value = (.17,.43,.38,1)
p.inputs["Transmission Weight"].default_value = .27
p.inputs["IOR"].default_value = 1.333
film = texture_node(nt,9,3,(2,.2,.10))
bump(nt,p,film.outputs["Fac"],.35,.014)

mat, nt, p = solid("Pool | sea glass mosaic", "518681", .42)
ns, lk = nt.nodes, nt.links
geo = ns.new("ShaderNodeNewGeometry")
geo.location = (-1010,180)
brick = ns.new("ShaderNodeTexBrick")
brick.location = (-755,185)
brick.offset = 0
brick.inputs["Scale"].default_value = 4
brick.inputs["Brick Width"].default_value = .47
brick.inputs["Row Height"].default_value = .47
brick.inputs["Mortar Size"].default_value = .010
brick.inputs["Mortar Smooth"].default_value = .009
brick.inputs["Color1"].default_value = rgba("487973")
brick.inputs["Color2"].default_value = rgba("77A5A0")
brick.inputs["Mortar"].default_value = rgba("7F9A92")
lk.new(geo.outputs["Position"],brick.inputs["Vector"])
nv = ns.new("ShaderNodeTexNoise")
nv.location = (-765,-175)
nv.inputs["Scale"].default_value = 3.8
nv.inputs["Detail"].default_value = 2
lk.new(geo.outputs["Position"],nv.inputs["Vector"])
distort = ns.new("ShaderNodeVectorMath")
distort.operation = "SCALE"
distort.location = (-530,-150)
distort.inputs["Scale"].default_value = .20
lk.new(nv.outputs["Color"],distort.inputs[0])
vv = ns.new("ShaderNodeVectorMath")
vv.operation = "ADD"
vv.location = (-320,-115)
lk.new(geo.outputs["Position"],vv.inputs[0])
lk.new(distort.outputs[0],vv.inputs[1])
vor = ns.new("ShaderNodeTexVoronoi")
vor.location = (-125,-105)
vor.feature = "DISTANCE_TO_EDGE"
vor.voronoi_dimensions = "2D"
vor.inputs["Scale"].default_value = 3.2
lk.new(vv.outputs[0],vor.inputs["Vector"])
caustics = ramp(nt,vor.outputs["Distance"],[(.003,(.72,.91,.83,1)),(.082,(0,0,0,1))],(58,-90))
lk.new(brick.outputs["Color"],p.inputs["Base Color"])
lk.new(caustics.outputs[0],p.inputs["Emission Color"])
p.inputs["Emission Strength"].default_value = .12
bump(nt,p,brick.outputs["Fac"],.27,.003,(191,175))
textured("Pool | patinated ceramic", ("3E6661","53807C","6B9790"), .4, 9, 50, .005)
textured("Pool | dark weir stone", ("343C38","535B53","6D766A"), .48, 3, 42, .007)

scene.unit_settings.system = "METRIC"
scene.unit_settings.length_unit = "METERS"
scene["Project"] = "QILAN — RIDGE HOUSE"
scene["Concept"] = "An alpine retreat set into a ledge of stone. Design study."
print("Prepared",len(bpy.data.materials),"materials")
