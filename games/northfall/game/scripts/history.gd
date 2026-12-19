class_name SkiHistory
extends RefCounted

var directory="user://runs"
var last_error=OK

func new_id() -> String:
	return "%016d_%s" % [int(Time.get_unix_time_from_system()*1000),Crypto.new().generate_random_bytes(8).hex_encode()]

func write(id: String, entry: Dictionary) -> bool:
	if not valid_id(id) or not valid_entry(entry): return false
	var path=ProjectSettings.globalize_path(directory)
	last_error=DirAccess.make_dir_recursive_absolute(path)
	if last_error!=OK: return false
	var file_path=path.path_join(id+".json")
	var file=FileAccess.open(file_path+".tmp",FileAccess.WRITE)
	if file==null:
		last_error=FileAccess.get_open_error()
		return false
	file.store_string(JSON.stringify(entry))
	file.flush()
	file.close()
	last_error=DirAccess.rename_absolute(file_path+".tmp",file_path)
	return last_error==OK

func valid_id(id: String) -> bool:
	if id.length()!=33 or id[16]!="_": return false
	return id.substr(0,16).is_valid_int() and id.substr(17).is_valid_hex_number(false)

func list_page(page: int, count = 8) -> Dictionary:
	var path=ProjectSettings.globalize_path(directory)
	var dir=DirAccess.open(path)
	if dir==null: return {"entries":[],"total":0,"page":0}
	var names: Array=[]
	for name in dir.get_files():
		if name.ends_with(".json") and valid_id(name.trim_suffix(".json")): names.append(name)
	names.sort()
	names.reverse()
	var total=names.size()
	var current=clampi(page,0,maxi(0,int(ceil(float(total)/count))-1))
	var results: Array=[]
	for i in range(current*count,mini(total,(current+1)*count)):
		var p=path.path_join(names[i])
		var file=FileAccess.open(p,FileAccess.READ)
		if file==null: continue
		if file.get_length()>32768:
			file.close()
			continue
		var entry=JSON.parse_string(file.get_as_text())
		file.close()
		if valid_entry(entry): results.append(entry)
	return {"entries":results,"total":total,"page":current}

func valid_entry(entry: Variant) -> bool:
	if not entry is Dictionary: return false
	for key in ["distance","duration","timestamp","score"]:
		var value=entry.get(key)
		if not (typeof(value) in [TYPE_INT,TYPE_FLOAT]) or not is_finite(float(value)) or value<0 or value>1.0e13: return false
	if typeof(entry.get("training"))!=TYPE_BOOL: return false
	return entry.get("status","") in ["in_progress","avalanche","restart","menu","quit"]
