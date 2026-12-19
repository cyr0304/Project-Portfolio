extends SceneTree

func _initialize() -> void:
	var track=SkiTrack.new()
	var best={}
	var samples=[]
	for start in [8.0,25.0,70.0,100.0,330.0,560.0,790.0,1020.0,1250.0,1710.0]:
		for speed in [18.0,25.0,32.0,40.0]:
			for mount in ["","wolf"]:
				for turns in [1,2,3]:
					var r=SkiRun.new()
					r.x=start; r.y=track.surface(start).y; r.angle=atan(track.surface(start).slope)
					r.speed=speed; r.avalanche_x=start-100
					if mount!="": r.equip(mount)
					var started=false
					var stopped=false
					for i in range(600):
						if r.grounded and started: break
						var held=not stopped
						if r.airborne_rotation>=turns*TAU-0.48: held=false; stopped=true
						r.step(1.0/120,i==0,held,track)
						started=true
					if r.flips>=turns and r.crashed==0 and not best.has(turns):
						best[turns]={"x":start,"speed":speed,"mount":mount,"land_at":r.x,"time":r.elapsed,"flips":r.flips}
	var f=FileAccess.open(ProjectSettings.globalize_path("res://../QA/trajectory-probe.json"),FileAccess.WRITE)
	f.store_string(JSON.stringify(best,"\t"))
	print(JSON.stringify(best))
	quit()
