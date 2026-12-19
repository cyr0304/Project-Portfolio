class_name SkiHUD
extends Control

var game: Node
var font: Font
var buttons: Dictionary = {}
var unit = 1.0
var origin = Vector2.ZERO
var ink = Color("eff5f5")
var muted_ink = Color("b2c5d0")
var gold = Color("edbd7d")
var base = Color("102531")
var time = 0.0
var stars: Array = []

func _ready() -> void:
	mouse_filter=Control.MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	font=load("res://assets/NotoSansSC.ttf")
	var rng=RandomNumberGenerator.new()
	rng.seed=9014
	for i in range(50): stars.append(Vector3(rng.randf()*1440,rng.randf()*280,rng.randf_range(0.6,1.7)))

func txt(value: String, pos: Vector2, font_size: int, color = Color.WHITE) -> void:
	draw_string_outline(font,pos,value,HORIZONTAL_ALIGNMENT_LEFT,-1,font_size,2,Color(0.02,0.06,0.10,color.a*0.38))
	draw_string(font,pos,value,HORIZONTAL_ALIGNMENT_LEFT,-1,font_size,color)

func right(value: String, pos: Vector2, font_size: int, color = Color.WHITE) -> void:
	var width=font.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,font_size).x
	txt(value,pos-Vector2(width,0),font_size,color)

func center(value: String, pos: Vector2, font_size: int, color = Color.WHITE) -> void:
	var width=font.get_string_size(value,HORIZONTAL_ALIGNMENT_LEFT,-1,font_size).x
	txt(value,pos-Vector2(width*0.5,0),font_size,color)

func panel(rect: Rect2, fill: Color, stroke = Color(1,1,1,0.12), radius = 15) -> void:
	var s=StyleBoxFlat.new()
	s.bg_color=fill
	s.border_color=stroke
	s.set_border_width_all(1)
	s.set_corner_radius_all(radius)
	draw_style_box(s,rect)

func line(a: Vector2,b: Vector2,color = Color(1,1,1,0.18), width=1.0) -> void:
	draw_line(a,b,color,width,true)

func button(id: String, label: String, rect: Rect2, primary = false) -> void:
	buttons[id]=rect
	var mouse=(get_global_mouse_position()-origin)/unit
	var hover=rect.has_point(mouse)
	var fill=gold if primary else Color(0.08,0.17,0.22,0.80)
	if hover: fill=fill.lightened(0.12)
	panel(rect,fill,Color(1,1,1,0.18),10)
	center(label,rect.get_center()+Vector2(0,8),21,base if primary else ink)

func hit_action(pos: Vector2) -> String:
	var p=(pos-origin)/unit
	for key in buttons:
		if buttons[key].has_point(p): return key
	return ""

func _draw() -> void:
	if not game or not font: return
	unit=minf(size.x/1440.0,size.y/900.0)
	origin=(size-Vector2(1440,900)*unit)*0.5
	draw_set_transform(origin,0,Vector2.ONE*unit)
	buttons.clear()
	time=game.visual_time
	var n=game.world.night
	if n>0.01:
		for s in stars:
			draw_circle(Vector2(s.x,s.y),s.z,Color(0.8,0.9,1,n*(0.45+0.2*sin(time+s.x))))
		draw_circle(Vector2(1160,153),24,Color(0.76,0.86,0.95,n*0.82))
		draw_circle(Vector2(1151,145),24,Color(0.10,0.16,0.24,n))
	# A restrained edge grade keeps typography legible while preserving the scene.
	for i in range(16):
		var alpha=0.018*(1.0-float(i)/16)
		draw_rect(Rect2(0,i*8,1440,8),Color(0.025,0.06,0.10,alpha*15))
		draw_rect(Rect2(0,900-i*8-8,1440,8),Color(0.025,0.06,0.10,alpha*12))
	if game.state=="menu":
		draw_menu()
	else:
		draw_run()
		if game.state in ["paused","over"]: draw_dialog()
	if game.help_open:
		buttons.clear()
		draw_help()
	if game.history_open:
		buttons.clear()
		draw_history()
	if game.debug_visible:
		panel(Rect2(1160,170,244,100),Color(0.02,0.06,0.1,0.85))
		txt("%d FPS  ·  Godot 4.7.2" % Engine.get_frames_per_second(),Vector2(1176,200),15,ink)
		txt("x %.1f   y %.1f" % [game.run.x,game.run.y],Vector2(1176,226),15,ink)
		txt("%.1f°  /  %s" % [rad_to_deg(wrapf(game.run.angle,-PI,PI)),game.run.last_surface],Vector2(1176,250),15,ink)

func draw_menu() -> void:
	panel(Rect2(64,62,535,768),Color(0.035,0.09,0.14,0.89),Color(0.8,0.9,1,0.17),22)
	line(Vector2(100,104),Vector2(125,104),gold,2)
	txt("N O R T H F A L L",Vector2(140,111),18,gold)
	txt("滑雪大冒险",Vector2(100,205),59,ink)
	txt("雪 岭 远 征",Vector2(104,250),27,Color("d2e4e9"))
	txt("越过风雪，追上自由。",Vector2(104,302),20,muted_ink)
	line(Vector2(104,333),Vector2(557,333))
	txt("01   /   选择出发时刻",Vector2(104,371),15,gold)
	var day=game.world.night_target<0.5
	button("day","晨光雪岭",Rect2(104,394,218,60))
	button("night","月夜远征",Rect2(336,394,218,60))
	panel(Rect2(104 if day else 336,394,218,60),Color(0,0,0,0),gold,10)
	txt("阳光、松林与暖色木屋" if day else "月色、飘雪与山洞灯火",Vector2(106,487),16,muted_ink)
	button("start","开始远征     →",Rect2(104,524,450,72),true)
	button("practice","自由训练",Rect2(104,610,218,54))
	button("help","操作指南",Rect2(336,610,218,54))
	txt("空格 / 触屏：跳跃，空中按住后空翻",Vector2(105,705),16,ink)
	txt("成功落地结算加速 · 连翻获得更高奖励",Vector2(105,734),15,muted_ink)
	button("sound","原声  " + ("开" if not game.muted else "关"),Rect2(104,767,132,39))
	button("quality","画质  " + ("高" if game.world.quality==1 else "流畅"),Rect2(250,767,143,39))
	txt("v1.2.1",Vector2(489,795),13,muted_ink)
	panel(Rect2(1040,617,330,211),Color(0.04,0.10,0.15,0.76),Color(1,1,1,0.12),16)
	button("history","查看每局距离记录",Rect2(1063,637,285,48))
	txt("无尽雪山   /   不设终点",Vector2(1063,719),16,gold)
	txt("本地最高分",Vector2(1063,746),16,muted_ink)
	right("%06d" % game.best_score(),Vector2(1348,751),28,ink)
	line(Vector2(1063,772),Vector2(1348,772))
	txt("企鹅 · 老鹰 · 雪狼 · 雪人 · 摩托",Vector2(1063,803),15,ink)
	txt("空格开始   /   N 昼夜   /   F 全屏",Vector2(70,869),14,Color(0.9,0.96,1,0.82))

func draw_run() -> void:
	var r=game.run
	panel(Rect2(36,30,253,139),Color(0.035,0.09,0.14,0.78),Color(1,1,1,0.15),15)
	txt("N O R T H F A L L",Vector2(57,61),14,gold)
	txt("%03d" % int(r.speed*3.6),Vector2(55,133),60,ink)
	txt("km/h",Vector2(190,130),18,muted_ink)
	if r.boost>0:
		panel(Rect2(57,148,210,4),Color(0.2,0.3,0.34,0.8),Color.TRANSPARENT,2)
		panel(Rect2(57,148,210*clampf(r.boost/3.6,0,1),4),gold,Color.TRANSPARENT,2)
	panel(Rect2(594,26,252,88),Color(0.035,0.09,0.14,0.64),Color(1,1,1,0.09),13)
	center("%.2f km"%((r.x-8)/1000) if r.x>=10008 else "%04d m"%int(maxf(0,r.x-8)),Vector2(720,67),32,ink)
	center("%02d:%02d   /   %s" % [int(r.elapsed)/60,int(r.elapsed)%60,"训练" if game.practice else ("月夜远征" if game.world.night_target>0.5 else "晨光雪岭")],Vector2(720,96),14,muted_ink)
	panel(Rect2(1145,30,258,113),Color(0.035,0.09,0.14,0.78),Color(1,1,1,0.15),15)
	right("%06d" % r.score(),Vector2(1382,85),35,ink)
	txt("SCORE / 得分",Vector2(1164,119),13,gold)
	right("最高 %06d" % game.best_score(),Vector2(1381,119),13,muted_ink)
	button("pause","Ⅱ",Rect2(1327,790,75,57))
	if r.combo>0:
		panel(Rect2(1160,164,242,82),Color(0.04,0.12,0.17,0.8),Color(0.93,0.74,0.49,0.6),13)
		txt("连击",Vector2(1181,197),16,gold)
		right("×%d" % r.combo,Vector2(1378,211),36,gold)
		line(Vector2(1180,229),Vector2(1180+201*r.combo_time/5.2,229),gold,3)
	var near=game.track.next_feature(r.x)
	if not near.is_empty() and near.x-r.x<58:
		var names={"roof":"随机补给木屋","rock":"岩石落点","cave":"山洞入口"}
		panel(Rect2(579,124,282,36),Color(0.035,0.09,0.14,0.67),Color(1,1,1,0.08),8)
		center("%s    %d m  →" % [names[near.kind],int(near.x-r.x)],Vector2(720,149),16,Color("ffe3b4"))
	if not r.grounded and r.mount not in ["eagle","snowman"]:
		var count=int(floor((r.airborne_rotation+0.055)/TAU))
		if count==0: panel(Rect2(620,233,200,34),Color(0.035,0.09,0.14,0.65),Color(1,1,1,0.06),8)
		if count>0:
			panel(Rect2(544,193,352,73),Color(0.035,0.09,0.14,0.66),Color(1,1,1,0.08),10)
			center("%d 圈   ·   等待落地结算" % count,Vector2(720,226),21,gold)
		var target=atan(game.track.surface(r.x,r.ignored,r.y).slope)
		var angle_error=absf(wrapf(r.angle-target,-PI,PI))
		var safe=angle_error<deg_to_rad(35)
		center("落地姿态  " + ("良好" if safe else "调整中"),Vector2(720,255),14,Color("c3e4d8") if safe else Color("f1bd9c"))
	if r.mount!="":
		var descriptions={"penguin":"低阻 · 快速翻转", "eagle":"按住上升 · 松开下降", "wolf":"高跳 · 稳健翻转", "mobile":"慢速翻转 · %d 层护甲" % r.armor,"snowman":"无法翻滚 · %d 层保护"%r.armor}
		panel(Rect2(36,190,290,118 if not r.passengers.is_empty() else 85),Color(0.035,0.09,0.14,0.78),Color(0.93,0.74,0.49,0.55),13)
		txt(SkiRun.MOUNT_NAMES[r.mount]+"  ·  %.1f s" % r.mount_time,Vector2(55,222),19,gold)
		txt(descriptions[r.mount],Vector2(55,250),14,ink)
		if not r.passengers.is_empty():
			var labels=[]
			for kind in r.passengers: labels.append(SkiRun.MOUNT_NAMES[kind])
			txt("叠加："+"＋".join(labels),Vector2(55,283),14,gold)
	# Route progress, avalanche gap and concise controls sit in a quiet bottom band.
	panel(Rect2(29,785,390 if game.practice else 225,44),Color(0.035,0.09,0.14,0.73),Color(1,1,1,0.08),9)
	panel(Rect2(1110,790,168,37),Color(0.035,0.09,0.14,0.73),Color(1,1,1,0.08),9)
	draw_rect(Rect2(0,855,1440,45),Color(0.025,0.07,0.11,0.65))
	line(Vector2(39,842),Vector2(1265,842),Color(1,1,1,0.18),2)
	var danger=clampf(1-r.gap()/150,0,1) if r.avalanche_active else clampf(r.threat/3.0,0,1)
	line(Vector2(39,842),Vector2(39+1226*danger,842),Color("efab8c") if r.avalanche_active else gold,3)
	var gap_color=Color("f0a38e") if r.avalanche_active else ink
	var caption="雪崩威胁  %.1f / 3"%r.threat
	if r.avalanche_active: caption="雪崩预警  %.1f 秒"%r.warning_time if r.warning_time>0 else "雪崩距离  %d m"%int(r.gap())
	txt("自由训练 · 本局距离也会保存" if game.practice else caption,Vector2(39,818),17,gap_color)
	right("无尽 · 下个 %d km"%int(r.milestone/1000),Vector2(1265,818),14,muted_ink)
	txt("空格 跳跃 / 翻转    P 暂停    R 重来    N 昼夜    H 帮助",Vector2(39,880),14,Color(0.88,0.94,1,0.82))
	right("橙色 ! 和描边 = 障碍岩石",Vector2(1398,880),15,Color("ffbc67"))
	if not game.practice and r.avalanche_active and (r.gap()<30 or r.warning_time>0):
		var alpha=clampf((30-r.gap())/24,0,0.22)
		draw_rect(Rect2(0,0,12,900),Color(0.90,0.36,0.24,alpha+0.1))
		center("雪崩即将来袭 · 稳住并加速" if r.warning_time>0 else "雪崩正在逼近",Vector2(720,731),21,Color("f4b89c"))
	if r.elapsed<26 and game.state=="running" and (r.grounded or r.mount in ["eagle","snowman"]):
		var hint="轻点空格起跳；空中按住空格后空翻"
		if r.elapsed>8: hint="松开空格停止翻转，雪板顺着坡面落地"
		if r.elapsed>16: hint="木屋入口随机补给；累计失误会引发雪崩"
		if r.mount=="snowman": hint="雪人只能跳跃，无法后空翻；可以跳上山洞顶部"
		if r.mount=="eagle": hint="按住空格提高高度，松开空格降低高度"
		if r.mount=="mobile": hint="雪地摩托翻转最慢；预留更高的腾空距离"
		panel(Rect2(430,167,580,43),Color(0.04,0.11,0.16,0.72),Color(1,1,1,0.10),10)
		center(hint,Vector2(720,195),17,ink)
	for p in game.popups:
		var alpha=clampf(p.life*1.7,0,1)
		var y=343+(1.8-p.life)*(-15)
		panel(Rect2(450,y-47,540,97),Color(0.035,0.09,0.14,alpha*0.70),Color(0.93,0.74,0.49,alpha*0.25),12)
		center(p.title,Vector2(720,y),35,Color(p.color,alpha))
		center(p.sub,Vector2(720,y+35),17,Color(0.91,0.96,1,alpha))
	if game.flash>0:
		draw_rect(Rect2(0,0,1440,900),Color(1,0.87,0.61,game.flash*0.06))

func draw_dialog() -> void:
	buttons.clear()
	draw_rect(Rect2(0,0,1440,900),Color(0.015,0.04,0.07,0.62))
	panel(Rect2(445,180,550,565),Color(0.035,0.09,0.14,0.96),Color(0.84,0.92,1,0.2),21)
	var pause=game.state=="paused"
	center("TAKE A BREATH" if pause else "ANOTHER HORIZON",Vector2(720,227),14,gold)
	center("远征暂停" if pause else "旅程结束",Vector2(720,291),42,ink)
	if pause:
		center("风雪在这里等你。",Vector2(720,342),19,muted_ink)
		button("resume","继续远征     →",Rect2(493,390,454,65),true)
		button("restart","重新出发",Rect2(493,470,454,57))
		button("menu","返回首页",Rect2(493,542,454,57))
		button("sound","原声  "+("开" if not game.muted else "关"),Rect2(493,620,216,48))
		button("quality","画质  "+("高" if game.world.quality==1 else "流畅"),Rect2(731,620,216,48))
		button("history","每局距离记录",Rect2(570,687,300,40))
	else:
		center("%06d" % game.run.score(),Vector2(720,365),57,gold)
		var saved_caption="本局距离已保存" if game.practice else ("刷新本地纪录 · 本局已保存" if game.new_record else "本局距离已保存")
		center(saved_caption if game.record_save_ok else "未能保存，请检查存档目录",Vector2(720,402),16,muted_ink)
		line(Vector2(493,432),Vector2(947,432))
		var labels=["距离","后空翻","完美落点"]
		var values=["%d m" % int(game.run.x-8),str(game.run.flips),str(game.run.perfects)]
		for i in range(3):
			var x=557+i*163
			center(labels[i],Vector2(x,468),15,muted_ink)
			center(values[i],Vector2(x,509),27,ink)
		center("最高 %d km/h     ·     最佳连击 ×%d" % [int(game.run.max_speed*3.6),game.run.max_combo],Vector2(720,552),16,muted_ink)
		button("restart","再次出发     →",Rect2(493,585,454,62),true)
		button("menu","返回首页",Rect2(493,665,216,48))
		button("history","每局记录",Rect2(731,665,216,48))

func draw_help() -> void:
	draw_rect(Rect2(0,0,1440,900),Color(0.015,0.04,0.07,0.76))
	panel(Rect2(280,120,880,660),Color(0.035,0.09,0.14,0.98),Color(1,1,1,0.18),21)
	txt("雪岭指南",Vector2(324,185),34,ink)
	txt("保持节奏，每一次稳稳落地都会带来回报。",Vector2(324,222),18,muted_ink)
	line(Vector2(324,248),Vector2(1116,248))
	var rows=[
		["空格 / 鼠标左键 / 触屏","按下起跳；在空中按住后空翻；松开停止翻转"],
		["连翻与连击","成功落地后加速；多翻奖励更高；5 秒内衔接延续连击"],
		["障碍与背景岩石","橙色叹号和描边标记障碍；远景岩石没有碰撞"],
		["木屋 / 山洞顶部","木屋随机换乘；洞顶可以落地、滑行和再次起跳"],
		["不同载具","企鹅翻转快、摩托最慢、雪人不能翻；动物可上车"],
		["老鹰 / 雪崩","鹰按住上升松开下降；约三次失误后雪崩近身追击"],
		["P / ESC · R · N · F · M","暂停 · 重新出发 · 昼夜 · 全屏 · 声音"],
		["Q / H / F3","切换画质 · 操作指南 · 显示帧率"]
	]
	for i in range(rows.size()):
		var y=281+i*49
		txt(rows[i][0],Vector2(326,y),16,gold)
		txt(rows[i][1],Vector2(595,y),16,ink)
	button("close_help","知道了",Rect2(574,699,292,52),true)

func draw_history() -> void:
	draw_rect(Rect2(0,0,1440,900),Color(0.015,0.04,0.07,0.82))
	panel(Rect2(180,90,1080,730),Color(0.035,0.09,0.14,0.98),Color(1,1,1,0.18),21)
	txt("每局滑行记录",Vector2(225,151),32,ink)
	txt("距离逐局保存 · 包含训练、重开与退出 · 时间为北京时间",Vector2(225,191),16,muted_ink)
	line(Vector2(225,216),Vector2(1215,216))
	var xs=[225,500,695,880,1040]
	for i in range(5): txt(["开始时间","滑行距离","持续时间","模式","结束方式"][i],Vector2(xs[i],251),16,gold)
	var rows=game.history_data.entries
	var statuses={"in_progress":"未结算","avalanche":"雪崩追上","restart":"重新出发","menu":"返回首页","quit":"退出窗口"}
	if rows.is_empty(): center("还没有记录，开始一次远征吧。",Vector2(720,446),23,muted_ink)
	for i in range(rows.size()):
		var row=rows[i]
		var y=301+i*48
		var date=Time.get_datetime_string_from_unix_time(int(row.timestamp)+8*3600).replace("T"," ")
		txt(date,Vector2(xs[0],y),15,ink)
		txt("%.1f m"%row.distance,Vector2(xs[1],y),20,gold)
		txt("%02d:%02d"%[int(row.duration)/60,int(row.duration)%60],Vector2(xs[2],y),17,ink)
		txt("训练" if row.training else ("月夜" if row.get("night",false) else "晨光"),Vector2(xs[3],y),16,ink)
		txt(statuses[row.status],Vector2(xs[4],y),16,muted_ink)
		line(Vector2(225,y+14),Vector2(1215,y+14),Color(1,1,1,0.07))
	button("history_prev","上一页",Rect2(225,718,166,49))
	button("history_next","下一页",Rect2(410,718,166,49))
	center("第 %d 页  ·  共 %d 局"%[game.history_page+1,game.history_data.total],Vector2(760,751),16,muted_ink)
	button("close_history","返回游戏",Rect2(1000,718,215,49),true)
