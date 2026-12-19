class_name SkiTrack
extends RefCounted

var features: Array = []
var pickups: Array = []
var bucket = -999999
var window_min = -240.0
var window_max = 488.0

func _init() -> void:
	ensure_range(8.0)

func ensure_range(x: float) -> bool:
	var next_bucket=int(floor(x/80.0))
	if bucket==next_bucket: return false
	bucket=next_bucket
	window_min=bucket*80.0-240.0
	window_max=bucket*80.0+480.0
	features.clear()
	pickups.clear()
	for i in range(maxi(0,int(floor((window_min-100)/230))-1),int(ceil((window_max-100)/230))+2):
		features.append({"id":"roof_%d"%i,"kind":"roof","x":100.0+i*230,"w":13.0,"h":4.6})
	for i in range(maxi(0,int(floor((window_min-282)/720))-1),int(ceil((window_max-282)/720))+2):
		features.append({"id":"cave_%d"%i,"kind":"cave","x":282.0+i*720,"w":30.0,"h":6.8})
	for i in range(maxi(0,int(floor((window_min-57)/74))),int(ceil((window_max-57)/74))+1):
		var px=57.0+i*74
		var blocked=false
		for f in features:
			if absf(px-f.x)<f.w*0.5+15: blocked=true
		if not blocked: features.append({"id":"rock_%d"%i,"kind":"rock","x":px,"w":3.5+(i%2)*1.1,"h":1.25+(i%3)*0.22})
	for i in range(maxi(0,int(floor((window_min-34)/150))),int(ceil((window_max-34)/150))+1):
		var kind=["penguin","eagle","wolf","mobile","snowman"][i%5]
		pickups.append({"id":"mount_%d"%i,"kind":kind,"x":34.0+i*150,"h":4.3 if kind=="eagle" else 0.5})
	features.sort_custom(func(a,b): return a.x<b.x)
	return true

func ground(x: float) -> float:
	return -0.072*x+3.4*sin(x*0.045)+1.65*sin(x*0.098+0.4)+0.5*sin(x*0.225)

func slope(x: float) -> float:
	return -0.072+0.153*cos(x*0.045)+0.1617*cos(x*0.098+0.4)+0.1125*cos(x*0.225)

func cave_roof(x: float, f: Dictionary) -> Dictionary:
	var q=clampf((x-f.x)/(f.w*0.5),-1,1)
	return {"y":ground(x)+f.h-1.2*q*q,"slope":slope(x)-4.8*q/f.w,"kind":"cave","id":f.id,"safe":absf(q)<0.85}

func surface(x: float, ignored: Dictionary = {}, rider_y = INF) -> Dictionary:
	if x<window_min or x>window_max: ensure_range(x)
	var result={"y":ground(x),"slope":slope(x),"kind":"snow","id":"snow","safe":true}
	for f in features:
		if ignored.has(f.id): continue
		var offset=x-f.x
		var half=f.w*0.5
		if absf(offset)>half: continue
		if f.kind=="cave":
			var deck=cave_roof(x,f)
			# Select the upper lane only from above; the tunnel remains open below it.
			if rider_y>=deck.y-0.6 and deck.y>result.y: result=deck
			continue
		var y=0.0
		var gradient=0.0
		if f.kind=="roof":
			y=ground(f.x)+f.h-absf(offset)*0.25
			gradient=0.25 if offset<0 else -0.25
		else:
			var q=clampf(offset/half,-0.999,0.999)
			y=ground(f.x)+f.h*sqrt(1-q*q)
			gradient=clampf(-f.h*q/(half*sqrt(1-q*q)),-1.4,1.4)
		if y>result.y: result={"y":y,"slope":gradient,"kind":f.kind,"id":f.id,"safe":absf(offset)<half*0.72}
	return result

func cave_at(x: float) -> Dictionary:
	if x<window_min or x>window_max: ensure_range(x)
	for f in features:
		if f.kind=="cave" and absf(x-f.x)<f.w*0.5: return f
	return {}

func cabin_at(x: float) -> Dictionary:
	for f in features:
		if f.kind=="roof" and absf(x-f.x)<f.w*0.5+2: return f
	return {}

func next_feature(x: float) -> Dictionary:
	for f in features:
		if f.x>x+3: return f
	return {}
