inside = renew("04 · Furniture and styling")
outdoor = renew("04b · Outdoor living")
rng = random.Random(707)
oak = "Oak | honey"
walnut = "Walnut | oiled"
teak = "Teak | exposed"
metal = "Metal | charcoal"
bronze = "Metal | anodized bronze"
oat = "Linen | oat"
chalk = "Linen | chalk"
sage = "Textile | sage"
clay = "Textile | clay"
black = "Basalt | honed"


def lathe(name, coll, origin, profile, mat, sides=32):
    verts, faces = [], []
    x,y,z = origin
    for radius,h in profile:
        for i in range(sides):
            phi = i*2*pi/sides
            verts.append((x+radius*cos(phi),y+radius*sin(phi),z+h))
    for j in range(len(profile)-1):
        for i in range(sides):
            ni = (i+1)%sides
            a = j*sides
            faces.append((a+i,a+ni,a+ni+sides,a+i+sides))
    faces.append(tuple(range(sides-1,-1,-1)))
    return mesh(name,coll,verts,faces,[mat],smooth=True)


def pillow(name, coll, pos, dim, mat, yaw=0, tilt=0):
    ob = box(name,coll,pos,dim,mat,min(dim)*.45,yaw,5)
    ob.rotation_euler.x = tilt
    return ob


def stem(name, coll, points, r, mat):
    return curve(name,coll,points,r,mat)


def vase(name, coll, pos, width, height, mat):
    return lathe(name,coll,pos,[(width*a,height*b) for a,b in
        [(.65,0),(.89,.06),(1,.31),(.94,.51),(.69,.71),(.39,.81),
         (.31,.94),(.38,.99),(.33,1),(.27,.97),(.27,.83)]],mat)


def pendant(name, x,y,z,zmax,r):
    cyl(name+" · canopy",inside,(x,y,zmax-.025),r*.47,.050,bronze,.007,22)
    cyl(name+" · suspension",inside,(x,y,(zmax+z)/2),.008,zmax-z,bronze,.002,12)
    sphere(name+" · opal",inside,(x,y,z),(r,r,r*.85),"Light | warm opal")
    cyl(name+" · brass collar",inside,(x,y,z+r*.76),r*.31,.095,bronze,.009,22)
    light(name+" · luminous pool",inside,(x,y,z-.075),(x,y,z-1),"POINT",13,"FFD9AF",r*.8)


def chair(name, coll, x,y,z,ang):
    pos = (x,y,z)
    buf = batch()
    for dx in (-.20,.20):
        for dy in (-.18,.18):
            tube(buf,local(pos,ang,dx*1.16,dy*1.24,.02),local(pos,ang,dx,dy,.46),
                 .018,.028,sides=10)
    for dx in (-.205,.205):
        tube(buf,local(pos,ang,dx,.162,.405),local(pos,ang,dx,.245,.80),.023,.023,sides=10)
    finish(name+" · oak joinery",coll,buf,[walnut],.004,True)
    box(name+" · rounded seat",coll,local(pos,ang,0,0,.468),(.513,.473,.09),oat,.040,ang,4)
    back_v,back_f = [],[]
    for i in range(14):
        dx = -.254+.508*i/13
        dy = .263-.087*(abs(dx)/.254)**1.9
        for h in (.665,.849-.04*(abs(dx)/.254)**2):
            back_v.append(local(pos,ang,dx,dy,h))
    for i in range(13):
        back_f.append((i*2,i*2+2,i*2+3,i*2+1))
    back = mesh(name+" · bent oak back",coll,back_v,back_f,[walnut],smooth=True)
    mod = back.modifiers.new("Laminated oak shell","SOLIDIFY")
    mod.thickness = .037
    bevel(back,.016,3)


# Conversation group and hearth.
box("Living room · woven rug",inside,(-6.12,2.87,.108),(5.54,3.73,.027),oat,.010)
edge = batch()
for side in (-1,1):
    block(edge,(-6.12,2.87+1.817*side,.125),(5.37,.022,.006))
    block(edge,(-6.12+2.712*side,2.87,.125),(.022,3.64,.006))
finish("Living room · rug binding",inside,edge,["Textile | graphite"],.002)
box("Conversation sofa · recessed oak base",inside,(-6.07,3.65,.249),(4.12,1.04,.25),walnut,.052)
box("Conversation sofa · upholstered deck",inside,(-6.07,3.63,.387),(4.24,1.15,.25),oat,.097,segments=4)
box("Conversation sofa · continuous back",inside,(-6.07,4.11,.707),(4.25,.268,.74),oat,.128,segments=5)
for x in (-8.10,-4.04):
    box("Conversation sofa · arm",inside,(x,3.63,.578),(.249,1.10,.49),oat,.104,segments=5)
for i in range(3):
    x = -7.36+1.30*i
    pillow("Conversation sofa · seat",inside,(x,3.54,.525),(1.27,.88,.182),chalk)
    pillow("Conversation sofa · loose back",inside,(x,3.996,.807),(1.239,.191,.536),chalk,0,-.17)
for i,(x,mat) in enumerate(((-7.63,sage),(-7.13,clay),(-4.63,sage))):
    pillow("Conversation sofa · scatter cushion",inside,(x,3.73,.773),(.45,.213,.457),mat,
           -.16 if i%2==0 else .13,-.25)

for j,(x,y,a) in enumerate(((-8.14,1.98,-.65),(-3.94,2.05,.70))):
    chair("Fireside chair %d"%(j+1),inside,x,y,.105,a+pi)
    pillow("Fireside chair · bolster",inside,local((x,y,.105),a,0,-.20,.61),(.30,.142,.238),sage,a,.15)

low = cyl("Coffee table · sculpted base",inside,(-6.13,2.05,.29),.405,.32,black,.044,48,.48)
low.scale.x = 1.32
slab = cyl("Coffee table · soft oval top",inside,(-6.13,2.05,.483),.534,.108,black,.039,64)
slab.scale.x = 1.73
for i in range(3):
    box("Coffee table · book cover",inside,(-6.37,1.98,.549+i*.039),(.42,.272,.037),
        (sage,clay,walnut)[i],.011,i*.10-.14)
    box("Coffee table · cut pages",inside,(-6.37,1.98,.551+i*.039),(.407,.273,.024),
        "Paper | ivory",.006,i*.10-.14)
vase("Coffee table · ceramic bud vase",inside,(-5.72,2.24,.54),.079,.218,"Ceramic | chalk")
stem("Coffee table · dried branch",inside,[(-5.72,2.24,.72),(-5.76,2.25,.89),(-5.80,2.22,.96)],.005,walnut)

box("Hearth · thick basalt bench",inside,(-9.07,1.89,.29),(.83,2.78,.273),black,.034)
box("Hearth · firebox glass surround",inside,(-9.451,1.94,.786),(.092,1.67,.605),metal,.017)
box("Hearth · heat darkened firebrick",inside,(-9.397,1.94,.78),(.019,1.49,.441),black,.006)
embers = batch()
for i in range(22):
    y = 1.27+.062*i
    ellipse(embers,(-9.376,y,.62+rng.uniform(-.008,.028)),
            (.010,rng.uniform(.025,.058),rng.uniform(.024,.057)),i%2,9,5)
finish("Hearth · glimmering embers",inside,embers,["Light | ember","Textile | clay"],smooth=True)

# Built-in display wall and the reading lamp.
shelves = batch()
for z in (.255,1.11,1.78,2.44):
    block(shelves,(-6.37,6.43,z),(5.28,.54,.061))
for x in (-9.01,-7.70,-6.38,-5.06,-3.73):
    block(shelves,(x,6.58,1.38),(.067,.316,2.36))
finish("Living · oak display shelves",inside,shelves,[walnut],.010)
books = batch()
for z in (.283,1.143,1.813):
    for start in (-8.78,-7.24,-5.95,-4.78):
        x = start
        for i in range(rng.randint(3,6)):
            width = rng.uniform(.045,.112)
            h = rng.uniform(.19,.38)
            block(books,(x+width/2,6.31,z+h/2),(width,.238,h),rng.randrange(5))
            x += width+.016
finish("Living · books on built-ins",inside,books,[oat,sage,clay,walnut,black],.004)
for x,z,mat in ((-8.09,1.817,"Ceramic | chalk"),(-6.7,2.474,"Ceramic | forest"),
                (-4.12,1.817,"Ceramic | charcoal"),(-7.28,2.47,"Ceramic | forest")):
    vase("Living · studio pottery",inside,(x,6.36,z),.133,.32,mat)

cyl("Reading lamp · basalt foot",inside,(-3.49,4.2,.154),.26,.084,black,.013)
stem("Reading lamp · curved bronze",inside,
     [(-3.49,4.2,.176),(-3.49,4.2,1.59),(-3.52,4.2,1.77),
      (-3.63,4.2,1.92),(-3.79,4.2,1.99),(-3.99,4.2,2.00)],.020,bronze)
cyl("Reading lamp · shade",inside,(-3.99,4.2,1.926),.193,.13,bronze,.016,32,.112)
sphere("Reading lamp · diffuser",inside,(-3.99,4.2,1.859),(.128,.128,.034),"Light | warm opal")

# Dining pavilion and kitchen.
box("Dining table · solid walnut oval",inside,(2.63,2.94,.865),(3.08,1.15,.106),walnut,.048,segments=5)
for x in (1.64,3.62):
    box("Dining table · folded bronze trestle",inside,(x,2.94,.468),(.10,.78,.73),bronze,.028)
for x in (1.69,2.64,3.58):
    chair("Dining chair",inside,x,2.02,.096,pi)
    chair("Dining chair",inside,x,3.85,.096,0)
for x in (1.55,2.62,3.69):
    pendant("Dining pendant",x,2.93,2.20,3.168,.133)
vase("Dining · dark glazed centerpiece",inside,(2.71,2.92,.922),.148,.285,"Ceramic | forest")
for x,y in ((2.46,3.02),(3.26,2.76),(1.93,2.73)):
    cyl("Dining · stoneware plate",inside,(x,y,.932),.113,.02,"Ceramic | chalk",.008,28)
    cyl("Dining · stoneware cup",inside,(x+.126,y+.120,.969),.035,.087,"Ceramic | forest",.008,22)

box("Kitchen · cabinet wall",inside,(2.91,6.47,1.38),(6.52,.55,2.57),walnut,.027)
cab = batch()
for i in range(13):
    x = -.02+i*.480
    block(cab,(x,6.162,.50),(.459,.092,.79),i%3)
    block(cab,(x,6.146,2.39),(.459,.102,.625),i%3)
finish("Kitchen · flush oak drawer fronts",inside,cab,[oak,walnut,"Oak | toasted"],.008)
box("Kitchen · honed basalt backsplash",inside,(2.92,6.145,1.49),(6.07,.077,.914),black,.009)
box("Kitchen · under-cabinet warm line",inside,(2.92,6.074,1.95),(5.98,.033,.032),
    "Light | recessed linear",.008)
box("Kitchen · stone counter",inside,(2.92,6.01,.961),(6.14,.675,.101),black,.020)
box("Kitchen island · floating basalt",inside,(3.14,5.14,1.003),(3.47,.83,.093),black,.018)
box("Kitchen island · walnut body",inside,(3.14,5.17,.515),(3.28,.71,.88),walnut,.023)
reed = batch()
for i in range(37):
    block(reed,(1.55+i*.088,4.801,.53),(.052,.045,.851),i%2)
finish("Kitchen island · milled oak reeding",inside,reed,[oak,"Oak | toasted"],.009)
box("Kitchen island · dark undermount basin",inside,(3.83,5.17,1.052),(.52,.335,.020),metal,.025)
stem("Kitchen island · gooseneck",inside,[(4.17,5.27,1.05),(4.17,5.27,1.34),(4.12,5.26,1.42),
     (4.04,5.22,1.45),(3.94,5.19,1.43),(3.91,5.18,1.37)],.016,bronze)
vase("Kitchen island · water jug",inside,(2.50,5.14,1.053),.095,.29,"Ceramic | chalk")

# Upper suite.
box("Upper suite · fine wool rug",inside,(-4.84,3.59,3.691),(3.82,4.15,.030),oat,.011)
box("Upper suite · low upholstered platform",inside,(-4.89,3.85,3.865),(2.31,2.52,.345),walnut,.078,segments=4)
pillow("Upper suite · mattress",inside,(-4.89,3.82,4.085),(2.17,2.31,.286),chalk)
pillow("Upper suite · low linen headboard",inside,(-4.89,5.066,4.23),(2.58,.292,1.08),oat)
pillow("Upper suite · folded duvet",inside,(-4.89,3.54,4.245),(2.24,1.74,.20),chalk)
pillow("Upper suite · sage throw",inside,(-4.89,3.04,4.345),(2.27,.72,.084),sage)
for x in (-5.46,-4.32):
    pillow("Upper suite · down pillow",inside,(x,4.64,4.36),(.87,.50,.183),chalk,0,.20)
    pillow("Upper suite · reading cushion",inside,(x,4.39,4.405),(.45,.252,.19),oat,0,.20)
for x in (-6.55,-3.24):
    cyl("Upper suite · pedestal nightstand",inside,(x,4.76,3.946),.324,.50,walnut,.026,32,.25)
    cyl("Upper suite · lamp stem",inside,(x,4.76,4.384),.025,.42,bronze,.006,18)
    cyl("Upper suite · opal lamp",inside,(x,4.76,4.611),.16,.21,"Light | warm opal",.028,32,.112)
    light("Upper suite · bedside glow",inside,(x,4.76,4.626),(x,4.6,3.8),"POINT",10,"FFDDB2",.14)
chair("Upper suite · view chair",inside,-2.55,1.39,3.673,-1.25)
cyl("Upper suite · view chair side table",inside,(-3.40,1.47,3.93),.254,.51,black,.032,32,.22)
vase("Upper suite · raku",inside,(-3.40,1.47,4.187),.078,.178,"Ceramic | chalk")

def curtain(name, x,y,width,angle):
    verts, faces = [],[]
    for j in range(17):
        h = j/16
        for i in range(58):
            u = i/57
            dx = width*u*(1-.075*h)
            dy = (.042+.034*h)*sin(u*19*pi+.24*sin(3*h))+.065*cos(u*pi)*(1-h)
            p = local((x,y,3.745),angle,dx,dy,2.465*h+.018*sin(15*pi*u)*(1-h)**3)
            verts.append(p)
    for j in range(16):
        for i in range(57):
            k = j*58+i
            faces.append((k,k+1,k+59,k+58))
    return mesh(name,inside,verts,faces,[chalk],smooth=True)

curtain("Upper suite · linen curtain left",-7.15,.613,.73,0)
curtain("Upper suite · linen curtain east",-1.819,4.63,1.15,pi/2)
curtain("Upper suite · linen curtain right",-2.25,.623,.57,0)
box("Suite · walnut wall panel",inside,(-4.92,6.528,4.83),(4.61,.104,2.13),walnut,.018)
box("Suite · recessed light at headboard",inside,(-4.92,6.456,5.88),(4.61,.032,.035),
    "Light | recessed linear",.006)

# Teak chaise lounges, umbrellas, and objects on the sun deck.
for j,x in enumerate((-9.22,-7.44,-5.64)):
    center = (x,-6.18+.11*j,0)
    angle = radians(-7)
    buf = batch()
    for dx in (-.363,.363):
        block(buf,local(center,angle,dx,-.12,.233),(.083,2.07,.137),0,angle)
        for y in (-1.01,.73):
            block(buf,local(center,angle,dx,y,.119),(.09,.092,.238),0,angle)
    for k in range(16):
        yy = -1.09+k*.126
        block(buf,local(center,angle,0,yy,.305),(.814,.095,.077),0,angle)
    finish("Teak sun lounger %d · slatted frame"%(j+1),outdoor,buf,[teak],.019)
    pillow("Sun lounger · box-stitched mattress",outdoor,local(center,angle,0,-.39,.405),
           (.767,1.40,.157),oat,angle)
    back = pillow("Sun lounger · reclined backrest",outdoor,local(center,angle,0,.68,.579),
                  (.767,.86,.149),oat,angle,.395)
    pillow("Sun lounger · neck cushion",outdoor,local(center,angle,0,.971,.736),
           (.676,.217,.128),chalk,angle,.395)
    towel = cyl("Sun lounger · rolled pool towel",outdoor,
                local(center,angle,.044,-.73,.519),.081,.420,sage if j%2==0 else clay,.018,32)
    towel.rotation_euler = (0,pi/2,angle)

for x,y in ((-8.32,-5.92),(-6.52,-5.82)):
    cyl("Sun deck · basalt pedestal",outdoor,(x,y,.209),.199,.414,black,.028,32,.145)
    cyl("Sun deck · table top",outdoor,(x,y,.429),.285,.073,black,.016)
    vase("Sun deck · hand-thrown bottle",outdoor,(x-.07,y,.467),.053,.186,"Ceramic | forest")
    cyl("Sun deck · small cup",outdoor,(x+.085,y-.071,.508),.044,.077,"Ceramic | chalk",.010,26)

u0 = (-10.34,-6.90,0)
cyl("Umbrella · basalt base",outdoor,(*u0[:2],.086),.339,.171,black,.038)
cyl("Umbrella · bronze mast",outdoor,(*u0[:2],1.30),.027,2.43,bronze,.004,18)
verts = [(u0[0],u0[1],2.54)]
faces = []
radial = 72
for ring in range(1,13):
    r = ring/12
    for k in range(radial):
        theta = 2*pi*k/radial
        panel = .95+.05*cos(theta*8)
        verts.append((u0[0]+1.32*r*panel*cos(theta),u0[1]+1.32*r*panel*sin(theta),
                      2.535-.414*r**1.31-.021*r*sin(theta*4)**2))
for i in range(radial):
    faces.append((0,1+i,1+(i+1)%radial))
    for j in range(11):
        a = j*radial+1
        nxt = (i+1)%radial
        faces.append((a+i,a+radial+i,a+radial+nxt,a+nxt))
canopy = mesh("Umbrella · sewn canvas canopy",outdoor,verts,faces,[chalk],smooth=True)
mod = canopy.modifiers.new("Canvas thickness","SOLIDIFY")
mod.thickness = .009
for k in range(8):
    a = k*pi/4
    seam = [(u0[0]+1.32*r*cos(a),u0[1]+1.32*r*sin(a),2.542-.414*r**1.31)
            for r in [j/14 for j in range(15)]]
    curve("Umbrella · stitched radial seam",outdoor,seam,.006,oat)
cyl("Umbrella · finial",outdoor,(*u0[:2],2.565),.040,.076,bronze,.009,18)

for x,y in ((8.83,.44),(9.18,-.90)):
    chair("East terrace · view chair",outdoor,x,y,.014,pi*.44)
    pillow("East terrace · chair cushion",outdoor,(x,y,.512),(.43,.42,.08),sage,.44*pi)
cyl("East terrace · garden table",outdoor,(8.2,-.16,.281),.291,.557,black,.024,42,.223)
vase("East terrace · coffee carafe",outdoor,(8.2,-.16,.563),.067,.19,"Ceramic | chalk")

print("Furnished the living room, kitchen, dining room, upper suite and sun deck")
