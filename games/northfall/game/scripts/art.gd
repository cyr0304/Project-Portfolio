class_name SkiArt
extends RefCounted

var mats: Dictionary = {}
var tree_meshes: Array = []
var snow: ShaderMaterial
var stone: ShaderMaterial
var route_stone: ShaderMaterial
var scenery_stone: ShaderMaterial
var obstacle_outline: ShaderMaterial
var wood: ShaderMaterial
var rng = RandomNumberGenerator.new()

func _init() -> void:
	rng.seed = 910285
	snow = ShaderMaterial.new()
	snow.shader = load("res://shaders/snow.gdshader")
	snow.set_shader_parameter("rock_albedo",load("res://assets/rock-albedo.jpg"))
	snow.set_shader_parameter("rock_normal_tex",load("res://assets/rock-normal.jpg"))
	stone = snow.duplicate()
	stone.set_shader_parameter("rock_mix", 0.85)
	route_stone=stone.duplicate()
	route_stone.set_shader_parameter("route_rock",1.0)
	scenery_stone=stone.duplicate()
	scenery_stone.set_shader_parameter("scenery_rock",1.0)
	obstacle_outline=ShaderMaterial.new()
	obstacle_outline.shader=load("res://shaders/obstacle_outline.gdshader")
	wood = ShaderMaterial.new()
	wood.shader = load("res://shaders/wood.gdshader")
	material("navy", Color("183447"))
	material("jacket", Color("ce6748"))
	material("trim", Color("efb677"))
	material("black", Color("111d28"))
	material("white", Color("e0e8e7"))
	material("brown", Color("514339"))
	material("feather", Color("80705b"))
	material("fur", Color("8d9da1"))
	material("ski", Color("1f4857"), 0.4, 0.3)
	material("metal", Color("adbbc2"), 0.5, 0.7)
	material("goggle", Color("e2b06b"), 0.18, 0.78)
	material("window", Color("d99651"), 0.4, 0.0, 0.45)
	material("glow", Color("edbe7a"), 0.5, 0.2, 0.85)
	material("pine", Color("244c4c"))
	material("track", Color("82a5b3"))
	var hazard=material("hazard",Color("ff9a32"),0.6,0,0.5)
	hazard.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
	hazard.no_depth_test=true

func material(key: String, color: Color, roughness = 0.85, metal = 0.0, emission = 0.0) -> StandardMaterial3D:
	if mats.has(key): return mats[key]
	var m = StandardMaterial3D.new()
	m.albedo_color = color
	m.roughness = roughness
	m.metallic = metal
	if emission > 0.0:
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = emission
	mats[key] = m
	return m

func node(parent: Node3D, name = "") -> Node3D:
	var n = Node3D.new()
	if name != "": n.name = name
	parent.add_child(n)
	return n

func mesh(parent: Node3D, shape: Mesh, pos: Vector3, mat: Material, rot = Vector3.ZERO) -> MeshInstance3D:
	var n = MeshInstance3D.new()
	n.mesh = shape
	n.material_override = mat
	n.position = pos
	n.rotation = rot
	parent.add_child(n)
	return n

func ball(parent: Node3D, pos: Vector3, radii: Vector3, mat: Material) -> MeshInstance3D:
	var shape = SphereMesh.new()
	shape.radius = 1.0
	shape.height = 2.0
	shape.radial_segments = 24
	shape.rings = 12
	var n = mesh(parent, shape, pos, mat)
	n.scale = radii
	return n

func box(parent: Node3D, pos: Vector3, dimensions: Vector3, mat: Material, rot = Vector3.ZERO) -> MeshInstance3D:
	var shape = BoxMesh.new()
	shape.size = dimensions
	return mesh(parent, shape, pos, mat, rot)

func limb(parent: Node3D, a: Vector3, b: Vector3, radius: float, mat: Material, end_radius = -1.0) -> MeshInstance3D:
	var shape = CylinderMesh.new()
	shape.top_radius = radius if end_radius < 0.0 else end_radius
	shape.bottom_radius = radius
	shape.height = a.distance_to(b)
	shape.radial_segments = 12
	var n = mesh(parent, shape, (a+b)*0.5, mat)
	n.quaternion = Quaternion(Vector3.UP, (b-a).normalized())
	return n

func skier() -> Node3D:
	var root = Node3D.new()
	root.name = "Skier"
	var pivot = node(root, "Spin")
	pivot.position.y = 1.13
	var body = node(pivot, "Body")
	body.position.y = -1.13
	ball(body, Vector3(-0.02,1.42,0), Vector3(0.40,0.48,0.29), mats.jacket)
	ball(body, Vector3(0.02,1.76,0), Vector3(0.29,0.14,0.27), mats.jacket)
	# Fine puffer seams, zip and reflective shoulder trim.
	for i in range(4):
		var seam = TorusMesh.new()
		seam.inner_radius = 0.30
		seam.outer_radius = 0.315
		seam.rings = 24
		seam.ring_segments = 6
		var n = mesh(body, seam, Vector3(-0.02,1.16+i*0.16,0), mats.brown)
		n.scale = Vector3(1.13,0.6,0.88)
	limb(body, Vector3(0.325,1.12,0.14),Vector3(0.325,1.74,0.14),0.015,mats.trim)
	ball(body,Vector3(0.10,2.07,0),Vector3(0.28,0.30,0.27),mats.black)
	ball(body,Vector3(0.10,2.16,0),Vector3(0.305,0.27,0.29),mats.navy)
	ball(body,Vector3(0.33,2.10,0.035),Vector3(0.15,0.11,0.272),mats.goggle)
	limb(body,Vector3(0.05,2.26,0.28),Vector3(-0.13,2.13,0.24),0.02,mats.white)
	var skis=node(body,"Skis")
	for side in [-1.0,1.0]:
		var leg = node(body,"LegL" if side > 0 else "LegR")
		limb(leg,Vector3(-0.13,1.04,side*0.16),Vector3(0.30,0.64,side*0.19),0.16,mats.navy)
		limb(leg,Vector3(0.30,0.64,side*0.19),Vector3(0.15,0.19,side*0.23),0.135,mats.black)
		ball(leg,Vector3(0.30,0.64,side*0.19),Vector3(0.17,0.16,0.16),mats.navy)
		box(leg,Vector3(0.28,0.16,side*0.23),Vector3(0.53,0.25,0.25),mats.black)
		box(skis,Vector3(0.10,0.045,side*0.28),Vector3(2.7,0.075,0.18),mats.ski)
		limb(skis,Vector3(1.43,0.04,side*0.28),Vector3(1.61,0.20,side*0.28),0.07,mats.ski)
		box(skis,Vector3(0.06,0.087,side*0.28),Vector3(1.45,0.013,0.05),mats.trim)
		var arm = node(body,"ArmL" if side > 0 else "ArmR")
		arm.position=Vector3(0,1.67,side*0.30)
		limb(arm,Vector3.ZERO,Vector3(0.30,-0.42,side*0.09),0.12,mats.jacket)
		limb(arm,Vector3(0.30,-0.42,side*0.09),Vector3(0.65,-0.31,side*0.11),0.105,mats.jacket)
		ball(arm,Vector3(0.67,-0.32,side*0.11),Vector3(0.13,0.12,0.12),mats.black)
		var pole=node(arm,"Pole")
		limb(pole,Vector3(0.71,-0.20,side*0.13),Vector3(-0.48,-1.55,side*0.34),0.017,mats.metal)
		ball(pole,Vector3(-0.48,-1.52,side*0.34),Vector3(0.12,0.018,0.12),mats.black)
	var scarf = node(body,"Scarf")
	for i in range(7):
		box(scarf,Vector3(-0.30-i*0.19,1.81+i*0.015,0.02),Vector3(0.23,0.12,0.23),mats.jacket)
		if i == 6:
			for j in range(4): limb(scarf,Vector3(-1.55,1.85,-0.08+j*0.06),Vector3(-1.72,1.79,-0.08+j*0.06),0.015,mats.trim)
	return root

func animal(kind: String) -> Node3D:
	match kind:
		"penguin": return penguin()
		"eagle": return eagle()
		"wolf": return wolf()
		"mobile": return mobile()
		"snowman": return snowman()
	return Node3D.new()

func penguin() -> Node3D:
	var r = Node3D.new()
	ball(r,Vector3(-0.10,0.45,0),Vector3(0.91,0.40,0.38),mats.black)
	ball(r,Vector3(0.14,0.31,0.08),Vector3(0.67,0.25,0.32),mats.white)
	ball(r,Vector3(0.64,0.75,0),Vector3(0.30,0.32,0.29),mats.black)
	ball(r,Vector3(0.68,0.59,0.22),Vector3(0.16,0.17,0.11),mats.trim)
	limb(r,Vector3(0.89,0.72,0),Vector3(1.16,0.68,0),0.105,mats.trim,0.018)
	for side in [-1,1]:
		ball(r,Vector3(0.79,0.85,side*0.235),Vector3(0.05,0.055,0.026),mats.white)
		ball(r,Vector3(0.812,0.85,side*0.253),Vector3(0.022,0.03,0.014),mats.black)
		var wing = node(r,"WingL" if side > 0 else "WingR")
		ball(wing,Vector3(-0.1,0.45,side*0.43),Vector3(0.51,0.07,0.20),mats.black)
		ball(r,Vector3(-0.94,0.18,side*0.21),Vector3(0.28,0.07,0.16),mats.trim)
	return r

func eagle() -> Node3D:
	var r = Node3D.new()
	ball(r,Vector3.ZERO,Vector3(0.64,0.26,0.28),mats.brown)
	ball(r,Vector3(0.59,0.20,0),Vector3(0.25,0.25,0.22),mats.white)
	limb(r,Vector3(0.77,0.18,0),Vector3(1.03,0.09,0),0.095,mats.trim,0.024)
	for side in [-1,1]:
		ball(r,Vector3(0.70,0.27,side*0.186),Vector3(0.045,0.034,0.028),mats.black)
		var wing = node(r,"WingL" if side > 0 else "WingR")
		wing.position = Vector3(-0.06,0.06,side*0.17)
		ball(wing,Vector3(-0.12,0.0,side*0.76),Vector3(0.49,0.08,0.90),mats.brown)
		for i in range(9):
			var z = side*(0.30+i*0.19)
			var feather = ball(wing,Vector3(-0.32-0.028*i,-0.015,z),Vector3(0.53-i*0.018,0.034,0.105),mats.feather if i%3==0 else mats.brown)
			feather.rotation.y = side*(-0.20-i*0.035)
		for j in range(3):
			limb(r,Vector3(0.05,-0.20,side*0.12),Vector3(0.04+j*0.06,-0.43,side*(0.14+j*0.025)),0.025,mats.trim)
	for i in range(5):
		ball(r,Vector3(-0.73-i*0.035,-0.02,(i-2)*0.10),Vector3(0.39,0.035,0.095),mats.white)
	return r

func wolf() -> Node3D:
	var r = Node3D.new()
	ball(r,Vector3(0.0,0.90,0),Vector3(0.89,0.37,0.34),mats.fur)
	ball(r,Vector3(0.60,1.10,0),Vector3(0.38,0.38,0.34),mats.fur)
	ball(r,Vector3(0.98,1.33,0),Vector3(0.34,0.29,0.26),mats.fur)
	ball(r,Vector3(1.25,1.20,0),Vector3(0.31,0.14,0.19),mats.white)
	ball(r,Vector3(1.49,1.22,0),Vector3(0.08,0.07,0.12),mats.black)
	for side in [-1,1]:
		limb(r,Vector3(0.89,1.50,side*0.18),Vector3(0.85,1.88,side*0.23),0.16,mats.fur,0.01)
		ball(r,Vector3(1.10,1.41,side*0.23),Vector3(0.054,0.038,0.024),mats.trim)
		for j in [-1,1]:
			var leg=node(r,"Leg%d%d" % [side,j])
			var lx=0.56*j
			limb(leg,Vector3(lx,0.82,side*0.23),Vector3(lx-0.15,0.39,side*0.27),0.11,mats.fur)
			limb(leg,Vector3(lx-0.15,0.39,side*0.27),Vector3(lx+0.04,0.10,side*0.27),0.065,mats.white)
			ball(leg,Vector3(lx+0.11,0.09,side*0.27),Vector3(0.18,0.08,0.10),mats.fur)
	var tail=node(r,"Tail")
	limb(tail,Vector3(-0.65,1.03,0),Vector3(-1.35,0.67,0),0.20,mats.fur,0.10)
	ball(tail,Vector3(-1.40,0.64,0),Vector3(0.24,0.14,0.16),mats.white)
	return r

func mobile() -> Node3D:
	var r=Node3D.new()
	box(r,Vector3(-0.15,0.35,0),Vector3(1.75,0.55,0.85),mats.black)
	ball(r,Vector3(0.70,0.72,0),Vector3(0.82,0.42,0.57),mats.jacket)
	box(r,Vector3(-0.50,0.86,0),Vector3(1.15,0.22,0.66),mats.navy)
	for side in [-1,1]:
		box(r,Vector3(0.76,0.08,side*0.58),Vector3(1.6,0.10,0.18),mats.ski)
		limb(r,Vector3(1.46,0.09,side*0.58),Vector3(1.66,0.30,side*0.58),0.067,mats.ski)
		limb(r,Vector3(0.75,0.46,side*0.44),Vector3(0.76,0.12,side*0.58),0.055,mats.metal)
		limb(r,Vector3(0.23,0.94,side*0.25),Vector3(0.10,1.48,side*0.36),0.035,mats.black)
		limb(r,Vector3(0.10,1.48,side*0.36),Vector3(-0.15,1.45,side*0.47),0.04,mats.black)
		box(r,Vector3(1.21,0.83,side*0.30),Vector3(0.12,0.16,0.20),mats.window)
	for i in range(14):
		box(r,Vector3(-0.98+i*0.11,0.10,0),Vector3(0.045,0.11,0.93),mats.metal)
	return r

func snowman() -> Node3D:
	var r=Node3D.new()
	ball(r,Vector3(0,1.13,0),Vector3(0.69,0.88,0.57),mats.white)
	ball(r,Vector3(0.03,1.65,0),Vector3(0.77,0.43,0.62),mats.white)
	ball(r,Vector3(0.29,2.15,0),Vector3(0.47,0.48,0.44),mats.white)
	ball(r,Vector3(0.61,2.04,0.03),Vector3(0.23,0.25,0.32),mats.trim)
	for side in [-1,1]:
		ball(r,Vector3(0.65,2.24,side*0.25),Vector3(0.048,0.052,0.04),mats.black)
		var arm=node(r,"Arm%d"%side)
		limb(arm,Vector3(0,1.65,side*0.56),Vector3(0.38,0.73,side*0.83),0.22,mats.white,0.16)
		ball(arm,Vector3(0.45,0.63,side*0.84),Vector3(0.26,0.24,0.22),mats.white)
		var leg=node(r,"Leg%d"%side)
		limb(leg,Vector3(-0.06,0.72,side*0.3),Vector3(0.12,0.23,side*0.39),0.23,mats.white)
		ball(leg,Vector3(0.26,0.15,side*0.4),Vector3(0.43,0.15,0.26),mats.white)
		for j in range(5):
			limb(r,Vector3(-0.20+j*0.12,1.6,side*0.57),Vector3(-0.12+j*0.12,1.87,side*0.64),0.065,mats.white,0.01)
	box(r,Vector3(0.28,1.81,0),Vector3(0.74,0.16,0.93),mats.navy)
	box(r,Vector3(-0.30,1.45,0.36),Vector3(0.18,0.73,0.12),mats.navy,Vector3(0,0,-0.17))
	return r

func animate_animal(r: Node3D, kind: String, t: float, active: bool) -> void:
	if kind in ["penguin","eagle"]:
		var frequency=10.0 if kind=="penguin" else 6.0
		var amp=0.11 if kind=="penguin" else (0.78 if active else 0.43)
		for side in [-1.0,1.0]:
			var wing=r.get_node_or_null("WingL" if side>0 else "WingR")
			if wing: wing.rotation.x=sin(t*frequency)*amp*side
	if kind=="wolf":
		var i=0
		for n in r.get_children():
			if String(n.name).begins_with("Leg"):
				n.rotation.z=sin(t*14.0+i*PI)*0.30
				i+=1
		var tail=r.get_node_or_null("Tail")
		if tail: tail.rotation.x=sin(t*5.0)*0.10
	if kind=="snowman":
		for side in [-1,1]:
			r.get_node("Arm%d"%side).rotation.z=sin(t*6+side*PI)*0.08
			r.get_node("Leg%d"%side).rotation.z=sin(t*6+side*PI)*0.10

func rock(radius: Vector3, seed_value = 1) -> ArrayMesh:
	var noise=FastNoiseLite.new()
	noise.seed=seed_value
	noise.frequency=2.2
	var st=SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rows=14
	var cols=24
	var grid: Array=[]
	for i in range(rows+1):
		var a=PI*i/rows
		for j in range(cols+1):
			var b=TAU*j/cols
			var p=Vector3(sin(a)*cos(b),cos(a),sin(a)*sin(b))
			var perturb=1.0+noise.get_noise_3dv(p*3.0)*0.16
			grid.append(p*radius*perturb)
	for i in range(rows):
		for j in range(cols):
			var a=i*(cols+1)+j
			for idx in [a,a+cols+1,a+1,a+1,a+cols+1,a+cols+2]:
				st.add_vertex(grid[idx])
	st.generate_normals()
	return st.commit()

func pine_mesh(variant: int) -> ArrayMesh:
	var random=RandomNumberGenerator.new()
	random.seed=9100+variant
	var st=SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var tiers=9
	for level in range(tiers):
		var height=1.1+level*0.65
		var radius=(1.0-float(level)/tiers)*2.15+0.15
		var count=29
		for j in range(count):
			var a=TAU*float(j)/count+level*0.43
			var b=TAU*float(j+1)/count+level*0.43
			var ra=radius*random.randf_range(0.78,1.12)
			var rb=radius*random.randf_range(0.78,1.12)
			var p=Vector3(cos(a)*ra,height+random.randf_range(-0.15,0.12),sin(a)*ra)
			var q=Vector3(cos(b)*rb,height+random.randf_range(-0.15,0.12),sin(b)*rb)
			var top=Vector3(0,height+1.60,0)
			var c=Color("c4d6d7").lerp(Color("f1f3e9"),random.randf_range(0,0.65))
			for v in [top,q,p]:
				st.set_color(c)
				st.add_vertex(v)
			for v in [p,q,Vector3(0,height-0.14,0)]:
				st.set_color(Color("244343").lerp(Color("41605b"),random.randf()*0.4))
				st.add_vertex(v)
	st.generate_normals()
	return st.commit()

func cabin(f: Dictionary, base: float) -> Node3D:
	var r=Node3D.new()
	r.position=Vector3(f.x,base,0)
	var width=f.w-0.7
	box(r,Vector3(0,0.30,0),Vector3(width,0.60,6.1),stone)
	for i in range(10):
		var y=0.50+i*0.29
		limb(r,Vector3(-width/2-0.2,y,2.55),Vector3(width/2+0.2,y,2.55),0.175,wood)
		limb(r,Vector3(-width/2-0.2,y,-2.55),Vector3(width/2+0.2,y,-2.55),0.175,wood)
		for side in [-1,1]:
			limb(r,Vector3(side*width/2,y,-2.75),Vector3(side*width/2,y,2.75),0.175,wood)
	# Broad gable, weathered roof boards and thick snow overhang.
	var angle=atan(0.25)
	for side in [-1,1]:
		var roof_len=sqrt(pow(f.w*0.5,2)+pow(f.w*0.125,2))
		box(r,Vector3(side*f.w*0.25,f.h-f.w*0.0625-0.22,0),Vector3(roof_len,0.28,6.8),wood,Vector3(0,0,-side*angle))
		box(r,Vector3(side*f.w*0.25,f.h-f.w*0.0625-0.04,0),Vector3(roof_len+0.1,0.19,7.0),snow,Vector3(0,0,-side*angle))
		# Gable fill and visible roof rafters.
		for j in range(6):
			var z=-2.7+j*1.08
			limb(r,Vector3(0,f.h-0.3,z),Vector3(side*f.w*0.5,f.h-f.w*0.125-0.30,z),0.09,wood)
	for sx in [-3.7,3.7]:
		box(r,Vector3(sx,1.75,2.74),Vector3(1.42,1.40,0.08),mats.black)
		box(r,Vector3(sx,1.75,2.80),Vector3(1.20,1.20,0.035),mats.window)
		for dx in [-0.7,0,0.7]: box(r,Vector3(sx+dx,1.75,2.84),Vector3(0.07,1.48,0.08),wood)
		for dy in [-0.7,0,0.7]: box(r,Vector3(sx,1.75+dy,2.84),Vector3(1.48,0.07,0.08),wood)
		box(r,Vector3(sx,1.00,2.86),Vector3(1.65,0.10,0.35),snow)
	box(r,Vector3(0,1.27,2.76),Vector3(1.22,2.16,0.15),wood)
	ball(r,Vector3(0.39,1.25,2.88),Vector3(0.045,0.045,0.035),mats.trim)
	for i in range(3): box(r,Vector3(0,0.15-i*0.12,3.05+i*0.25),Vector3(2.0+i*0.3,0.2,0.42),wood)
	box(r,Vector3(-2.1,4.7,-1.4),Vector3(0.8,2.05,0.8),stone)
	box(r,Vector3(-2.1,5.76,-1.4),Vector3(1.0,0.18,1.0),snow)
	for i in range(15):
		var ix=-f.w*0.48+i*f.w*0.065
		limb(r,Vector3(ix,f.h-absf(ix)*0.25-0.12,3.48),Vector3(ix,f.h-absf(ix)*0.25-0.32-rng.randf()*0.28,3.48),0.025,mats.white,0.004)
	merge_static(r)
	return r

func cave_deck_mesh(f: Dictionary, base: float, route: SkiTrack, top_offset: float, bottom_offset: float) -> ArrayMesh:
	var st=SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rows=60
	var cols=10
	var top=[]
	var bottom=[]
	for i in range(rows+1):
		var lx=-f.w*0.5+f.w*i/rows
		for j in range(cols+1):
			var z=-5.8+10.2*j/cols
			var deck=route.cave_roof(f.x+lx,f)
			var y=deck.y-base-maxf(0,absf(z)-1.0)*0.035
			top.append(Vector3(lx,y+top_offset,z))
			bottom.append(Vector3(lx,y+bottom_offset,z))
	for i in range(rows):
		for j in range(cols):
			var a=i*(cols+1)+j
			for idx in [a,a+cols+1,a+1,a+1,a+cols+1,a+cols+2]: st.add_vertex(top[idx])
			for idx in [a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1]: st.add_vertex(bottom[idx])
	st.set_smooth_group(-1)
	for i in range(rows):
		for side in [0,cols]:
			var a=i*(cols+1)+side
			var b=(i+1)*(cols+1)+side
			for p in [top[a],top[b],bottom[a],top[b],bottom[b],bottom[a]]: st.add_vertex(p)
	for end in [0,rows]:
		for j in range(cols):
			var a=end*(cols+1)+j
			for p in [top[a],bottom[a],top[a+1],top[a+1],bottom[a],bottom[a+1]]: st.add_vertex(p)
	st.generate_normals()
	return st.commit()

func cave(f: Dictionary, base: float, route: SkiTrack) -> Node3D:
	var r=Node3D.new()
	r.position=Vector3(f.x,base,0)
	# Rendering and gameplay use the same continuous roof profile.
	mesh(r,cave_deck_mesh(f,base,route,-0.15,-1.6),Vector3.ZERO,stone)
	mesh(r,cave_deck_mesh(f,base,route,0.0,-0.18),Vector3.ZERO,snow)
	for i in range(13):
		var lx=-f.w*0.5+i*f.w/12
		var dy=route.ground(f.x+lx)-base
		# The front wall is cut away to keep the ski route visible.
		mesh(r,rock(Vector3(2.3,4.0,1.9),i+131),Vector3(lx,2.0+dy,-5.3),stone)
	for sx in [-f.w*0.5,f.w*0.5]:
		for z in [-3.9,3.9]:
			mesh(r,rock(Vector3(2.0,3.6,1.4),int(sx*9+z*7)),Vector3(sx,2.8+route.ground(f.x+sx)-base,z),stone)
	for i in range(7):
		var lx=-f.w*0.4+i*f.w*0.13
		var dy=route.ground(f.x+lx)-base
		var ceiling=route.cave_roof(f.x+lx,f).y-base-1.6
		limb(r,Vector3(lx,ceiling,2.4),Vector3(lx+0.15,ceiling-0.5-rng.randf()*0.4,2.4),0.14,mats.white,0.01)
	for i in range(3):
		var lx=-10.0+i*10.0
		var dy=route.ground(f.x+lx)-base
		box(r,Vector3(lx,2.5+dy,-3.0),Vector3(0.32,0.48,0.28),mats.window)
		limb(r,Vector3(lx,2.1+dy,-3.0),Vector3(lx,3.4+dy,-3.0),0.055,wood)
		var lamp=OmniLight3D.new()
		lamp.position=Vector3(lx,2.6+dy,-1.7)
		lamp.light_color=Color("ffc782")
		lamp.light_energy=0.85
		lamp.omni_range=8.0
		r.add_child(lamp)
	merge_static(r)
	return r

func merge_static(root: Node3D) -> void:
	var groups: Dictionary={}
	var meshes: Array=[]
	_collect(root,Transform3D.IDENTITY,groups,meshes)
	for key in groups:
		var data=groups[key]
		var st=SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		for item in data.items:
			st.append_from(item.mesh,0,item.transform)
		var n=MeshInstance3D.new()
		n.mesh=st.commit()
		n.material_override=data.mat
		root.add_child(n)
	for n in meshes: n.free()

func _collect(n: Node3D, xf: Transform3D, groups: Dictionary, meshes: Array) -> void:
	for child in n.get_children():
		if not child is Node3D: continue
		var transform=xf*child.transform
		if child is MeshInstance3D and child.mesh:
			var key=child.material_override.get_instance_id() if child.material_override else 0
			if not groups.has(key): groups[key]={"mat":child.material_override,"items":[]}
			groups[key].items.append({"mesh":child.mesh,"transform":transform})
			meshes.append(child)
		else:
			_collect(child,transform,groups,meshes)
