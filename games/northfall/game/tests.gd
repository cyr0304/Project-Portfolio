extends SceneTree

var checks: Array = []
var failures: Array = []
var track: SkiTrack

func check(ok: bool, label: String, details = {}) -> void:
	checks.append({"test":label,"ok":ok,"details":details})
	if not ok: failures.append(label)
	print(("PASS " if ok else "FAIL ")+label)

func fresh() -> SkiRun:
	var r=SkiRun.new()
	r.reset(track)
	return r

func landing_run(turns: int, combo = 0) -> SkiRun:
	var r=fresh()
	r.speed=20.0
	r.combo=combo
	r.combo_time=3.0
	r.airborne_rotation=turns*TAU
	r.angle=turns*TAU+atan(track.slope(r.x))
	r.grounded=false
	r.land(track.surface(r.x),12.0,track)
	return r

func _initialize() -> void:
	track=SkiTrack.new()
	var single=landing_run(1)
	var double=landing_run(2)
	var triple=landing_run(3)
	check(single.speed>20 and single.flips==1,"single flip awards speed only on landing")
	check(double.speed>single.speed and triple.speed>double.speed,"double and triple flips increase speed rewards",{"single":single.speed,"double":double.speed,"triple":triple.speed})
	var chain=landing_run(1,3)
	check(chain.speed>single.speed and chain.combo==4,"consecutive successful landings build combo")
	var bad=fresh()
	bad.combo=4; bad.combo_time=4; bad.angle=PI; bad.airborne_rotation=TAU
	bad.land(track.surface(bad.x),10.0,track)
	check(bad.combo==0 and bad.stun>0 and bad.flips==0,"bad landing cancels combo and grants no flip reward")
	var r=fresh()
	r.airborne_rotation=TAU; r.grounded=false; r.y+=10; r.angle=TAU
	r.step(1.0/120,false,false,track)
	check(r.flips==0 and r.bonus_score==0,"airborne rotation never grants premature score")
	var roof=track.surface(100)
	var roof_run=fresh()
	roof_run.x=100; roof_run.angle=atan(roof.slope)
	roof_run.land(roof,12,track)
	var score=roof_run.bonus_score
	roof_run.land(roof,12,track)
	check(roof_run.perfects==1 and roof_run.bonus_score==score,"roof perfect reward is granted once per object")
	var rock=track.surface(57)
	var rock_run=fresh()
	rock_run.x=57; rock_run.angle=atan(rock.slope)
	rock_run.land(rock,10,track)
	check(rock_run.perfects==1 and rock.kind=="rock","boulder crown is a real perfect-landing surface")
	var side=fresh()
	side.x=91.9; side.y=track.ground(side.x); side.angle=0
	for i in range(120): side.step(1.0/120,false,false,track)
	check(side.cabin_count==1 and side.crashed==0 and side.perfects==0,"low cabin entry grants a random ride without a wall collision")
	var expire=landing_run(1)
	expire.combo_time=0.01
	expire.step(0.02,false,false,track)
	check(expire.combo==0,"combo window expires while simulation runs")
	var cap=landing_run(7,7)
	cap.speed=40.9; cap.angle=atan(track.slope(cap.x)); cap.airborne_rotation=TAU*7
	cap.land(track.surface(cap.x),10,track)
	check(cap.speed<=SkiRun.TOP_SPEED,"stacked boosts respect the speed cap")
	var penguin=fresh(); penguin.equip("penguin")
	for i in range(120): penguin.step(1.0/120,false,false,track)
	check(penguin.speed>19 and penguin.mount_time<24,"penguin accelerates with a finite duration")
	var wolf=fresh(); wolf.equip("wolf")
	wolf.step(1.0/120,true,true,track)
	var normal=fresh(); normal.step(1.0/120,true,true,track)
	check(wolf.vy>normal.vy,"wolf jumps higher than an unmounted skier")
	var eagle=fresh(); eagle.equip("eagle"); eagle.grounded=false; eagle.y+=6
	for i in range(80): eagle.step(1.0/120,false,true,track)
	check(eagle.vy>0 and eagle.y-track.ground(eagle.x)>7,"holding space gives the eagle sustained lift")
	for i in range(48): eagle.step(1.0/120,false,false,track)
	check(eagle.vy<0,"releasing space switches eagle flight to descent")
	var mobile=fresh(); mobile.equip("mobile")
	mobile.crash("test",track)
	check(mobile.mount=="mobile" and mobile.armor==1,"snowmobile armor absorbs first collision")
	mobile.invulnerable=0; mobile.crash("test",track)
	check(mobile.mount=="","second snowmobile collision consumes its remaining protection")
	var p=fresh(); p.x=34; p.y=track.ground(34); p.speed=4
	p.step(1.0/120,false,false,track)
	var collected=p.collected.size()
	p.step(1.0/120,false,false,track)
	check(collected==1 and p.collected.size()==1,"mount pickup cannot be collected twice")
	var expire_mount=fresh(); expire_mount.equip("wolf"); expire_mount.mount_time=0.01
	expire_mount.step(0.02,false,false,track)
	check(expire_mount.mount=="","expired mount returns to regular skiing")
	var beyond=fresh(); beyond.x=3001; track.ensure_range(beyond.x); beyond.y=track.ground(beyond.x)
	beyond.step(1.0/120,false,false,track)
	check(not beyond.ended and not track.next_feature(beyond.x).is_empty(),"crossing the old 3000m finish continues into generated terrain")
	var caught=fresh(); caught.avalanche_x=caught.x-5
	caught.avalanche_active=true
	caught.step(1.0/120,false,false,track)
	var end_x=caught.x; var end_t=caught.elapsed
	caught.step(1.0,true,true,track)
	check(caught.ended and caught.x==end_x and caught.elapsed==end_t,"avalanche ends the run and freezes subsequent simulation")
	var cave=track.cave_at(282)
	check(not cave.is_empty() and track.cave_at(200).is_empty() and track.surface(282).kind=="cave" and track.surface(282,{},track.ground(282)).kind=="snow","cave upper deck and lower tunnel are distinct support lanes")
	var dropped=fresh(); dropped.x=282; dropped.y=track.ground(282)+1.8; dropped.equip("eagle")
	for i in range(70): dropped.step(1.0/120,false,true,track)
	check(dropped.mount=="" and dropped.y<track.ground(dropped.x)+3.2,"inside cave ceiling preserves head clearance and releases eagle")
	var over_cave=fresh(); over_cave.x=282; over_cave.y=track.cave_roof(282,cave).y+2; over_cave.equip("eagle")
	over_cave.step(1.0/120,false,true,track)
	check(over_cave.mount=="eagle" and over_cave.y>track.cave_roof(over_cave.x,cave).y,"flying above a cave is not dragged inside or dismounted")
	var roof_landing=fresh(); roof_landing.x=273; roof_landing.y=track.cave_roof(273,cave).y+2; roof_landing.grounded=false; roof_landing.vy=-3; roof_landing.angle=atan(track.cave_roof(273,cave).slope)
	for i in range(120): roof_landing.step(1.0/120,false,false,track)
	check(roof_landing.grounded and roof_landing.last_surface=="cave" and roof_landing.crashed==0 and absf(roof_landing.y-track.cave_roof(roof_landing.x,cave).y)<0.01,"descending from above lands and slides along the actual cave roof")
	var roof_jump=fresh(); roof_jump.x=278; roof_jump.y=track.cave_roof(278,cave).y; roof_jump.last_surface="cave"
	roof_jump.step(1.0/120,true,false,track)
	check(not roof_jump.grounded and roof_jump.vy>8 and roof_jump.y>track.cave_roof(roof_jump.x,cave).y,"jump input works from a cave roof without ceiling clamping")
	var roof_exit=fresh(); roof_exit.x=296; roof_exit.y=track.cave_roof(296,cave).y; roof_exit.last_surface="cave"
	for i in range(15): roof_exit.step(1.0/120,false,false,track)
	check(not roof_exit.grounded and roof_exit.y-track.ground(roof_exit.x)>4,"leaving the cave roof carries momentum instead of snapping to the tunnel floor")
	var tunnel=fresh(); tunnel.x=266; tunnel.y=track.ground(266)
	var tunnel_ok=true
	for i in range(220):
		tunnel.step(1.0/120,false,false,track)
		if tunnel.y-track.ground(tunnel.x)>3.2 or tunnel.crashed>0: tunnel_ok=false
	check(tunnel_ok and tunnel.x>297,"skiers can still pass through the full lower tunnel")
	# A full route at fixed timestep catches tunnelling, NaN and streaming boundaries.
	var long_run=fresh()
	long_run.training=true
	var jump_at=0.5
	var release_at=1.37
	var full_events={}
	for i in range(60000):
		if long_run.ended: break
		track.ensure_range(long_run.x)
		var press=long_run.grounded and long_run.elapsed>=jump_at
		if press:
			jump_at=long_run.elapsed+2.3
			release_at=long_run.elapsed+0.88
		var ev=long_run.step(1.0/120,press,not long_run.grounded and long_run.elapsed<release_at,track)
		for e in ev: full_events[e.type]=int(full_events.get(e.type,0))+1
		if not is_finite(long_run.y) or not is_finite(long_run.speed): break
	check(long_run.x>8000 and not long_run.ended and is_finite(long_run.y),"endless simulation stays stable well beyond the former finish",{"distance":long_run.x,"flips":long_run.flips,"perfects":long_run.perfects,"events":full_events})
	check(track.features.size()<35 and track.pickups.size()<10 and long_run.collected.size()<20,"endless content and consumed-object bookkeeping stay bounded")
	var safe=fresh()
	for i in range(600): safe.step(1.0/120,false,false,track)
	check(not safe.avalanche_active and safe.threat<3,"a clean start does not spawn an automatic avalanche")
	var danger=fresh()
	for i in range(3):
		danger.invulnerable=0
		danger.crash("test collision",track)
	check(danger.avalanche_active and danger.warning_time==1.5 and danger.gap()<=18.1 and danger.storms==1,"third distinct mistake brings avalanche close with a short reaction window")
	var warning_gap=danger.gap()
	danger.advance_storm(1)
	check(danger.warning_time>0 and danger.gap()==warning_gap and not danger.ended,"avalanche warning grants a reaction window")
	danger.warning_time=0; danger.avalanche_x=danger.x-130; danger.clean_time=14; danger.storm_elapsed=13
	danger.advance_storm(0.01)
	check(not danger.avalanche_active and danger.threat<1,"sustained clean skiing and distance can escape an avalanche")
	var train=fresh(); train.training=true
	for i in range(4): train.invulnerable=0; train.crash("test",track)
	check(not train.avalanche_active,"training retains collision feedback without triggering avalanche pursuit")
	var spaced=fresh(); spaced.equip("mobile")
	for strike in range(3):
		spaced.invulnerable=0; spaced.crash("spaced collision",track)
		if strike==2: break
		for i in range(960):
			track.ensure_range(spaced.x)
			for f in track.features: spaced.ignored[f.id]=true; spaced.cabins_visited[f.id]=true
			for pickup in track.pickups: spaced.collected[pickup.id]=true
			spaced.step(1.0/120,false,false,track)
	check(spaced.crashed==3 and spaced.avalanche_active and spaced.gap()<=18.1,"three mistakes eight seconds apart still cause nearby pursuit")
	var fast=fresh(); fast.equip("mobile"); fast.speed=38; fast.trigger_avalanche()
	for i in range(180):
		fast.x+=fast.speed/120
		fast.advance_storm(1.0/120)
	check(fast.gap()<=18.1,"warning front follows the skier instead of falling far off screen")
	var calm=fresh(); calm.threat=2; calm.clean_time=26
	calm.step(1,false,false,track)
	check(calm.threat<2 and not calm.avalanche_active,"long clean skiing still allows accumulated danger to recover")
	var rotations={}
	for kind in ["","penguin","wolf","mobile","snowman"]:
		var turn=fresh(); turn.x=400; turn.y=track.ground(400)+13; turn.grounded=false; turn.training=true; turn.angle=0
		if kind!="": turn.equip(kind)
		for i in range(84): turn.step(1.0/120,false,true,track)
		rotations[kind]=turn.airborne_rotation
	check(rotations.penguin>rotations[""] and rotations[""]>rotations.wolf and rotations.wolf>rotations.mobile and rotations.mobile>0,"actual airborne rotation differs by mount and motorcycle is slowest",rotations)
	check(rotations.snowman==0,"holding space on a snowman never produces a backflip")
	var eagle_ground=fresh(); eagle_ground.equip("eagle"); eagle_ground.grounded=true; eagle_ground.y=track.ground(eagle_ground.x); eagle_ground.vy=0
	eagle_ground.step(1.0/120,true,true,track)
	check(not eagle_ground.grounded and eagle_ground.vy>0,"an eagle on the snow can take off again with space")
	var snow=fresh(); snow.equip("snowman"); snow.step(1.0/120,true,true,track)
	check(snow.vy>normal.vy and snow.armor==2,"snowman provides a distinctive higher jump and two-hit protection")
	var team=fresh(); team.equip("penguin"); team.equip("mobile"); team.equip("wolf"); team.equip("eagle"); team.equip("snowman")
	check(team.mount=="mobile" and team.passengers.size()==4 and team.passengers.has("penguin"),"all four animals can stack on the snowmobile, including the previous ride")
	team.step(1.0/120,true,true,track)
	check(team.vy>normal.vy+2,"stacked wolf and snowman bonuses change the actual jump physics")
	team.equip("wolf")
	check(team.passengers.size()==4,"duplicate animal pickup refreshes its duration without unlimited stacking")
	var armor_before=team.armor; team.crash("test",track)
	check(team.mount=="mobile" and team.passengers.size()==3 and team.armor==armor_before,"a stacked animal absorbs a collision before snowmobile armor")
	var refresh=fresh(); refresh.equip("mobile"); refresh.equip("penguin"); refresh.mount_time=1; refresh.equip("mobile")
	check(refresh.mount_time==45 and refresh.passengers.has("penguin"),"another snowmobile refuels the vehicle without erasing passengers")
	var supply=fresh(); supply.x=94; supply.y=track.ground(94); supply.rng.seed=777
	supply.step(1.0/120,false,false,track)
	var choice=supply.mount
	for i in range(5): supply.step(1.0/120,false,false,track)
	check(supply.cabin_count==1 and SkiRun.MOUNT_NAMES.has(choice),"each cabin dispenses exactly one valid randomized vehicle per run")
	var out=ProjectSettings.globalize_path("res://../QA/physics-tests.json")
	var file=FileAccess.open(out,FileAccess.WRITE)
	file.store_string(JSON.stringify({"ok":failures.is_empty(),"passed":checks.size()-failures.size(),"total":checks.size(),"checks":checks},"\t"))
	print("NORTHFALL_TESTS %d/%d" % [checks.size()-failures.size(),checks.size()])
	quit(0 if failures.is_empty() else 1)
