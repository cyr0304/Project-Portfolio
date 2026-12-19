plants = renew("06b · Roof garden and alpine planting")
rng = random.Random(1987)
for name,color in (
    ("Grass | olive","686D44"),("Grass | sage","818867"),("Grass | dry straw","A39768"),
    ("Grass | fern green","576344"),("Grass | deep moss","444E34"),("Grass | oatmeal seed","B3AA86"),
    ("Groundcover | sedum silver","727C60"),("Groundcover | sedum dark","52614B"),
    ("Groundcover | terracotta tip","91734F"),("Leaf | laurel","3A5640"),("Leaf | laurel tip","64744B"),
    ("Grass | lavender grey","A6A0A8"),
):
    mat,nt,p = solid(name,color,.88)
    p.inputs["Subsurface Weight"].default_value = .045
plant_mats = [
    "Grass | olive","Grass | sage","Grass | dry straw","Grass | fern green",
    "Grass | deep moss","Grass | oatmeal seed","Groundcover | sedum silver",
    "Groundcover | sedum dark","Groundcover | terracotta tip","Leaf | laurel",
    "Leaf | laurel tip","Grass | lavender grey","Bark | silver pine",
]


def grasses(buf,x,y,z,height,spread,count,kind,rng):
    verts,faces,ids = buf
    for i in range(count):
        a = rng.uniform(-pi,pi)
        u = Vector((cos(a),sin(a),0))
        w = Vector((-sin(a),cos(a),0))
        r = rng.uniform(0,spread*.50)
        base = Vector((x,y,z-.009))+r*u
        stalk = height*rng.uniform(.49,1.21)
        arch = spread*rng.uniform(.45,1.62)
        width = max(.005,stalk*rng.uniform(.014,.034))
        mi = rng.choices((0,1,2,3,4),(32,14,27,16,11))[0] if kind == 0 else rng.choices((0,1,2,3,4),(19,9,53,13,6))[0]
        first = len(verts)
        for j in range(6):
            t = j/5
            center = base+u*(arch*t**1.65)+Vector((0,0,stalk*(t-.275*t**3)))
            s = width*(1-t)**.75+.0007
            verts.extend((tuple(center-w*s),tuple(center+w*s)))
            if j>0:
                k = first+(j-1)*2
                faces.append((k,k+1,k+3,k+2))
                ids.append(mi)
        if kind==1 and i%7==0:
            end = base+u*(arch*.46)+Vector((0,0,stalk*.91))
            ellipse(buf,end,(width*.85,width*.85,.033+height*.04),5,6,4)


def succulent(buf,x,y,z,r,h,rng,colors=(6,7,8)):
    for i in range(8):
        a = i*2.399+rng.uniform(-.40,.40)
        radius = r*rng.uniform(.24,.87)
        ellipse(buf,(x+radius*.63*cos(a),y+radius*.63*sin(a),z+h*rng.uniform(.14,.63)),
                (radius*.64,radius*.25,h*rng.uniform(.16,.42)),rng.choices(colors,(45,45,10))[0],6,4,a)


roof = batch()
for i in range(475):
    x,y = rng.uniform(-.98,6.94),rng.uniform(2.60,6.81)
    if -1.06<x<2.64 and 3.73<y<4.78:
        continue
    if rng.random() < .68:
        succulent(roof,x,y,3.75,rng.uniform(.11,.34),rng.uniform(.055,.149),rng)
    else:
        grasses(roof,x,y,3.748,rng.uniform(.16,.42),rng.uniform(.085,.162),rng.randint(8,20),i%2,rng)
for x,y,h in ((-.5,2.88,.58),(1.84,3.12,.41),(3.3,4.25,.56),(5.26,2.98,.52),(6.14,4.81,.65),
              (4.41,6.38,.61),(5.96,6.35,.58),(-.19,5.81,.44),(1.45,6.24,.51)):
    grasses(roof,x,y,3.752,h,.21,31,1,rng)
finish("Green roof · sedum and wind-combed fescue",plants,roof,plant_mats,smooth=True)

deck = batch()
for x,y,sx,sy in ((-10.89,-3.32,.87,3.36),(8.83,2.62,3.48,1.06),(9.54,5.58,2.68,1.08)):
    for i in range(29):
        px = x+rng.uniform(-.5,.5)*(sx-.26)
        py = y+rng.uniform(-.5,.5)*(sy-.26)
        if i%3==0:
            succulent(deck,px,py,.387,rng.uniform(.082,.23),.18,rng)
        else:
            grasses(deck,px,py,.383,rng.uniform(.25,.72),rng.uniform(.086,.207),rng.randint(9,18),i%2,rng)
finish("Terrace planters · fescue and stonecrop",plants,deck,plant_mats,smooth=True)

ledge = batch()
for i in range(1060):
    if i<560:
        x,y = rng.uniform(-16.9,17.4),rng.uniform(-15.2,-9.22)
    elif i<770:
        x,y = rng.uniform(-20,-11.62),rng.uniform(-11.7,10.5)
    else:
        x,y = rng.uniform(11.65,25),rng.uniform(-12,19.5)
    z = ground(x,y)
    if i%4==0:
        succulent(ledge,x,y,z,rng.uniform(.22,.47),rng.uniform(.09,.32),rng)
    else:
        grasses(ledge,x,y,z,rng.uniform(.12,.57),rng.uniform(.10,.31),rng.randint(8,20),i%2,rng)
finish("Ledge · wild grasses and stonecrop",plants,ledge,plant_mats,smooth=True)


def potted_tree(name, x,y,z,scale,container):
    pot = [(r*scale,h*scale) for r,h in ((.225,0),(.249,.038),(.297,.28),(.314,.47),(.302,.489),
                                            (.281,.476),(.279,.412))]
    sides = 32
    verts, faces = [],[]
    for radius,h in pot:
        for j in range(sides):
            a = j*2*pi/sides
            verts.append((x+radius*cos(a),y+radius*sin(a),z+h))
    for i in range(len(pot)-1):
        for j in range(sides):
            k = i*sides
            jj = (j+1)%sides
            faces.append((k+j,k+jj,k+sides+jj,k+sides+j))
    mesh(name+" · ceramic planter",plants,verts,faces,[container],smooth=True)
    cyl(name+" · soil",plants,(x,y,z+.424*scale),.274*scale,.06*scale,"Soil | pebbles",.006)
    canopy = batch()
    root = Vector((x,y,z+scale*.45))
    crown = root+Vector((-.063*scale,.042*scale,1.50*scale))
    mid = root.lerp(crown,.53)+Vector((.095*scale,0,0))
    tube(canopy,root,mid,.035*scale,.021*scale,12,11)
    tube(canopy,mid,crown,.022*scale,.007*scale,12,9)
    for i in range(13):
        t = .34+i*.048
        a = i*2.399
        base = root.lerp(crown,t)
        reach = scale*rng.uniform(.18,.42)*(1.12-.46*t)
        tip = base+Vector((reach*cos(a),reach*sin(a),scale*rng.uniform(.19,.39)))
        tube(canopy,base,tip,.012*scale,.003*scale,12,6)
        for j in range(10):
            f = .33+j*.071
            b = a+(-1 if j%2 else 1)*rng.uniform(.36,1.55)
            leaf = base.lerp(tip,f)+Vector((.10*cos(b)*scale,.10*sin(b)*scale,.038*scale))
            ellipse(canopy,leaf,(.12*scale,.043*scale,.012*scale),rng.choice((9,9,10)),8,4,b)
    finish(name+" · sculptural laurel",plants,canopy,plant_mats,smooth=True)


potted_tree("Living room · north corner",-2.37,5.52,.094,.90,"Ceramic | forest")
potted_tree("Dining room · east corner",5.62,4.62,.092,1.08,"Ceramic | chalk")
potted_tree("Upper balcony · planted end",-9.87,-.49,3.666,.63,"Ceramic | charcoal")
potted_tree("Entrance · clipped laurel",9.79,4.83,.012,.94,"Ceramic | chalk")

# The stair meets a gravel-and-limestone path as the grade rises behind the house.
approach = batch()
for i in range(12):
    y = 7.90+.552*i
    x = 8.18-.057*i*i
    z = .835-.016*i
    ang = -.08*i
    block(approach,(x,y,z-.075),(2.21,.57,.15),i%3,ang)
    block(approach,(x,y,(z+ground(x,y))*.5-.078),(2.04,.56,z-ground(x,y)),3,ang)
finish("Mountain approach · staggered arrival treads",plants,approach,
       ["Limestone | ivory","Limestone | pearl","Limestone | dune","Ashlar | charcoal"],.016)

print("Planted the roof, landscape, terrace beds and interior laurels")
