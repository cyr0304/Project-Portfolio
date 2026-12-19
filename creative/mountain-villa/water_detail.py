pool = m("Water | wind over the infinity edge")
p = next(n for n in pool.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
p.inputs["Base Color"].default_value = (.39,.79,.84,1)
p.inputs["Roughness"].default_value = .103
pool.diffuse_color = rgba("509B99")

film = m("Water | overflow curtain")
p = next(n for n in film.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
p.inputs["Base Color"].default_value = (.036,.153,.168,1)
p.inputs["Roughness"].default_value = .245
p.inputs["Transmission Weight"].default_value = .16
film.diffuse_color = rgba("35666C")

tile = m("Pool | sea glass mosaic")
b = next(n for n in tile.node_tree.nodes if n.type == "TEX_BRICK")
b.inputs["Color1"].default_value = rgba("2A737D")
b.inputs["Color2"].default_value = rgba("4B9EAB")
b.inputs["Mortar"].default_value = rgba("649194")
p = next(n for n in tile.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
p.inputs["Emission Strength"].default_value = .084

lens = m("Light | pool lens")
p = next(n for n in lens.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
p.inputs["Emission Strength"].default_value = 1.7

water = bpy.data.objects["Pool · rippled continuous surface"].data
for vert in water.vertices:
    x,y,z = vert.co
    gust = mn.noise(Vector((.49*x,.76*y,4.6)))
    chop = mn.noise(Vector((1.27*x,1.80*y,3.3)))
    vert.co.z = -.123+.0062*sin(7.0*y+1.9*x+6.0*gust)+.003*sin(10.8*x-8.7*y+3.2*chop)+.004*gust
water.update()
print("Refined pool color, tile finish, and spillway film")
