class_name SkiWorld
extends Node3D

var art: SkiArt
var track: SkiTrack
var chunks: Dictionary = {}
var pickup_nodes: Dictionary = {}
var obstacle_cues: Dictionary = {}
var camera: Camera3D
var sun: DirectionalLight3D
var environment: Environment
var panorama: MeshInstance3D
var weather: CPUParticles3D
var spray: CPUParticles3D
var avalanche: Node3D
var avalanche_spray: CPUParticles3D
var night = 0.0
var night_target = 0.0
var clock_time = 0.0
var trail_mesh: ImmediateMesh
var trail_node: MeshInstance3D
var trail_points: Array = []
var last_trail_x = -100.0
var quality = 1
var tree_mat: StandardMaterial3D
var cloud_mat: StandardMaterial3D

func build(source: SkiTrack, factory: SkiArt) -> void:
	track=source
	art=factory
	var we=WorldEnvironment.new()
	environment=Environment.new()
	environment.background_mode=Environment.BG_COLOR
	environment.background_color=Color("8ea9bd")
	environment.ambient_light_source=Environment.AMBIENT_SOURCE_COLOR
	environment.ambient_light_color=Color("b5d0e0")
	environment.ambient_light_energy=0.46
	environment.tonemap_mode=Environment.TONE_MAPPER_FILMIC
	environment.tonemap_exposure=0.92
	environment.fog_enabled=true
	environment.fog_light_color=Color("aec5d4")
	environment.fog_light_energy=0.5
	environment.fog_density=0.0018
	we.environment=environment
	add_child(we)
	sun=DirectionalLight3D.new()
	sun.rotation_degrees=Vector3(-43,-28,-35)
	sun.light_color=Color("ffdfb1")
	sun.light_energy=0.95
	sun.shadow_enabled=true
	sun.directional_shadow_max_distance=95.0
	add_child(sun)
	camera=Camera3D.new()
	camera.projection=Camera3D.PROJECTION_ORTHOGONAL
	camera.size=25.0
	camera.near=0.1
	camera.far=260.0
	add_child(camera)
	camera.current=true
	var bg=QuadMesh.new()
	bg.size=Vector2(118,39.33)
	var bgmat=ShaderMaterial.new()
	bgmat.shader=load("res://shaders/panorama.gdshader")
	bgmat.set_shader_parameter("panorama",load("res://assets/alpine-panorama.png"))
	panorama=art.mesh(self,bg,Vector3(20,13,-95),bgmat)
	panorama.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	tree_mat=StandardMaterial3D.new()
	tree_mat.albedo_texture=load("res://assets/alpine-spruce.png")
	tree_mat.transparency=BaseMaterial3D.TRANSPARENCY_ALPHA_SCISSOR
	tree_mat.alpha_scissor_threshold=0.36
	tree_mat.texture_filter=BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	tree_mat.roughness=0.94
	tree_mat.cull_mode=BaseMaterial3D.CULL_DISABLED
	for i in range(3):
		var tree=QuadMesh.new()
		tree.size=Vector2(5.33,8.0)
		tree.center_offset=Vector3(0,3.75,0)
		art.tree_meshes.append(tree)
	cloud_mat=StandardMaterial3D.new()
	cloud_mat.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
	cloud_mat.transparency=BaseMaterial3D.TRANSPARENCY_ALPHA
	cloud_mat.albedo_texture=load("res://assets/cloud.png")
	cloud_mat.albedo_color=Color(1,1,1,0.46)
	cloud_mat.billboard_mode=BaseMaterial3D.BILLBOARD_ENABLED
	cloud_mat.no_depth_test=false
	cloud_mat.disable_fog=true
	weather=particles(200,4.0,0.025)
	weather.emission_shape=CPUParticles3D.EMISSION_SHAPE_BOX
	weather.emission_box_extents=Vector3(33,15,12)
	weather.direction=Vector3(-0.25,-1,0)
	weather.initial_velocity_min=0.8
	weather.initial_velocity_max=2.1
	weather.gravity=Vector3(-0.15,-0.10,0)
	weather.color=Color(0.94,0.98,1.0,0.58)
	add_child(weather)
	spray=particles(70,0.65,0.035)
	spray.emission_shape=CPUParticles3D.EMISSION_SHAPE_SPHERE
	spray.emission_sphere_radius=0.22
	spray.direction=Vector3(-1,0.8,0)
	spray.spread=32
	spray.initial_velocity_min=1.1
	spray.initial_velocity_max=3.9
	spray.gravity=Vector3(0,-4.0,0)
	add_child(spray)
	trail_mesh=ImmediateMesh.new()
	trail_node=MeshInstance3D.new()
	trail_node.mesh=trail_mesh
	trail_node.material_override=art.mats.track
	trail_node.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(trail_node)
	avalanche=Node3D.new()
	add_child(avalanche)
	var avalanche_material=ShaderMaterial.new()
	avalanche_material.shader=load("res://shaders/avalanche.gdshader")
	var random=RandomNumberGenerator.new()
	random.seed=84
	for i in range(14):
		var p=Vector3(random.randf_range(-15,3),random.randf_range(0.5,6.0),random.randf_range(-5,5))
		var n=art.mesh(avalanche,art.rock(Vector3(3.8,3.0,3.5),i+30),p,avalanche_material)
		n.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	avalanche_spray=particles(90,1.5,0.45)
	avalanche_spray.emission_shape=CPUParticles3D.EMISSION_SHAPE_BOX
	avalanche_spray.emission_box_extents=Vector3(6,4,3)
	avalanche_spray.direction=Vector3(1,0.6,0)
	avalanche_spray.gravity=Vector3(0,-0.2,0)
	avalanche_spray.initial_velocity_min=2
	avalanche_spray.initial_velocity_max=6
	avalanche_spray.scale_amount_min=0.5
	avalanche_spray.scale_amount_max=3.0
	avalanche_spray.color=Color(0.9,0.95,1,0.50)
	avalanche_spray.emitting=false
	add_child(avalanche_spray)
	ensure_chunks(8.0)

func particles(amount: int, life: float, radius: float) -> CPUParticles3D:
	var p=CPUParticles3D.new()
	p.amount=amount
	p.lifetime=life
	p.local_coords=false
	var m=QuadMesh.new()
	m.size=Vector2.ONE*radius*2.0
	if not art.mats.has("particle"):
		var pm=StandardMaterial3D.new()
		pm.shading_mode=BaseMaterial3D.SHADING_MODE_UNSHADED
		pm.transparency=BaseMaterial3D.TRANSPARENCY_ALPHA
		pm.albedo_texture=load("res://assets/soft-particle.png")
		pm.vertex_color_use_as_albedo=true
		pm.billboard_mode=BaseMaterial3D.BILLBOARD_ENABLED
		art.mats["particle"]=pm
	m.material=art.mats.particle
	p.mesh=m
	p.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var fade=Gradient.new()
	fade.set_color(0,Color(1,1,1,0.8))
	fade.set_color(1,Color(1,1,1,0))
	p.color_ramp=fade
	return p

func terrain_mesh(start: float) -> ArrayMesh:
	var st=SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var rows=80
	var cols=24
	var positions: Array=[]
	for i in range(rows+1):
		var x=start+i
		for j in range(cols+1):
			var z=-26.0+j*2.0
			var ripple=sin(z*0.35+x*0.045)*minf(absf(z)*0.065,1.3)+sin(z*0.81+x*0.12)*minf(absf(z)*0.012,0.15)
			positions.append(Vector3(x,track.ground(x)+ripple,z))
	for i in range(rows):
		for j in range(cols):
			var a=i*(cols+1)+j
			for idx in [a,a+cols+1,a+1,a+1,a+cols+1,a+cols+2]:
				var p=positions[idx]
				st.set_uv(Vector2(p.x*0.1,p.z*0.1))
				st.add_vertex(p)
	# Close the foreground snowbank so the mountain never reads as a floating strip.
	st.set_smooth_group(-1)
	for i in range(rows):
		var a=positions[i*(cols+1)+cols]
		var b=positions[(i+1)*(cols+1)+cols]
		for p in [a,b,a-Vector3(0,32,0),b,b-Vector3(0,32,0),a-Vector3(0,32,0)]:
			st.set_uv(Vector2(p.x*0.1,p.y*0.1))
			st.add_vertex(p)
	st.generate_normals()
	return st.commit()

func ensure_chunks(x: float) -> void:
	track.ensure_range(x)
	var current=int(floor(x/80.0))
	for i in range(current-1,current+4):
		if not chunks.has(i):
			make_chunk(i)
	for i in chunks.keys():
		if i < current-2 or i > current+4:
			chunks[i].queue_free()
			chunks.erase(i)
	for key in pickup_nodes.keys():
		if not is_instance_valid(pickup_nodes[key].node): pickup_nodes.erase(key)
	for key in obstacle_cues.keys():
		if not is_instance_valid(obstacle_cues[key].node): obstacle_cues.erase(key)

func make_obstacle_cue(parent: Node3D, f: Dictionary, rock_mesh: Mesh) -> void:
	var cue=Node3D.new()
	cue.name="ObstacleCue_"+f.id
	cue.position=Vector3(f.x,track.ground(f.x),0)
	parent.add_child(cue)
	var outline=art.mesh(cue,rock_mesh,Vector3.ZERO,art.obstacle_outline)
	outline.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var pin=art.box(cue,Vector3(0,f.h+1.2,2.1),Vector3(0.68,0.68,0.10),art.mats.hazard,Vector3(0,0,PI/4))
	pin.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	var symbol=Label3D.new()
	symbol.font=load("res://assets/NotoSansSC.ttf")
	symbol.text="!"
	symbol.font_size=58
	symbol.pixel_size=0.012
	symbol.modulate=Color("142735")
	symbol.outline_size=0
	symbol.position=Vector3(0,f.h+1.2,2.18)
	symbol.no_depth_test=true
	cue.add_child(symbol)
	var label=Label3D.new()
	label.font=symbol.font
	label.text="障碍岩石"
	label.font_size=30
	label.pixel_size=0.016
	label.modulate=Color("ffbc67")
	label.outline_modulate=Color("142735")
	label.outline_size=9
	label.position=Vector3(0,f.h+2.12,2.2)
	label.no_depth_test=true
	cue.add_child(label)
	obstacle_cues[f.id]={"node":cue,"x":f.x}

func make_chunk(index: int) -> void:
	var r=Node3D.new()
	add_child(r)
	chunks[index]=r
	var start=index*80.0
	art.mesh(r,terrain_mesh(start),Vector3.ZERO,art.snow)
	var random=RandomNumberGenerator.new()
	random.seed=98723+index*197
	for variant in range(3):
		var mm=MultiMesh.new()
		mm.transform_format=MultiMesh.TRANSFORM_3D
		mm.mesh=art.tree_meshes[variant]
		mm.instance_count=13
		for j in range(mm.instance_count):
			var x=start+random.randf()*80
			var z=random.randf_range(-24,-5)
			if j==0 and variant==0: z=12.0
			var factor=random.randf_range(0.54,1.35)
			var basis=Basis(Vector3.UP,random.randf_range(-0.16,0.16)).scaled(Vector3(factor*random.randf_range(0.85,1.1),factor,factor))
			var y=track.ground(x)+sin(z*0.35+x*0.045)*minf(absf(z)*0.065,1.3)
			mm.set_instance_transform(j,Transform3D(basis,Vector3(x,y,z)))
		var inst=MultiMeshInstance3D.new()
		inst.multimesh=mm
		inst.material_override=tree_mat
		r.add_child(inst)
	for j in range(5):
		var x=start+random.randf()*80
		var z=random.randf_range(-26,-17)
		var radius=Vector3(random.randf_range(1,2.7),random.randf_range(0.8,2.3),random.randf_range(1,2.0))
		var overlaps_obstacle=false
		for f in track.features:
			if f.kind=="rock" and absf(x-f.x)<8: overlaps_obstacle=true
		if not overlaps_obstacle: art.mesh(r,art.rock(radius,index*20+j),Vector3(x,track.ground(x)+radius.y*0.15,z),art.scenery_stone)
	for f in track.features:
		if f.x < start or f.x >= start+80: continue
		var base=track.ground(f.x)
		match f.kind:
			"roof":
				var cabin=art.cabin(f,base)
				r.add_child(cabin)
				var sign=Label3D.new()
				sign.font=load("res://assets/NotoSansSC.ttf")
				sign.text="随机载具补给"
				sign.font_size=32
				sign.pixel_size=0.018
				sign.position=Vector3(f.x,base+3.05,3.0)
				sign.modulate=Color("ffe2a6")
				sign.outline_size=8
				r.add_child(sign)
				var smoke=particles(12,3.8,0.16)
				smoke.position=Vector3(f.x-2.1,base+5.9,-1.4)
				smoke.direction=Vector3(-0.4,1,0)
				smoke.gravity=Vector3(-0.06,0.05,0)
				smoke.initial_velocity_min=0.4
				smoke.initial_velocity_max=0.8
				smoke.scale_amount_min=0.6
				smoke.scale_amount_max=1.7
				smoke.color=Color(0.73,0.81,0.85,0.45)
				r.add_child(smoke)
			"rock":
				# The crown has the same height profile as the collision surface.
				var rock_mesh=art.rock(Vector3(f.w*0.5,f.h,f.w*0.4),int(f.x))
				art.mesh(r,rock_mesh,Vector3(f.x,base,0),art.route_stone)
				make_obstacle_cue(r,f,rock_mesh)
				# Warning stakes belong exclusively to collidable route rocks.
				for side in [-1,1]:
					var px=f.x-f.w*0.5-1.2
					var py=track.ground(px)
					art.limb(r,Vector3(px,py,side*2.2),Vector3(px,py+1.35,side*2.2),0.055,art.mats.black)
					for band in range(3): art.box(r,Vector3(px,py+0.70+band*0.23,side*2.2),Vector3(0.15,0.12,0.15),art.mats.hazard)
			"cave": r.add_child(art.cave(f,base,track))
	for p in track.pickups:
		if p.x < start or p.x >= start+80: continue
		var holder=Node3D.new()
		holder.position=Vector3(p.x,track.ground(p.x)+p.h,0)
		r.add_child(holder)
		var model=art.animal(p.kind)
		holder.add_child(model)
		var ring=TorusMesh.new()
		ring.inner_radius=0.96
		ring.outer_radius=1.0
		ring.rings=40
		ring.ring_segments=6
		var aura=art.mesh(holder,ring,Vector3(0,0.8,0),art.mats.glow,Vector3(PI/2,0,0))
		aura.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		var label=Label3D.new()
		label.font=load("res://assets/NotoSansSC.ttf")
		label.text=SkiRun.MOUNT_NAMES[p.kind]
		label.font_size=36
		label.pixel_size=0.018
		label.modulate=Color("ffe2ac")
		label.outline_modulate=Color("1b3245")
		label.outline_size=10
		label.billboard=BaseMaterial3D.BILLBOARD_ENABLED
		label.position=Vector3(0,2.1,0)
		holder.add_child(label)
		pickup_nodes[p.id]={"node":holder,"model":model,"kind":p.kind,"base":holder.position.y,"label":label}
	for j in range(2):
		var quad=QuadMesh.new()
		quad.size=Vector2(22+random.randf()*13,5+random.randf()*3)
		var x=start+random.randf()*80
		var cloud=art.mesh(r,quad,Vector3(x,track.ground(x)+18+random.randf()*5,-32),cloud_mat)
		cloud.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# Warm timber trail marker, also useful for judging depth and speed.
	var sx=start+22.0
	var sy=track.ground(sx)
	art.limb(r,Vector3(sx,sy,-3),Vector3(sx,sy+2.3,-3),0.07,art.wood)
	art.box(r,Vector3(sx+0.05,sy+1.9,-3),Vector3(1.1,0.35,0.15),art.mats.navy)
	art.box(r,Vector3(sx+0.35,sy+1.9,-2.90),Vector3(0.16,0.10,0.03),art.mats.trim,Vector3(0,0,-0.45))

func update(run: SkiRun, dt: float, moving: bool, shake: float) -> void:
	clock_time+=dt
	night=move_toward(night,night_target,dt*0.7)
	var cave=track.cave_at(run.x)
	var in_tunnel=not cave.is_empty() and run.y<track.cave_roof(run.x,cave).y-0.6
	var cave_dark=0.48 if in_tunnel else 0.0
	sun.light_energy=lerpf(0.95,0.43,night)*(1.0-cave_dark)
	sun.light_color=Color("ffdfb1").lerp(Color("acc9ed"),night)
	environment.ambient_light_color=Color("bad4e1").lerp(Color("7b9cb7"),night)
	environment.ambient_light_energy=lerpf(0.46,0.40,night)*(1.0-cave_dark*0.55)
	environment.fog_light_color=Color("aec5d4").lerp(Color("273b52"),night)
	var camera_x=run.x+9.0+minf(2.0,(run.speed-18)*0.08)
	var camera_y=track.ground(run.x)+8.4+clampf((run.y-track.ground(run.x))*0.38,0,5.2)
	var target=Vector3(camera_x,camera_y+2.8,40)
	if camera.position.length_squared()<0.1: camera.position=target
	camera.position=camera.position.lerp(target,1.0-exp(-dt*4.8))
	camera.look_at(camera.position+Vector3(0,-3.2,-40),Vector3.UP)
	camera.size=lerpf(camera.size,25.0+clampf((run.speed-20)*0.14,0,2.2),1-exp(-dt*2.0))
	if shake>0:
		camera.h_offset=sin(clock_time*73)*shake*0.18
		camera.v_offset=cos(clock_time*61)*shake*0.12
	else:
		camera.h_offset=0
		camera.v_offset=0
	panorama.position=Vector3(camera.position.x,track.ground(run.x)+0.4,-95)
	panorama.material_override.set_shader_parameter("night",night)
	panorama.material_override.set_shader_parameter("shift",sin(run.x*0.00013)*0.10)
	weather.position=Vector3(run.x+7,run.y+8,0)
	weather.emitting=not in_tunnel
	spray.position=Vector3(run.x-0.8,run.y+0.16,0)
	spray.emitting=run.grounded and moving
	spray.initial_velocity_max=3.0+run.speed*0.06
	avalanche.position=Vector3(run.avalanche_x,track.ground(run.avalanche_x)+0.4,0)
	avalanche.visible=run.avalanche_active and not run.training
	avalanche_spray.emitting=avalanche.visible
	avalanche_spray.position=avalanche.position+Vector3(0,4,0)
	for i in range(avalanche.get_child_count()):
		avalanche.get_child(i).rotation.z=clock_time*(0.12+i*0.012)
	for id in pickup_nodes:
		var p=pickup_nodes[id]
		if not is_instance_valid(p.node): continue
		p.node.visible=not run.collected.has(id)
		p.node.position.y=p.base+sin(clock_time*2.0+p.node.position.x)*0.16
		p.label.visible=absf(run.x-p.node.position.x)<45
		art.animate_animal(p.model,p.kind,clock_time,false)
	for id in obstacle_cues:
		var cue=obstacle_cues[id]
		if is_instance_valid(cue.node): cue.node.visible=absf(cue.x-run.x)<64 and cue.x>run.x-5 and not run.ignored.has(id)
	if moving:
		ensure_chunks(run.x)
		if run.grounded and run.x-last_trail_x>0.48:
			if run.last_surface=="snow": trail_points.append(Vector3(run.x,run.y+0.028,0))
			last_trail_x=run.x
			while trail_points.size()>240: trail_points.pop_front()
			draw_trails()

func draw_trails() -> void:
	trail_mesh.clear_surfaces()
	if trail_points.size()<2: return
	trail_mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(1,trail_points.size()):
		var a=trail_points[i-1]
		var b=trail_points[i]
		if b.x-a.x>1.5: continue
		for side in [-1,1]:
			var offset=side*0.27
			for p in [a+Vector3(0,0,offset-0.025),b+Vector3(0,0,offset-0.025),a+Vector3(0,0,offset+0.025),a+Vector3(0,0,offset+0.025),b+Vector3(0,0,offset-0.025),b+Vector3(0,0,offset+0.025)]:
				trail_mesh.surface_set_normal(Vector3.UP)
				trail_mesh.surface_add_vertex(p)
	trail_mesh.surface_end()

func burst(pos: Vector3, perfect = false) -> void:
	var p=particles(34 if perfect else 20,0.65,0.04)
	p.one_shot=true
	p.explosiveness=1.0
	p.emission_shape=CPUParticles3D.EMISSION_SHAPE_SPHERE
	p.emission_sphere_radius=0.32
	p.direction=Vector3.UP
	p.spread=85
	p.gravity=Vector3(0,-9,0)
	p.initial_velocity_min=2.5
	p.initial_velocity_max=6.0 if perfect else 4.0
	p.position=pos+Vector3(0,0.15,0)
	p.color=Color("ffdf9c") if perfect else Color.WHITE
	add_child(p)
	p.emitting=true
	get_tree().create_timer(1.0).timeout.connect(p.queue_free)

func set_quality(level: int) -> void:
	quality=level
	sun.shadow_enabled=level>0
	get_viewport().msaa_3d=Viewport.MSAA_4X if level==1 else Viewport.MSAA_DISABLED
	weather.amount=200 if level==1 else 90
