extends Node3D

var track: SkiTrack
var run: SkiRun
var art: SkiArt
var world: SkiWorld
var hud: SkiHUD
var rider: Node3D
var companion: Node3D
var companion_kind = ""
var state = "menu"
var practice = false
var held = false
var just_pressed = false
var visual_time = 0.0
var popups: Array = []
var shake = 0.0
var flash = 0.0
var help_open = false
var debug_visible = false
var muted = false
var new_record = false
var records: Dictionary = {"best":0,"distance":0,"flips":0,"perfects":0,"runs":0}
var record_path = "user://records.cfg"
var history=SkiHistory.new()
var history_open=false
var history_page=0
var history_data: Dictionary={"entries":[],"total":0,"page":0}
var session_id=""
var session_started=0.0
var result_finalized=false
var checkpoint_clock=0.0
var closing=false
var passenger_nodes: Dictionary={}
var record_save_ok=true
var music: AudioStreamPlayer
var sounds: Dictionary = {}
var sfx: Array = []
var sfx_index = 0
var qa_mode = false
var qa_time = 0.0
var qa_stage = 0
var qa_capturing = false
var qa_report: Dictionary = {"screenshots":[],"events":{},"engine":"","release":false}
var qa_dir = ""
var qa_input_release = 0.0
var stop_after = 0.0
var qa_pause_x = 0.0
var qa_pause_elapsed = 0.0

func _ready() -> void:
	get_tree().auto_accept_quit=false
	var args=OS.get_cmdline_user_args()
	qa_mode="--qa" in args
	qa_report.engine=Engine.get_version_info().string
	qa_report.release=not OS.has_feature("editor")
	qa_dir=OS.get_environment("NORTHFALL_QA_DIR")
	if qa_dir=="": qa_dir=ProjectSettings.globalize_path("res://../QA/runtime")
	if qa_mode: history.directory=qa_dir.path_join("runs")
	track=SkiTrack.new()
	run=SkiRun.new()
	run.reset(track)
	art=SkiArt.new()
	world=SkiWorld.new()
	add_child(world)
	world.build(track,art)
	rider=art.skier()
	add_child(rider)
	var layer=CanvasLayer.new()
	layer.layer=10
	add_child(layer)
	hud=SkiHUD.new()
	hud.game=self
	layer.add_child(hud)
	load_records()
	setup_audio()
	if "--night" in args:
		world.night=1.0
		world.night_target=1.0
	if "--start" in args: start_run(false)
	if qa_mode:
		DirAccess.make_dir_recursive_absolute(qa_dir)
		Engine.max_fps=60
	world.update(run,0.016,false,0)
	update_rider(0.0)

func setup_audio() -> void:
	for name in ["jump","land","crash","boost","perfect","mount","finish","avalanche"]:
		sounds[name]=load("res://assets/%s.wav" % name)
	for i in range(8):
		var player=AudioStreamPlayer.new()
		player.volume_db=-13.0
		add_child(player)
		sfx.append(player)
	music=AudioStreamPlayer.new()
	music.stream=load("res://assets/alpine-ambient.wav")
	music.finished.connect(_restart_music)
	music.volume_db=-10.0
	add_child(music)
	if not muted: music.play()

func _restart_music() -> void:
	if not muted: music.play()

func sound(name: String) -> void:
	if muted or not sounds.has(name): return
	var player=sfx[sfx_index%sfx.size()]
	sfx_index+=1
	player.stream=sounds[name]
	player.pitch_scale=1.0+sin(visual_time*5)*0.025
	player.play()

func _physics_process(dt: float) -> void:
	if qa_mode: qa_control(dt)
	if qa_mode and qa_stage in [4,5,13,14,15,16]: return
	if state!="running" or help_open or history_open:
		just_pressed=false
		return
	var event_list=run.step(dt,just_pressed,held,track)
	just_pressed=false
	handle_events(event_list)
	checkpoint_clock+=dt
	if checkpoint_clock>=15:
		checkpoint_clock=0
		save_run("in_progress")

func _process(dt: float) -> void:
	visual_time+=dt
	shake=maxf(0.0,shake-dt*2.5)
	flash=maxf(0.0,flash-dt*3.0)
	for p in popups: p.life-=dt
	popups=popups.filter(func(p): return p.life>0)
	world.update(run,dt,state=="running" and not help_open and not history_open,shake)
	update_rider(dt)
	hud.queue_redraw()
	if qa_mode:
		qa_time+=dt
		qa_capture_step()

func update_rider(dt: float) -> void:
	if companion_kind!=run.mount:
		if is_instance_valid(companion): companion.queue_free()
		companion=null
		companion_kind=run.mount
		if run.mount!="":
			companion=art.animal(run.mount)
			rider.get_node("Spin").add_child(companion)
	var offset=0.0
	if run.mount=="penguin": offset=0.83
	if run.mount=="wolf": offset=0.89
	if run.mount=="mobile": offset=0.90
	if run.mount=="snowman": offset=1.48
	rider.position=Vector3(run.x,run.y+offset,0)
	var spin=rider.get_node("Spin")
	spin.rotation.z=run.angle
	var body=spin.get_node("Body")
	body.position.y=-1.13-(0.58 if run.mount=="mobile" else (0.47 if run.mount in ["wolf","snowman"] else 0.0))
	body.position.x=-0.20 if run.mount=="snowman" else 0.0
	body.get_node("Skis").visible=run.mount in ["","penguin"]
	body.rotation.z=sin(visual_time*29.0)*0.22 if run.stun>0 else sin(visual_time*3.0)*0.012
	if is_instance_valid(companion):
		companion.position=Vector3(0,-1.13-offset,0)
		if run.mount=="eagle": companion.position=Vector3(0,1.55,0)
		art.animate_animal(companion,run.mount,visual_time,held)
	for kind in passenger_nodes.keys():
		if not run.passengers.has(kind):
			passenger_nodes[kind].queue_free()
			passenger_nodes.erase(kind)
	var passenger_index=0
	for kind in run.passengers:
		if not passenger_nodes.has(kind):
			var model=art.animal(kind)
			spin.add_child(model)
			passenger_nodes[kind]=model
		var model=passenger_nodes[kind]
		model.scale=Vector3.ONE*({"penguin":0.8,"wolf":0.65,"snowman":0.6,"eagle":1.0}[kind])
		model.position=Vector3(-0.7-passenger_index*0.7,-1.13-offset+1.0+passenger_index*0.42,0.2)
		if kind=="eagle": model.position=Vector3(-0.3,1.75,0)
		art.animate_animal(model,kind,visual_time,false)
		passenger_index+=1
	var scarf=body.get_node("Scarf")
	for i in range(scarf.get_child_count()):
		var n=scarf.get_child(i)
		n.rotation.z=sin(visual_time*11.0-i*0.65)*0.12
		if i<7: n.position.y=1.81+i*0.015+sin(visual_time*10-i*0.55)*0.04*(i+1)
	var tuck=clampf(run.omega/8.5,0,1)
	for key in ["ArmL","ArmR"]:
		var arm=body.get_node(key)
		arm.rotation.z=lerpf(arm.rotation.z,1.75 if run.mount=="eagle" else -tuck*0.55,minf(1,dt*12))
		arm.get_node("Pole").visible=run.mount in ["","penguin"]
	rider.visible=run.invulnerable<=0 or int(visual_time*12)%3!=0

func start_run(training: bool) -> void:
	if session_id!="": save_run("restart")
	practice=training
	run=SkiRun.new()
	run.reset(track)
	run.training=training
	session_id=history.new_id()
	session_started=Time.get_unix_time_from_system()
	result_finalized=false
	checkpoint_clock=0
	state="running"
	held=false
	just_pressed=false
	new_record=false
	popups.clear()
	world.trail_points.clear()
	world.last_trail_x=-100.0
	world.trail_mesh.clear_surfaces()
	world.camera.position=Vector3.ZERO
	world.ensure_chunks(run.x)
	help_open=false
	history_open=false
	save_run("in_progress")
	sound("mount")

func popup(title: String, sub: String, color = Color("edbd7d")) -> void:
	popups=[{"title":title,"sub":sub,"life":1.8,"color":color}]

func handle_events(event_list: Array) -> void:
	var storm_warning=false
	var danger_warning=false
	for e in event_list:
		if qa_mode: qa_report.events[e.type]=int(qa_report.events.get(e.type,0))+1
		match e.type:
			"jump": sound("jump")
			"land":
				world.burst(Vector3(run.x,run.y,0))
				sound("land")
				shake=maxf(shake,minf(0.38,e.impact/35))
			"flip":
				var label={1:"后空翻",2:"双重后空翻",3:"三重后空翻"}.get(e.count,"%d 重后空翻" % e.count)
				popup(label,"+%.1f km/h   ·   连击 ×%d" % [e.gain*3.6,e.combo])
				sound("boost")
				flash=0.55
			"perfect":
				var title={"roof":"完美屋顶落点","rock":"完美岩石落点","cave":"完美洞顶落点"}[e.kind]
				if not popups.is_empty() and "后空翻" in popups[0].title: title+=" + 后空翻"
				popup(title,"+12.2 km/h   ·   精准落地奖励")
				world.burst(Vector3(run.x,run.y,0),true)
				sound("perfect")
				flash=1.0
			"mount":
				var desc={"penguin":"低阻滑行，轻巧快速翻转", "eagle":"按住空格上升，松开下降", "wolf":"高跳稳健，翻转略慢", "mobile":"重型翻转较慢，可以叠加动物", "snowman":"高跳与保护，无法后空翻"}
				popup(SkiRun.MOUNT_NAMES[e.kind]+"同行",desc[e.kind])
				sound("mount")
			"dismount": popup(e.text,"保持节奏，继续前行",Color("c4dce5"))
			"stack":
				popup(SkiRun.MOUNT_NAMES[e.kind]+"叠加上车","动物能力与雪地摩托共同生效")
				sound("mount")
			"stack_lost": popup(e.text,"离开车队："+SkiRun.MOUNT_NAMES[e.kind],Color("c4dce5"))
			"cabin":
				popup("木屋补给 · "+SkiRun.MOUNT_NAMES[e.kind],"随机载具已领取 · 继续滑行")
				sound("mount")
			"avalanche":
				storm_warning=true
				popup("雪崩预警","连续失误引发雪崩 · 加速拉开距离",Color("f0a58a"))
				sound("avalanche")
				shake=0.6
			"danger":
				danger_warning=true
				popup("远处传来雪崩轰鸣","已累计两次失误 · 再次失误将引发追击",Color("f0a58a"))
				sound("avalanche")
			"escaped": popup("甩掉雪崩","威胁降低 · 稳定落地保持安全",Color("b9e2d5"))
			"milestone":
				if not run.avalanche_active: popup("%d 米里程碑"%e.distance,"没有终点，继续创造距离纪录")
			"armor": popup(e.text,"护甲剩余 %d 层" % run.armor,Color("c4dce5"))
			"crash":
				popup(e.text,"连击中断 · 稳住，继续滑行",Color("e4a28d"))
				shake=0.9
				sound("crash")
			"over":
				state="over"
				held=false
				popups.clear()
				save_run("avalanche")
				sound("crash")
	if storm_warning and state=="running": popup("雪崩预警","连续失误引发雪崩 · 加速拉开距离",Color("f0a58a"))
	elif danger_warning and state=="running": popup("远处传来雪崩轰鸣","已累计两次失误 · 再次失误将引发追击",Color("f0a58a"))

func toggle_pause() -> void:
	if state=="running":
		state="paused"
		held=false
		just_pressed=false
	elif state=="paused":
		state="running"
		help_open=false

func action(id: String) -> void:
	match id:
		"start": start_run(false)
		"practice": start_run(true)
		"day": world.night_target=0.0
		"night": world.night_target=1.0
		"pause", "resume": toggle_pause()
		"restart": start_run(practice)
		"menu":
			save_run("menu")
			session_id=""
			state="menu"
			held=false
			run=SkiRun.new()
			run.reset(track)
			world.camera.position=Vector3.ZERO
			world.ensure_chunks(run.x)
		"help": help_open=true
		"close_help": help_open=false
		"history":
			history_open=true
			history_page=0
			history_data=history.list_page(0)
			held=false
		"close_history": history_open=false
		"history_next":
			history_data=history.list_page(history_page+1)
			history_page=history_data.page
		"history_prev":
			history_data=history.list_page(maxi(0,history_page-1))
			history_page=history_data.page
		"sound":
			muted=not muted
			if muted:
				music.stop()
				for player in sfx: player.stop()
			else: music.play()
			save_settings()
		"quality":
			world.set_quality(1-world.quality)
			save_settings()

func _input(event: InputEvent) -> void:
	if event is InputEventKey and not event.echo:
		var key=event.physical_keycode
		if history_open:
			if event.pressed and key in [KEY_ESCAPE,KEY_SPACE]: history_open=false
			return
		if key==KEY_SPACE:
			if help_open:
				if event.pressed: help_open=false
				return
			if event.pressed and state=="menu":
				start_run(false)
				return
			if event.pressed and state=="over":
				start_run(practice)
				return
			if state=="running":
				if event.pressed and not held: just_pressed=true
				held=event.pressed
		if not event.pressed: return
		match key:
			KEY_P,KEY_ESCAPE:
				if help_open: help_open=false
				else: toggle_pause()
			KEY_R: start_run(practice)
			KEY_N: world.night_target=1.0-world.night_target
			KEY_M: action("sound")
			KEY_Q: action("quality")
			KEY_H:
				help_open=not help_open
				held=false
			KEY_F:
				var mode=DisplayServer.window_get_mode()
				DisplayServer.window_set_mode(DisplayServer.WINDOW_MODE_WINDOWED if mode==DisplayServer.WINDOW_MODE_FULLSCREEN else DisplayServer.WINDOW_MODE_FULLSCREEN)
			KEY_F3: debug_visible=not debug_visible
	if event is InputEventMouseButton and event.button_index==MOUSE_BUTTON_LEFT:
		pointer_input(event.position,event.pressed)
	if event is InputEventScreenTouch:
		pointer_input(event.position,event.pressed)

func pointer_input(position: Vector2, pressed: bool) -> void:
	if pressed:
		var id=hud.hit_action(position)
		if id!="":
			action(id)
			return
	if state=="running" and not help_open and not history_open:
		if pressed and not held: just_pressed=true
		held=pressed

func _notification(what: int) -> void:
	if what==NOTIFICATION_WM_CLOSE_REQUEST:
		close_game()
	if what==NOTIFICATION_WM_WINDOW_FOCUS_OUT and state=="running" and not qa_mode:
		state="paused"
		held=false
		just_pressed=false

func close_game() -> void:
	if closing: return
	closing=true
	save_run("quit")
	state="paused"
	if is_instance_valid(music): music.stop()
	for player in sfx: player.stop()
	await get_tree().create_timer(0.2).timeout
	get_tree().quit()

func _exit_tree() -> void:
	if is_instance_valid(music):
		music.stop()
		music.stream=null
	for player in sfx:
		if is_instance_valid(player):
			player.stop()
			player.stream=null

func best_score() -> int:
	return int(records.get("best",0))

func load_records() -> void:
	if qa_mode: return
	var cfg=ConfigFile.new()
	if cfg.load(record_path)!=OK: return
	for key in records:
		var value=cfg.get_value("records",key,0)
		if typeof(value)==TYPE_INT and value>=0 and value<=100000000: records[key]=value
	var value=cfg.get_value("settings","muted",false)
	muted=value if typeof(value)==TYPE_BOOL else false
	var q=cfg.get_value("settings","quality",1)
	world.set_quality(q if typeof(q)==TYPE_INT and q in [0,1] else 1)

func save_settings() -> void:
	if qa_mode: return
	var cfg=ConfigFile.new()
	for key in records: cfg.set_value("records",key,records[key])
	cfg.set_value("settings","muted",muted)
	cfg.set_value("settings","quality",world.quality)
	var temp_path=record_path+".tmp"
	if cfg.save(temp_path)==OK:
		DirAccess.rename_absolute(ProjectSettings.globalize_path(temp_path),ProjectSettings.globalize_path(record_path))

func store_result() -> void:
	save_run("avalanche")

func save_run(status: String) -> void:
	if session_id=="" or (result_finalized and status=="in_progress"): return
	if result_finalized: return
	var entry={"id":session_id,"timestamp":session_started,"distance":maxf(0,run.x-8),"duration":run.elapsed,"score":run.score(),"training":practice,"night":world.night_target>0.5,"status":status,"flips":run.flips,"perfects":run.perfects,"collisions":run.crashed,"avalanches":run.storms,"cabins":run.cabin_count,"mounts":run.mounts_used.keys()}
	if not history.write(session_id,entry):
		record_save_ok=false
		popup("记录保存失败","请检查存档目录是否可写",Color("efb49b"))
		return
	record_save_ok=true
	if status!="in_progress":
		result_finalized=true
		if not practice:
			new_record=run.score()>best_score()
			records.best=maxi(best_score(),run.score())
			records.distance=maxi(int(records.distance),int(run.x-8))
			records.flips=int(records.flips)+run.flips
			records.perfects=int(records.perfects)+run.perfects
			records.runs=int(records.runs)+1
			save_settings()

func qa_key(key: Key, pressed: bool) -> void:
	var event=InputEventKey.new()
	event.physical_keycode=key
	event.pressed=pressed
	Input.parse_input_event(event)

func qa_control(dt: float) -> void:
	if state!="running": return
	if qa_stage in [1,2]:
		if run.grounded and run.elapsed>0.5 and run.elapsed<5.0:
			qa_key(KEY_SPACE,true)
			qa_input_release=run.elapsed+0.85
		elif held and run.elapsed>=qa_input_release:
			qa_key(KEY_SPACE,false)
	if qa_stage==7:
		run.avalanche_x=run.x-15.0

func qa_pose(x: float, mount_kind = "", height = 0.0) -> void:
	run=SkiRun.new()
	run.x=x
	run.reset(track)
	run.y+=height
	run.grounded=height<=0.0
	run.avalanche_x=x-100.0
	run.milestone=(floor((x-8)/1000)+1)*1000
	if mount_kind!="": run.equip(mount_kind)
	state="running"
	held=false
	just_pressed=false
	world.camera.position=Vector3.ZERO
	world.ensure_chunks(x)
	world.update(run,0.016,false,0)
	update_rider(0.0)
	popups.clear()

func qa_capture_step() -> void:
	if qa_capturing: return
	var times=[1.2,3.0,4.8,5.8,7.8,9.8,10.4,12.4,14.4,15.8,17.4,19.4,20.9,22.9,24.5,26.0,27.5,29.0,30.4]
	if qa_stage>=times.size() or qa_time<times[qa_stage]: return
	qa_capturing=true
	await RenderingServer.frame_post_draw
	var names=["01-menu","02-jump","03-flip","04-cabin","05-snowman","06-stacked-mobile","07-avalanche-warning","08-avalanche-chase","09-endless-10km","10-pause","11-help","12-results","13-history","14-cave-night","15-cave-roof","16-rock-day","17-rock-night","18-eagle-up","19-eagle-down"]
	var path=qa_dir.path_join(names[qa_stage]+".png")
	get_viewport().get_texture().get_image().save_png(path)
	qa_report.screenshots.append(path)
	match qa_stage:
		0:
			qa_key(KEY_SPACE,true)
			qa_key(KEY_SPACE,false)
		1: qa_report["keyboard_start"]=state=="running" and run.elapsed>0.5
		2: qa_pose(94.0)
		3:
			qa_report["cabin_reward"]=run.cabin_count>0
			qa_pose(675.0,"snowman")
		4:
			qa_pose(850.0,"mobile")
			run.equip("penguin"); run.equip("wolf"); run.equip("eagle"); run.equip("snowman")
		5:
			qa_report["stacked_animals"]=run.mount=="mobile" and run.passengers.size()==4
			qa_pose(1300.0)
			for i in range(3):
				run.invulnerable=0
				run.crash("test",track)
			handle_events(run.events)
		6:
			qa_report["mistakes_trigger_warning"]=run.avalanche_active and run.warning_time>0
			qa_pose(1300.0,"mobile")
			run.avalanche_active=true; run.warning_time=0; run.avalanche_x=run.x-15
		7:
			qa_pose(10050.0,"mobile")
		8:
			qa_report["endless_beyond_10km"]=run.x>10000 and not run.ended and not track.next_feature(run.x).is_empty()
			qa_key(KEY_P,true); qa_key(KEY_P,false)
			qa_pause_x=run.x; qa_pause_elapsed=run.elapsed
		9:
			qa_report["pause_freezes_simulation"]=state=="paused" and run.x==qa_pause_x and run.elapsed==qa_pause_elapsed
			qa_key(KEY_H,true); qa_key(KEY_H,false)
		10:
			qa_report["keyboard_help"]=help_open
			help_open=false
			state="over"
			run.ended=true
			save_run("avalanche")
		11:
			start_run(false); run.x=1940; run.elapsed=83
			start_run(true); run.x=850; run.elapsed=45
			save_run("menu"); session_id=""; state="menu"
			action("history")
		12:
			qa_report["history_records"]=history_data.total>=3 and not history_data.entries.is_empty()
			history_open=false
			qa_pose(282,"penguin")
			world.night=1; world.night_target=1
		13:
			world.night=0; world.night_target=0
			qa_pose(282,"snowman",6.8)
			run.grounded=true; run.last_surface="cave"
		14:
			qa_report["cave_roof_support"]=track.surface(run.x,{},run.y).kind=="cave" and run.grounded
			qa_pose(42)
		15:
			var cue=world.obstacle_cues.get("rock_0",{})
			qa_report["obstacle_identity"]=not cue.is_empty() and is_instance_valid(cue.node) and cue.node.visible and track.surface(57).kind=="rock"
			world.night=1; world.night_target=1
		16:
			world.night=0; world.night_target=0
			qa_pose(160,"eagle",3.0)
			held=true
		17:
			qa_report["eagle_hold_lifts"]=run.vy>0 and run.y-track.ground(run.x)>6
			held=false
		18:
			qa_report["eagle_release_descends"]=run.vy<0
			qa_report["ok"]=true
			for key in ["keyboard_start","cabin_reward","stacked_animals","mistakes_trigger_warning","endless_beyond_10km","pause_freezes_simulation","keyboard_help","history_records","cave_roof_support","eagle_hold_lifts","eagle_release_descends","obstacle_identity"]:
				if not qa_report.get(key,false): qa_report["ok"]=false
			qa_report["fps"]=Engine.get_frames_per_second()
			qa_report["renderer"]=RenderingServer.get_video_adapter_name()
			start_run(false); run.x=777; run.elapsed=20
			qa_report["closing_record_id"]=session_id
			var f=FileAccess.open(qa_dir.path_join("smoke.json"),FileAccess.WRITE)
			f.store_string(JSON.stringify(qa_report,"\t")); f.close()
			print("NORTHFALL_RUNTIME_QA_OK "+qa_dir)
			close_game()
	qa_stage+=1
	qa_capturing=false
