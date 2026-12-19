class_name SkiRun
extends RefCounted

const MOUNT_NAMES = {"penguin": "企鹅", "eagle": "老鹰", "wolf": "雪狼", "mobile": "雪地摩托", "snowman": "雪人"}
const DURATIONS = {"penguin":24.0,"eagle":16.0,"wolf":24.0,"mobile":45.0,"snowman":28.0}
const TOP_SPEED = 41.0
const ROLL_SPEED = {"":8.5,"penguin":10.0,"wolf":7.0,"mobile":5.4,"snowman":0.0,"eagle":0.0}
var x = 8.0
var y = 0.0
var speed = 17.0
var vy = 0.0
var angle = 0.0
var omega = 0.0
var grounded = true
var airborne_rotation = 0.0
var air_time = 0.0
var elapsed = 0.0
var avalanche_x = -55.0
var combo = 0
var combo_time = 0.0
var boost = 0.0
var stun = 0.0
var invulnerable = 0.0
var mount = ""
var mount_time = 0.0
var armor = 0
var collected: Dictionary = {}
var ignored: Dictionary = {}
var perfect_ids: Dictionary = {}
var flips = 0
var perfects = 0
var max_combo = 0
var max_speed = 17.0
var mounts_used: Dictionary = {}
var bonus_score = 0
var crashed = 0
var ended = false
var jump_buffer = 0.0
var coyote = 0.1
var last_surface = "snow"
var events: Array = []
var passengers: Dictionary = {}
var cabins_visited: Dictionary = {}
var rng=RandomNumberGenerator.new()
var training=false
var threat=0.0
var clean_time=0.0
var avalanche_active=false
var warning_time=0.0
var storm_elapsed=0.0
var storms=0
var cabin_count=0
var milestone=1000.0
var prune_bucket=-999999

func reset(track: SkiTrack) -> void:
	track.ensure_range(x)
	rng.randomize()
	y = track.ground(x)
	angle = atan(track.slope(x))

func score() -> int:
	return int(maxf(0.0, x - 8.0) * 4.0) + bonus_score

func gap() -> float:
	return x - avalanche_x

func step(dt: float, pressed: bool, held: bool, track: SkiTrack) -> Array:
	events = []
	if ended:
		return events
	elapsed += dt
	clean_time+=dt
	track.ensure_range(x)
	if prune_bucket!=track.bucket:
		prune(track)
		prune_bucket=track.bucket
	if clean_time>25.0 and not avalanche_active: threat=maxf(0.0,threat-dt*0.12)
	invulnerable = maxf(0.0, invulnerable - dt)
	stun = maxf(0.0, stun - dt)
	boost = maxf(0.0, boost - dt)
	combo_time = maxf(0.0, combo_time - dt)
	if combo_time <= 0.0:
		combo = 0
	if mount != "":
		mount_time -= dt
		if mount_time <= 0.0:
			dismount("旅伴暂别")
	for kind in passengers.keys():
		passengers[kind]-=dt
		if passengers[kind]<=0:
			passengers.erase(kind)
			events.append({"type":"stack_lost","kind":kind,"text":"旅伴暂别"})
	if pressed:
		jump_buffer = 0.15
	else:
		jump_buffer = maxf(0.0, jump_buffer - dt)
	if grounded:
		coyote = 0.11
	else:
		coyote = maxf(0.0, coyote - dt)
	var old_x = x
	var old_y = y
	var old_grounded = grounded
	var old_surface = track.surface(x, ignored, y)
	var base_speed = 17.8
	if mount == "penguin": base_speed = 23.0
	if mount == "wolf": base_speed = 26.0
	if mount == "mobile": base_speed = 30.0
	if mount == "eagle": base_speed = 25.0
	if mount == "snowman": base_speed = 24.5
	if mount == "mobile": base_speed+=passengers.size()*0.7
	if stun > 0.0:
		speed = move_toward(speed, 10.0, dt * 4.5)
	else:
		if speed < base_speed:
			speed = move_toward(speed, base_speed, dt * 3.8)
		elif boost <= 0.0:
			speed = move_toward(speed, base_speed, dt * (0.22 if mount == "penguin" or passengers.has("penguin") else 0.65))
		if grounded:
			speed += clampf(-old_surface.slope * 4.5, -1.0, 1.8) * dt
	speed = clampf(speed, 4.0, TOP_SPEED)
	if mount=="eagle" and grounded and held:
		grounded=false
		vy=3.8
		air_time=0
	if jump_buffer > 0.0 and coyote > 0.0 and stun <= 0.0 and mount != "eagle":
		grounded = false
		vy = 11.6 if mount != "wolf" else 13.0
		if mount == "mobile": vy = 9.7
		if mount == "snowman": vy=14.3
		if passengers.has("wolf"): vy+=2.7
		if passengers.has("snowman"): vy+=2.5
		vy += minf(1.8, maxf(0.0, -old_surface.slope) * speed * 0.3)
		airborne_rotation = 0.0
		air_time = 0.0
		omega = 0.0
		jump_buffer = 0.0
		coyote = 0.0
		events.append({"type": "jump"})
	x += speed * dt
	var cabin=track.cabin_at(x)
	if not cabin.is_empty() and not cabins_visited.has(cabin.id) and y-track.ground(x)<1.8 and x<cabin.x-cabin.w*0.5+2.5:
		cabins_visited[cabin.id]=true
		ignored[cabin.id]=true
		cabin_count+=1
		var reward=["penguin","eagle","wolf","mobile","snowman"][rng.randi_range(0,4)]
		equip(reward)
		events.append({"type":"cabin","kind":reward})
	var support = track.surface(x, ignored, old_y)
	if grounded:
		if support.y - old_y > 0.6 and support.kind != "snow":
			ignored[support.id] = true
			crash("撞到侧面", track)
			support = track.surface(x, ignored, old_y)
			y = support.y
		else:
			y = support.y
			angle = lerp_angle(angle, atan(support.slope), minf(1.0, dt * 22.0))
			vy = 0.0
			# Leaving a roof or boulder carries momentum instead of snapping down.
			if last_surface != "snow" and support.kind == "snow" and old_y - support.y > 0.45:
				grounded = false
				y = old_y
				vy = speed * old_surface.slope
				airborne_rotation = 0.0
				air_time = 0.0
	else:
		air_time += dt
		var gravity = 14.3
		if passengers.has("eagle"): gravity=8.8
		if mount == "eagle":
			gravity = 0.0
			vy = move_toward(vy, 5.6 if held else -4.2, dt * 26.0)
			angle = lerp_angle(angle, -0.08 + vy * 0.025, minf(1.0, dt * 5.0))
		elif mount=="snowman":
			omega=0.0
			airborne_rotation=0.0
			angle=lerp_angle(angle,atan(support.slope),minf(1.0,dt*10.0))
		else:
			var target_omega = ROLL_SPEED[mount] if held and stun <= 0.0 else 0.0
			var acceleration=18.0 if mount=="mobile" else (23.0 if mount=="wolf" else 32.0)
			omega = move_toward(omega, target_omega, dt * (acceleration if held else acceleration*1.8))
			angle += omega * dt
			airborne_rotation += maxf(0.0, omega * dt)
			if not held and absf(omega) < 0.1:
				var aim = atan(support.slope)
				if absf(wrapf(angle - aim, -PI, PI)) < deg_to_rad(34.0):
					angle = lerp_angle(angle, aim, minf(1.0, dt * 6.0))
		vy -= gravity * dt
		y += vy * dt
		var surface_velocity = support.slope * speed
		if y <= support.y and old_y >= old_surface.y - 0.24 and vy < surface_velocity:
			land(support, absf(vy - surface_velocity), track)
		elif support.kind != "snow" and y < support.y - 0.35 and old_y < old_surface.y + 0.3:
			ignored[support.id] = true
			crash("落点偏低", track)
		if y < track.ground(x) - 0.2:
			y = track.ground(x)
			grounded = true
			vy = 0.0
			angle = atan(track.slope(x))
	var cave = track.cave_at(x)
	if not cave.is_empty():
		var deck=track.cave_roof(x,cave)
		var inside=old_y<deck.y-0.6 and support.kind!="cave"
		var clearance=deck.y-4.0
		if inside and y>clearance:
			y=clearance
			vy=minf(vy,-2.0)
			if mount=="eagle": dismount("山洞收翼")
	if y>track.ground(x)+19.0:
		y=track.ground(x)+19.0
		vy=minf(vy,0.0)
	last_surface = support.kind if grounded else "air"
	for p in track.pickups:
		if collected.has(p.id) or absf(p.x - x) > 1.8:
			continue
		var py = track.ground(p.x) + p.h
		if absf(y - py) < (2.6 if p.kind == "eagle" else 1.7):
			collected[p.id] = true
			equip(p.kind)
	advance_storm(dt)
	max_speed = maxf(max_speed, speed)
	if avalanche_active and warning_time<=0 and gap() < 6.0 and not training:
		ended = true
		events.append({"type": "over"})
	if x-8>=milestone:
		events.append({"type":"milestone","distance":int(milestone)})
		milestone=(floor((x-8)/1000)+1)*1000
	return events

func land(surface: Dictionary, impact: float, track: SkiTrack) -> void:
	y = surface.y
	var error = absf(wrapf(angle - atan(surface.slope), -PI, PI))
	var count = int(floor((airborne_rotation + 0.055) / TAU))
	grounded = true
	vy = 0.0
	omega = 0.0
	angle = atan(surface.slope)
	if error > deg_to_rad(58.0) and mount not in ["eagle","snowman"]:
		crash("落地姿态失衡", track)
	else:
		if count > 0 and mount not in ["eagle","snowman"] and stun <= 0.0:
			combo = min(8, combo + 1)
			max_combo = maxi(max_combo, combo)
			combo_time = 5.2
			flips += count
			var gain = minf(8.0, 1.5 + count * 1.4 + (combo - 1) * 0.45)
			speed = minf(TOP_SPEED, speed + gain)
			boost = 3.2
			bonus_score += count * 140 * combo
			events.append({"type": "flip", "count": count, "combo": combo, "gain": gain})
		elif error > deg_to_rad(35.0):
			speed = maxf(10.0, speed - 2.0)
		if surface.kind in ["roof", "rock", "cave"] and surface.safe and error < deg_to_rad(24.0) and impact < 24.0 and not perfect_ids.has(surface.id):
			perfect_ids[surface.id] = true
			perfects += 1
			bonus_score += 220 + combo * 35
			speed = minf(TOP_SPEED, speed + 3.4)
			boost = 3.6
			events.append({"type": "perfect", "kind": surface.kind})
		events.append({"type": "land", "impact": impact})
	airborne_rotation = 0.0
	air_time = 0.0

func crash(reason: String, track: SkiTrack) -> void:
	if invulnerable > 0.0:
		return
	crashed += 1
	clean_time=0.0
	threat=minf(6.0,threat+1.0)
	if not training and not avalanche_active and threat>=3.0:
		trigger_avalanche()
	elif avalanche_active:
		avalanche_x=minf(x-10.0,avalanche_x+11.0)
	elif not training and threat>=2.0:
		events.append({"type":"danger"})
	combo = 0
	combo_time = 0.0
	boost = 0.0
	invulnerable = 2.0
	if mount != "":
		if mount=="mobile" and not passengers.is_empty():
			var lost=passengers.keys()[0]
			passengers.erase(lost)
			speed=maxf(18,speed*0.88)
			events.append({"type":"stack_lost","kind":lost,"text":"旅伴抵挡碰撞"})
		elif mount in ["mobile","snowman"] and armor > 1:
			armor -= 1
			speed = maxf(18.0, speed - 4.0)
			events.append({"type": "armor", "text": "载具护甲抵挡碰撞"})
		else:
			dismount("旅伴替你挡下碰撞")
			speed = maxf(15.0, speed * 0.78)
	else:
		speed = maxf(5.0, speed * 0.42)
		stun = 1.3
	events.append({"type": "crash", "text": reason})

func equip(kind: String) -> void:
	if not DURATIONS.has(kind): return
	if mount=="mobile" and kind!="mobile":
		passengers[kind]=DURATIONS[kind]
		mounts_used[kind]=true
		stun=0
		events.append({"type":"stack","kind":kind})
		return
	if kind=="mobile" and mount!="" and mount!="mobile": passengers[mount]=maxf(12,mount_time)
	mount = kind
	mount_time = DURATIONS[kind]
	armor = 2 if kind in ["mobile","snowman"] else 1
	mounts_used[kind] = true
	stun = 0.0
	if kind in ["snowman","eagle"]:
		airborne_rotation=0.0
		omega=0.0
	if kind == "eagle":
		grounded = false
		vy = maxf(vy, 3.8)
		airborne_rotation = 0.0
		omega = 0.0
	events.append({"type": "mount", "kind": kind})

func dismount(reason: String) -> void:
	if mount == "": return
	events.append({"type": "dismount", "text": reason, "kind": mount})
	mount = ""
	mount_time = 0.0
	armor = 0
	if not passengers.is_empty():
		var remaining=passengers.keys()[-1]
		passengers.clear()
		equip(remaining)

func trigger_avalanche() -> void:
	avalanche_active=true
	warning_time=1.5
	storm_elapsed=0
	avalanche_x=x-18
	storms+=1
	events.append({"type":"avalanche","count":storms})

func advance_storm(dt: float) -> void:
	if training or not avalanche_active:
		avalanche_x=x-140
		return
	if warning_time>0:
		warning_time=maxf(0,warning_time-dt)
		avalanche_x=maxf(avalanche_x,x-18.0)
		return
	storm_elapsed+=dt
	var chase_speed=clampf(26.0+threat*0.7+storm_elapsed*0.1,26,36)
	# Catch up across off-screen gaps, but let skilled, boosted skiing pull away.
	if gap()>38 and storm_elapsed<6.0: chase_speed=maxf(chase_speed,speed+5.0)
	avalanche_x+=chase_speed*dt
	avalanche_x=maxf(avalanche_x,x-150)
	if gap()>110 and clean_time>10 and storm_elapsed>12:
		avalanche_active=false
		threat=0.8
		events.append({"type":"escaped"})

func prune(track: SkiTrack) -> void:
	var keep={}
	for f in track.features: keep[f.id]=true
	for p in track.pickups: keep[p.id]=true
	for data in [collected,ignored,perfect_ids,cabins_visited]:
		for key in data.keys():
			if not keep.has(key): data.erase(key)
