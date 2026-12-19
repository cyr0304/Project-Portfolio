extends SceneTree

var checks=[]
var main: Node

func check(ok: bool,label: String) -> void:
	checks.append({"ok":ok,"test":label})
	print(("PASS " if ok else "FAIL ")+label)

func _initialize() -> void:
	call_deferred("run_checks")

func run_checks() -> void:
	main=load("res://main.tscn").instantiate()
	root.add_child(main)
	await process_frame
	await process_frame
	main.set_process(false)
	main.set_physics_process(false)
	main.music.stop()
	main.record_path=ProjectSettings.globalize_path("res://../QA/integration-records.cfg")
	main.records={"best":0,"distance":0,"flips":0,"perfects":0,"runs":0}
	main.history.directory=ProjectSettings.globalize_path("res://../QA/integration-history")
	var st=main.art.rock(Vector3.ONE,88)
	var arrays=st.surface_get_arrays(0)
	var top_n=0.0
	var count=0
	for i in range(arrays[Mesh.ARRAY_VERTEX].size()):
		if arrays[Mesh.ARRAY_VERTEX][i].y>0.95:
			top_n+=arrays[Mesh.ARRAY_NORMAL][i].y
			count+=1
	check(count>0 and top_n/count>0.85,"rock crown normals point upward for correct snow cover")
	var cave=main.track.cave_at(282)
	var deck_mesh=main.art.cave_deck_mesh(cave,main.track.ground(cave.x),main.track,0.0,-0.18)
	var deck_arrays=deck_mesh.surface_get_arrays(0)
	var deck_matches=true
	var samples=0
	for vertex in deck_arrays[Mesh.ARRAY_VERTEX]:
		if absf(vertex.z)<1.0:
			var expected=main.track.cave_roof(cave.x+vertex.x,cave).y-main.track.ground(cave.x)
			if absf(vertex.y-expected)<0.005: samples+=1
			elif absf(vertex.y-(expected-0.18))>0.005: deck_matches=false
	check(deck_matches and samples>100,"visible cave snow deck matches the ski support at the route depth")
	main.run.x=282; main.run.y=main.track.ground(282)
	main.world.update(main.run,0.016,false,0)
	var tunnel_dark=main.world.sun.light_energy
	var tunnel_snow=main.world.weather.emitting
	main.run.y=main.track.cave_roof(282,cave).y
	main.world.update(main.run,0.016,false,0)
	check(main.world.sun.light_energy>tunnel_dark and main.world.weather.emitting and not tunnel_snow,"cave lighting and snowfall distinguish the exposed roof from the tunnel")
	var cfg=ConfigFile.new()
	cfg.set_value("records","best",-99)
	cfg.set_value("records","distance","bad")
	cfg.set_value("records","flips",123)
	cfg.set_value("records","perfects",1000000000)
	cfg.set_value("records","runs",3)
	cfg.set_value("settings","quality",false)
	cfg.set_value("settings","muted","invalid")
	cfg.save(main.record_path)
	main.qa_mode=false
	main.load_records()
	check(main.records.best==0 and main.records.distance==0 and main.records.flips==123 and main.records.perfects==0,"invalid local record values are ignored without breaking valid fields")
	check(main.world.quality==1 and main.muted==false,"invalid settings fall back to playable defaults")
	main.records.best=4321
	main.records.distance=789
	main.save_settings()
	main.records.best=0; main.records.distance=0
	main.load_records()
	check(main.records.best==4321 and main.records.distance==789,"records survive an atomic write and reload")
	main.records.best=8765
	main.save_settings()
	main.records.best=0
	main.load_records()
	check(main.records.best==8765,"updating an existing Windows record replaces it successfully")
	main.start_run(false)
	main.run.crash("test",main.track)
	main.run.invulnerable=0
	main.run.events=[]
	main.run.crash("test",main.track)
	main.handle_events(main.run.events)
	check(main.popups.size()==1 and main.popups[0].title=="远处传来雪崩轰鸣","second-mistake warning remains visible after collision feedback")
	main.run.invulnerable=0
	main.run.events=[]
	main.run.crash("test",main.track)
	main.handle_events(main.run.events)
	check(main.run.avalanche_active and main.popups.size()==1 and main.popups[0].title=="雪崩预警","third mistake prioritizes the nearby avalanche warning")
	main.start_run(false)
	main._physics_process(1.0/120)
	main.toggle_pause()
	var x=main.run.x
	var t=main.run.elapsed
	var avalanche=main.run.avalanche_x
	for i in range(300): main._physics_process(1.0/120)
	check(main.run.x==x and main.run.elapsed==t and main.run.avalanche_x==avalanche,"pause freezes movement, clocks and avalanche together")
	main.toggle_pause()
	main.help_open=true
	main._physics_process(1.0)
	check(main.run.x==x and main.run.elapsed==t,"help overlay also suspends gameplay")
	main.help_open=false
	main.practice=true
	main.run.x=150; main.run.bonus_score=999999
	var best_before=main.best_score()
	main.handle_events([{"type":"over"}])
	check(main.best_score()==best_before,"training scores never overwrite the real best score")
	main.practice=false
	main.start_run(false)
	main.run.bonus_score=10000
	main.handle_events([{"type":"over"}])
	check(main.records.best==main.run.score(),"completed real runs persist their final score")
	var finished_id=main.session_id
	var total=main.history.list_page(0).total
	main.save_run("quit")
	check(main.history.list_page(0).total==total,"closing after a completed run does not create a duplicate record")
	main.start_run(false)
	main.run.x=1234.5; main.run.elapsed=50.0
	var checkpoint_id=main.session_id
	main.save_run("in_progress")
	var path=ProjectSettings.globalize_path(main.history.directory).path_join(checkpoint_id+".json")
	var saved=JSON.parse_string(FileAccess.get_file_as_string(path))
	check(is_equal_approx(saved.distance,1226.5) and saved.status=="in_progress","checkpoint stores the current distance in its own per-run file")
	main.action("restart")
	saved=JSON.parse_string(FileAccess.get_file_as_string(path))
	check(saved.status=="restart" and main.session_id!=checkpoint_id,"restart finalizes the old distance and starts a distinct new record")
	main.run.x=200; var menu_id=main.session_id; main.action("menu")
	var menu_path=ProjectSettings.globalize_path(main.history.directory).path_join(menu_id+".json")
	check(JSON.parse_string(FileAccess.get_file_as_string(menu_path)).status=="menu","returning to menu saves the run distance")
	main.start_run(false); main.run.x=555; var quit_id=main.session_id; main.save_run("quit")
	var quit_path=ProjectSettings.globalize_path(main.history.directory).path_join(quit_id+".json")
	check(JSON.parse_string(FileAccess.get_file_as_string(quit_path)).distance==547,"window-close save preserves the latest distance")
	check(not main.history.write("../../escape",{}) and not main.history.valid_entry({"distance":-1}),"history rejects unsafe identifiers and malformed entries")
	main.start_run(false); main.action("history"); var hx=main.run.x; main._physics_process(1)
	check(main.run.x==hx,"viewing history pauses gameplay and avalanche timers")
	main.history_open=false
	var file=FileAccess.open(ProjectSettings.globalize_path("res://../QA/integration-tests.json"),FileAccess.WRITE)
	var ok=checks.all(func(c): return c.ok)
	file.store_string(JSON.stringify({"ok":ok,"total":checks.size(),"checks":checks},"\t"))
	main.qa_mode=true
	main.free()
	await create_timer(0.3).timeout
	quit(0 if ok else 1)
