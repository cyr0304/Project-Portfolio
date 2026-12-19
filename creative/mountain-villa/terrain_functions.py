def noise_at(x, y, freq, seed=7.5):
    return mn.noise(Vector((x*freq,y*freq,seed)))


def ground(x, y):
    west = max(0,-x-11.51)
    east = max(0,x-11.53)
    front = max(0,-y-9.22)
    rear = max(0,y-7.15)
    land = -2.86 + .70*exp(-((x+11)/7)**2)
    land += min(west,19)*(.42+.15*sin(.17*y))*(.35+.65*exp(-((y-2.0)/16)**2))
    land -= min(east,30)**.95*1.13 + .30*max(0,east-30)
    land -= min(front,23)**.88*(1.11+.16*sin(x*.41)) + .27*max(0,front-23)
    land += min(rear,15)*(.11-.20*sin(.10*(x+2))) - .32*max(0,rear-15)
    recede = min(1,max(0,(y-16)/28))
    land = land*(1-recede**1.35)-22.4*recede**1.35
    edge = min(1,(west+east+front+rear)*.55)
    land += (.20+edge*1.56)*noise_at(x,y,.27)
    land += (.11+edge*.67)*noise_at(x+9,y-7,.65)
    land += (.05+edge*.24)*noise_at(x,y,1.59,10.2)
    return land


AX, AY = .823, .568
DX, DY = -.568, .823
RIDGES = [
    ("01 · Pine foothills",73,49,118,-38.4,
     [(-104,36,38),(-68,44,33),(-35,33,28),(16,22,31),(56,34,28),(95,42,31)],2.15,0.6),
    ("02 · Glacial ridge",150,64,156,-43.5,
     [(-143,51,39),(-85,47,45),(-48,49,35),(3,34,32),(32,42,29),(71,51,35),(126,48,48)],4.1,4.2),
    ("03 · Slate summits",249,82,226,-48.8,
     [(-191,54,74),(-122,58,51),(-64,53,46),(-20,50,42),(34,56,37),(94,49,45),(147,60,45),(210,52,53)],4.6,9.6),
    ("04 · Blue divide",358,93,275,-51.8,
     [(-229,58,66),(-154,56,62),(-93,64,56),(-31,62,53),(34,64,53),(100,59,60),(160,61,61),(236,64,59)],4.3,14.5),
]


def ridge_height(u, d, specification):
    name, center, width, span, floor, peaks, jag, seed = specification
    spine = center+8.1*sin(u*.051+seed)+6.9*sin(u*.024-seed)+4.6*noise_at(u,center,.048,seed)
    distance = abs(d-spine)
    spread = width*(.57+.43*(.5+.5*sin(u*.076+seed+1.1)))
    cut = max(0,1-distance/spread)
    hills = [height*exp(-((u-mid)/radius)**2*.71) for mid,height,radius in peaks]
    skyline = max(hills)+.13*(sum(hills)-max(hills))
    serration = .54*noise_at(u,center,.119,seed)+.26*noise_at(u,center,.28,seed)
    falloff = cut**1.12
    channels = mn.ridged_multi_fractal(Vector((u*.081,d*.052,seed)),.81,2.05,4,1.0,1.65)
    spur = 1.6*noise_at(u,d,.088,seed)+.5*noise_at(u,d,.21,seed)
    return floor+falloff*(skyline+jag*serration)+(channels-.82)*jag*cut+spur*min(.9,cut)
