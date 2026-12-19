shell = renew("01 · Architecture")
glass = renew("02 · Glazing and screens")
terrace = renew("03 · Terrace and infinity pool")
rng = random.Random(108)
stone_mats = ["Ashlar | fog","Ashlar | charcoal","Ashlar | lichen","Ashlar | mica","Ashlar | shadow"]
lime_mats = ["Limestone | ivory","Limestone | dune","Limestone | pearl","Limestone | smoke","Limestone | oat"]
dark = "Metal | charcoal"
bronze = "Metal | anodized bronze"


def masonry(name, coll, x0, x1, y0, y1, z0, z1, course, width, faces, bed=True):
    if bed:
        box(name+" · bed",coll,((x0+x1)/2,(y0+y1)/2,(z0+z1)/2),
            (x1-x0-.11,y1-y0-.11,z1-z0),"Deep grout",.017)
    stones = batch()
    rows = int(round((z1-z0)/course))
    for row in range(rows):
        dz = (z1-z0)/rows
        z = z0 + dz*(row+.5)
        for face in faces:
            along_x = face in ("front","rear")
            start,end = (x0,x1) if along_x else (y0+.065,y1-.065)
            while start < end-.035:
                seg = min(end-start,rng.uniform(*width))
                if end-start-seg < width[0]*.57:
                    seg = end-start
                thick = rng.uniform(.11,.175)
                section = start+seg/2
                if along_x:
                    pt = (section,(y0+.022 if face == "front" else y1-.022),z+rng.uniform(-.009,.009))
                    size = (seg-.016,thick,dz-rng.uniform(.012,.026))
                else:
                    pt = ((x0+.023 if face == "west" else x1-.023),section,z+rng.uniform(-.009,.009))
                    size = (thick,seg-.016,dz-rng.uniform(.012,.026))
                block(stones,pt,size,rng.choices(range(5),(33,12,24,22,9))[0],irregular=.016,rng=rng)
                start += seg
    finish(name+" · split stone courses",coll,stones,stone_mats,.024)


def pave(name, rect, elevation, step=(1.24,.74)):
    x0,x1,y0,y1 = rect
    box(name+" · bed",terrace,((x0+x1)/2,(y0+y1)/2,elevation-.245),
        (x1-x0,y1-y0,.39),"Concrete | shadow joint",.013)
    pavers = batch()
    ny = max(1,round((y1-y0)/step[1]))
    for row in range(ny):
        dy = (y1-y0)/ny
        start = x0
        first = step[0] if row%2 == 0 else step[0]*.5
        while start < x1-.03:
            dx = min(x1-start,first)
            if x1-start-dx < .15:
                dx = x1-start
            block(pavers,(start+dx/2,y0+dy*(row+.5),elevation-.032),
                  (dx-.011,dy-.010,.064),rng.choices(range(5),(42,14,25,8,11))[0])
            start += dx
            first = step[0]
    finish(name+" · honed limestone",terrace,pavers,lime_mats,.009)


def fascia(name, x0, x1, y0, y1, z, glazed=False):
    box(name+" · cantilever",shell,((x0+x1)/2,(y0+y1)/2,z+.164),
        (x1-x0,y1-y0,.328),"Concrete | sandblasted",.025)
    box(name+" · drip edge",shell,((x0+x1)/2,(y0+y1)/2,z+.334),
        (x1-x0+.038,y1-y0+.038,.052),"Roof | standing seam zinc",.015)
    soffit = batch()
    n = round((y1-y0)/.168)
    for i in range(n):
        d = (y1-y0)/n
        block(soffit,((x0+x1)/2,y0+d*(i+.5),z-.016),
              (x1-x0-.065,d-.005,.039),rng.choices((0,1),(8,2))[0])
    finish(name+" · white oak soffit",shell,soffit,["Oak | honey","Oak | toasted"],.003)
    if glazed:
        for i in range(9):
            x = x0+.9+i*(x1-x0-1.8)/8
            cyl("Soffit · dark recessed bezel",shell,(x,y0+.52,z-.047),.056,.025,dark,.005,18)
            cyl("Soffit · warm lens",shell,(x,y0+.52,z-.062),.040,.008,"Light | warm opal",.002,18)


def glazing(name, line, elev, fixed, front=True, openings=()):
    lo, hi = elev
    rails = batch()
    c = (line[0]+line[-1])/2
    span = line[-1]-line[0]
    for z in (lo+.035,hi-.03):
        p = (c,fixed,z) if front else (fixed,c,z)
        size = (span+.05,.12,.069) if front else (.12,span+.05,.069)
        block(rails,p,size)
    for position in line:
        p = (position,fixed,(lo+hi)/2) if front else (fixed,position,(lo+hi)/2)
        size = (.062,.123,hi-lo) if front else (.123,.062,hi-lo)
        block(rails,p,size)
    finish(name+" · extruded frames",glass,rails,[dark],.006)
    for i,(u,v) in enumerate(zip(line,line[1:])):
        if i in openings:
            continue
        a,b = u+.025,v-.025
        if front:
            coords = [(a,fixed,lo+.055),(b,fixed,lo+.055),(b,fixed,hi-.05),(a,fixed,hi-.05)]
        else:
            coords = [(fixed,a,lo+.055),(fixed,b,lo+.055),(fixed,b,hi-.05),(fixed,a,hi-.05)]
        pane(name+" · low iron %02d"%(i+1),glass,coords)
        if i%3 == 1:
            if front:
                box("Sliding panel · bronze pull",glass,(v-.085,fixed-.078,lo+1.06),(.022,.03,.27),bronze,.009)
            else:
                box("Sliding panel · bronze pull",glass,(fixed+.078,v-.085,lo+1.06),(.03,.022,.27),bronze,.009)


def guard(name, lo, hi, fixed, z, front=True):
    rails = batch()
    n = max(1,round((hi-lo)/1.61))
    for i in range(n+1):
        t = lo+(hi-lo)*i/n
        p = (t,fixed,z+.47) if front else (fixed,t,z+.47)
        block(rails,p,(.042,.042,.97))
        if i < n:
            a,b = t+.024,t+(hi-lo)/n-.024
            if front:
                co = [(a,fixed,z+.085),(b,fixed,z+.085),(b,fixed,z+.94),(a,fixed,z+.94)]
            else:
                co = [(fixed,a,z+.085),(fixed,b,z+.085),(fixed,b,z+.94),(fixed,a,z+.94)]
            pane(name+" · glass",glass,co)
    center = ((lo+hi)/2,fixed,z+.98) if front else (fixed,(lo+hi)/2,z+.98)
    dim = (hi-lo+.046,.042,.039) if front else (.042,hi-lo+.046,.039)
    block(rails,center,dim)
    finish(name+" · slim rails",glass,rails,[dark],.007)


# Foundation and modular paved bands meet the pool at the same grade.
masonry("Cliff podium",terrace,-11.54,11.50,-9.21,7.24,-3.36,-.71,.315,(.54,1.72),("front","east","west"),False)
box("Podium · front bed",terrace,(-.02,-9.106,-1.972),(23.0,.195,2.55),"Deep grout",.012)
for x in (-11.44,11.40):
    box("Podium · side bed",terrace,(x,-.88,-1.972),(.19,16.50,2.55),"Deep grout",.012)
box("Sun deck · shadow reveal",terrace,(-7.54,-8.945,-.468),(8.01,.18,.53),
    "Concrete | shadow joint",.013)
# The slab below the pool floor leaves the basin open.
box("Structural raft",terrace,(-.02,-.83,-1.96),(23.0,16.31,.49),"Concrete | shadow joint",.021)
slab = batch()
block(slab,(-7.52,-.86,-.36),(8.05,16.46,.21))
block(slab,(3.98,2.13,-.36),(15.0,10.48,.21))
block(slab,(11.22,-5.95,-.36),(.63,5.82,.21))
finish("Terrace · floating slab",terrace,slab,["Concrete | sandblasted"],.021)
pave("Sun deck",(-11.59,-3.53,-9.04,-2.87),0)
pave("Main terrace",(-11.59,11.53,-2.87,.38),0)
pave("East promenade",(6.55,11.53,.38,7.29),0)
pave("West passage",(-11.59,-11.08,.38,7.30),0,(.5,.85))
pave("Pool service edge",(10.94,11.53,-8.88,-2.87),0,(.60,.80))
box("Front arrival · continuous flush threshold",terrace,(-1.85,.402,.017),(16.75,.17,.054),
    "Limestone | pearl",.008)
guard("Sun deck balustrade",-11.38,-3.69,-8.95,.006)
guard("East drop balustrade",-8.74,3.43,11.45,.006,False)

# Skimmerless overflow pool and wide underwater steps.
px0, px1, py0, py1 = -3.32,10.73,-8.82,-3.09
cx,cy = (px0+px1)/2,(py0+py1)/2
box("Basin · sea glass mosaic",terrace,(cx,cy,-1.62),(px1-px0+.32,py1-py0+.24,.19),"Pool | sea glass mosaic",.013)
for x in (px0-.105,px1+.105):
    box("Basin · ceramic side wall",terrace,(x,cy,-.79),(.21,py1-py0+.26,1.56),"Pool | patinated ceramic",.01)
    box("Coping · solid limestone",terrace,(x,cy,.011),(.22,py1-py0+.16,.082),"Limestone | pearl",.015)
box("Basin · ceramic garden wall",terrace,(cx,py1+.113,-.79),(px1-px0,.226,1.56),"Pool | patinated ceramic",.008)
box("Coping · garden edge",terrace,(cx,py1+.106,.013),(px1-px0+.22,.234,.081),"Limestone | pearl",.014)
box("Infinity edge · dressed basalt",terrace,(cx,py0-.059,-.87),(px1-px0+.16,.16,1.45),"Pool | dark weir stone",.009)
box("Weir · polished lip",terrace,(cx,py0-.098,-.158),(px1-px0+.045,.094,.049),"Basalt | honed",.011)
box("Overflow · catch channel",terrace,(cx,py0-.19,-.686),(px1-px0+.18,.335,.084),"Pool | dark weir stone",.012)
box("Overflow · outer rim",terrace,(cx,py0-.346,-.65),(px1-px0+.20,.12,.26),"Concrete | sandblasted",.016)
box("Overflow · film over basalt",terrace,(cx,py0-.148,-.419),(px1-px0+.007,.018,.519),"Water | overflow curtain",.005)
for i in range(4):
    end = px1-.38*i
    start = end-.44
    top = -.36-.285*i
    box("Pool · submerged stair %d"%(i+1),terrace,((start+end)/2,cy,(-1.54+top)/2),
        (.44,py1-py0-.055,top+1.54),"Pool | sea glass mosaic",.016)
    box("Pool · stair nosing",terrace,(start+.038,cy,top+.005),(.062,py1-py0-.07,.012),
        "Pool | patinated ceramic",.004)
for x in (-1.35,2.1,5.55,9.0):
    fixture = cyl("Basin · flush bronze bezel",terrace,(x,py1-.012,-.42),.080,.036,bronze,.008,20)
    fixture.rotation_euler.x = pi/2
    fixture = cyl("Basin · underwater luminaire",terrace,(x,py1-.035,-.42),.059,.012,"Light | pool lens",.003,20)
    fixture.rotation_euler.x = pi/2
    light("Basin · turquoise wash",terrace,(x,py1-.12,-.48),(x,py1-1.5,-.96),"AREA",19,"B6FFF4",.20)

verts, faces = [], []
nx, ny = 138, 57
for j in range(ny+1):
    y = py0-.114+(py1-py0+.124)*j/ny
    for i in range(nx+1):
        x = px0+.006+(px1-px0-.012)*i/nx
        phase = mn.noise(Vector((.53*x,1.7*y,3.3)))
        z = -.123+.009*sin(7.0*y+1.9*x+3*phase)+.003*sin(11*x-9*y)+.003*phase
        verts.append((x,y,z))
for j in range(ny):
    for i in range(nx):
        k = j*(nx+1)+i
        faces.append((k,k+1,k+nx+2,k+nx+1))
mesh("Pool · rippled continuous surface",terrace,verts,faces,["Water | wind over the infinity edge"],smooth=True)

# Stacked living volumes, with stone anchoring a wall of low-iron glass.
box("Ground floor · structural mat",shell,(-2.26,3.75,-.185),(17.61,6.76,.5),
    "Concrete | sandblasted",.025)
boards = batch()
for i in range(35):
    y = .50+i*.184
    block(boards,(-2.26,y,.066),(17.46,.181,.047),rng.choices((0,1),(7,3))[0])
finish("Living level · oiled oak boards",shell,boards,["Oak | honey","Oak | toasted"],.003)
box("Lower level · rear enclosure",shell,(-2.11,6.78,1.64),(17.16,.21,3.10),"Plaster | shell",.021)
box("Lower level · east pier",shell,(6.45,6.02,1.64),(.22,1.59,3.10),"Oak | vertical",.017)
box("Lower level · service core",shell,(-10.32,5.55,1.64),(1.49,2.68,3.10),"Plaster | shell",.015)
fascia("Living pavilion roof",-11.70,7.68,-1.47,7.58,3.21,True)
glazing("Living pavilion · valley elevation",[-9.47,-7.37,-5.33,-3.29,-1.26,.79,2.84,4.84,6.44],
        (.087,3.16),.414,True,(4,))
glazing("Living pavilion · east return",[.412,2.03,3.61,5.23],(.087,3.16),6.446,False)
box("Opening · oak sill track",glass,(-.235,.421,.109),(2.1,.11,.029),bronze,.003)

box("Upper level · rear enclosure",shell,(-6.46,6.68,4.96),(9.64,.20,2.75),"Plaster | shell",.021)
box("Upper level · west enclosure",shell,(-11.05,4.46,4.96),(.25,4.40,2.75),"Oak | vertical",.018)
box("Upper level · oak floor",shell,(-6.40,3.55,3.61),(9.59,6.34,.13),"Oak | honey",.015)
box("Upper balcony · recessed plinth",shell,(-5.99,-.455,3.52),(10.01,1.83,.193),"Concrete | sandblasted",.018)
balcony = batch()
for i in range(59):
    block(balcony,(-10.92+i*.167,-.46,3.638),(.16,1.80,.049),rng.choices((0,1),(8,2))[0])
finish("Upper balcony · spaced teak boards",shell,balcony,["Teak | exposed","Oak | toasted"],.004)
fascia("Upper pavilion roof",-12.12,-.94,-.38,7.27,6.345)
masonry("Hearth and chimney",shell,-11.18,-9.49,.38,3.80,.036,7.28,.196,(.26,.90),
        ("front","west","east","rear"))
box("Chimney · zinc coping",shell,(-10.335,2.085,7.323),(1.90,3.67,.13),"Roof | standing seam zinc",.023)
for x in (-10.66,-10.05):
    box("Chimney · flue outlet",shell,(x,2.39,7.425),(.49,1.23,.15),dark,.023)
glazing("Upper suite · valley elevation",[-9.44,-7.76,-6.13,-4.59,-3.03,-1.63],
        (3.67,6.29),.454)
glazing("Upper suite · east return",[.455,2.48,4.59,6.59],(3.67,6.29),-1.628,False)
guard("Upper balcony balustrade",-10.9,-1.10,-1.32,3.652)
guard("Upper balcony · end return",-1.32,.44,-1.10,3.652,False)

screen = batch()
for k in range(25):
    x = -9.43+k*.137
    block(screen,(x,.231,4.984),(.039,.195,2.618),rng.choices((0,1),(8,2))[0],radians(11))
for k in range(14):
    y = 4.72+k*.127
    block(screen,(-1.45,y,4.984),(.21,.035,2.618),rng.choices((0,1),(8,2))[0],radians(9))
for k in range(15):
    y = 5.25+k*.113
    block(screen,(6.60,y,1.622),(.20,.039,3.06),rng.choices((0,1),(8,2))[0],radians(10))
finish("Vertical solar screens · oak fins",glass,screen,["Oak | vertical","Oak | toasted"],.007)

# Crisp roof seams and an inset alpine roof garden.
roof_seams = batch()
for i in range(17):
    block(roof_seams,(-11.96+i*.67,3.44,6.738),(.018,7.58,.034))
for i in range(12):
    block(roof_seams,(-.78+i*.71,.687,3.604),(.018,4.25,.036))
finish("Standing seam · shadow lines",shell,roof_seams,["Roof | standing seam zinc"],.005)
box("Green roof · inset border",shell,(2.96,4.70,3.65),(8.30,4.63,.123),dark,.023)
box("Green roof · substrate",shell,(2.96,4.70,3.722),(8.13,4.46,.046),"Soil | pebbles",.018)
roof_path = batch()
for i in range(8):
    block(roof_path,(-.70+.433*i,4.25,3.762),(.411,.94,.067),i%3)
finish("Green roof · stone treads",shell,roof_path,lime_mats[:3],.012)

# Low walls, the east entry stair, and lit deck edges.
for x,y,sx,sy in ((-10.89,-3.32,.87,3.36),(8.83,2.62,3.48,1.06),(9.54,5.58,2.68,1.08)):
    box("Planter · limestone curb",terrace,(x,y,.18),(sx,sy,.36),"Limestone | dune",.024)
    box("Planter · growing bed",terrace,(x,y,.367),(sx-.19,sy-.19,.035),"Soil | pebbles",.014)
for i in range(6):
    y = 3.35+i*.53
    top = .11+i*.143
    box("Arrival stair · solid limestone %02d"%(i+1),terrace,(8.17,y,top/2),(2.26,.539,top),
        "Limestone | pearl",.015)
    box("Arrival stair · bronze and warm step light",terrace,(8.17,y-.273,top-.057),
        (1.92,.011,.016),"Light | recessed linear",.003)
box("Entrance landing",terrace,(8.17,6.77,.418),(2.26,1.84,.83),"Limestone | pearl",.023)
box("Waterline · concealed terrace light",terrace,(-7.51,-8.982,-.22),(7.9,.018,.027),
    "Light | recessed linear",.005)
box("Waterline · concealed terrace light",terrace,(cx,py0-.385,-.783),(px1-px0,.013,.021),
    "Light | recessed linear",.004)

print("Built shell, glazing, paved terraces and a %0.1f m infinity pool"%(px1-px0))
