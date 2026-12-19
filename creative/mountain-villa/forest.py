forest = renew("06 · Pines and firs")
rng = random.Random(6312)
textured("Bark | silver pine",("3A352B","605849","877866"),.92,5.1,45,.015,(2,2,.51))
for name,color in (("Needles | deep fir","293C2D"),("Needles | green pine","405439"),
                   ("Needles | silver tip","526543"),("Needles | ochre tip","667449"),
                   ("Needles | shadow","253328"),("Needles | far pine","435A4F")):
    mat,nt,p = solid(name,color,.83)
    p.inputs["Subsurface Weight"].default_value = .035

needle_mats = ["Bark | silver pine","Needles | deep fir","Needles | green pine",
               "Needles | silver tip","Needles | ochre tip","Needles | shadow"]


def spray(buf, root, angle, length, width, lift, color, rng):
    verts, faces, ids = buf
    a = Vector(root)
    along = Vector((cos(angle),sin(angle),lift))
    side = Vector((-sin(angle),cos(angle),0))
    start = len(verts)
    length_factors = (0,.25,.58,.84,1.09)
    width_factors = (.07,.79,.74,.45,0)
    for i,(t,w) in enumerate(zip(length_factors,width_factors)):
        p = a+along*(t*length)
        p.z += (.085*sin(pi*t)+rng.uniform(-.02,.02))*length
        o = w*width*rng.uniform(.79,1.21)
        verts.extend((tuple(p-side*o),tuple(p+Vector((0,0,.31*o))),tuple(p+side*o*.92)))
        if i > 0:
            k = start+(i-1)*3
            faces.extend(((k,k+3,k+4,k+1),(k+1,k+4,k+5,k+2)))
            ids.extend((color,color if rng.random()<.84 else max(1,color-1)))
        if .1 < t < 1.0:
            for s in (-1,1):
                # Thin pointed terminal shoots give the whorls a feathery edge.
                k = len(verts)
                k0 = start+i*3
                out = p+along*(rng.uniform(.08,.29)*length)+side*(s*o*rng.uniform(1.1,1.86))
                out.z += rng.uniform(.014,.059)*length
                verts.extend((verts[k0 if s == -1 else k0+2],tuple(p),tuple(out)))
                faces.append((k,k+1,k+2) if s == -1 else (k+1,k,k+2))
                ids.append(color)
            start += 0


def frond(buf, root, angle, length, width, lift, color, rng):
    # A radial group of needle sprays, separate from the woody growth.
    for j in range(4):
        a = angle+(-.66+.44*j)*rng.uniform(.79,1.12)
        p = Vector(root)+Vector((cos(angle),sin(angle),.02))*(.095*length*j)
        needle_spray(buf,p,a,length*rng.uniform(.64,1.06),width*rng.uniform(.61,.94),lift,color,rng)


def needle_spray(buf, root, angle, length, width, lift, color, rng):
    verts, faces, ids = buf
    a = Vector(root)
    along = Vector((cos(angle),sin(angle),lift))
    side = Vector((-sin(angle),cos(angle),0))
    starts = []
    for t,w in ((0,.08),(.22,.80),(.53,.71),(.78,.42),(1.07,.04)):
        p = a+along*(t*length)
        p.z += (.082*sin(pi*t)+rng.uniform(-.027,.027))*length
        o = w*width*rng.uniform(.78,1.20)
        start = len(verts)
        starts.append(start)
        verts.extend((tuple(p-side*o),tuple(p+Vector((0,0,.36*o))),tuple(p+side*o*.93)))
        if .1 < t < 1.0:
            for s in (-1,1):
                k = len(verts)
                tip = p+along*(rng.uniform(.09,.29)*length)+side*(s*o*rng.uniform(1.13,1.81))
                tip.z += rng.uniform(.014,.071)*length
                verts.extend((verts[start if s == -1 else start+2],tuple(p),tuple(tip)))
                faces.append((k,k+1,k+2) if s == -1 else (k+1,k,k+2))
                ids.append(color)
    for i,j in zip(starts,starts[1:]):
        faces.extend(((i,j,j+1,i+1),(i+1,j+1,j+2,i+2)))
        ids.extend((color,color if rng.random()<.84 else max(1,color-1)))


def make_pine(tag, seed, width, start, dense):
    gen = random.Random(seed)
    buf = batch()
    h = 8.0
    kink = gen.uniform(-.33,.33)
    lean = gen.uniform(-.39,.42)
    for j in range(12):
        a,b = j/12,(j+1)/12
        tube(buf,(kink*a*a,lean*a*a,a*h),(kink*b*b,lean*b*b,b*h),
             .165*(1-a)**1.15+.006,.165*(1-b)**1.15+.006,sides=10)
    azimuth = gen.uniform(0,pi)
    tiers = 20 if dense else 14
    for j in range(tiers):
        t = start + (.989-start)*j/(tiers-1)
        rotation = azimuth+2.399*j+gen.uniform(-.21,.21)
        n = gen.randint(5,7) if t<.80 else gen.randint(4,5)
        max_len = width*((1.04-t)**.92)*(1.06+.16*sin(j*1.44))
        for k in range(n):
            angle = rotation + (2*pi*k)/n + gen.uniform(-.22,.22)
            axis = Vector((cos(angle),sin(angle),0))
            root = Vector((kink*t*t,lean*t*t,h*t+gen.uniform(-.128,.128)))
            length = max_len*gen.uniform(.68,1.27)
            middle = root+axis*(.56*length)+Vector((0,0,(-.16+.13*t)*length))
            tip = root+axis*length+Vector((0,0,(-.09+.25*t)*length))
            r = .044*(1-t)+.012
            tube(buf,root,middle,r,r*.48,sides=6)
            tube(buf,middle,tip,r*.49,.005,sides=6)
            for j2 in range(3 if not dense else 5):
                u = .31+.63*j2/(2 if not dense else 4)
                near = root.lerp(middle,u/.56) if u<.56 else middle.lerp(tip,(u-.56)/.44)
                for turn in (-1,1):
                    heading = angle+turn*gen.uniform(.43,.91)
                    reach = length*gen.uniform(.21,.32)*(1.16-.61*u)+.063
                    color = gen.choices((1,2,3,4,5),(17,37,22,8,16))[0]
                    frond(buf,near,heading,reach,.21*reach,gen.uniform(.06,.39),color,gen)
            frond(buf,tip-axis*.18*length,angle,length*.29+.046,length*.046,.27,3,gen)
    for j in range(8):
        a = 2*pi*j/8
        frond(buf,(kink,lean,7.79),a,.24,.045,.91,3,gen)
    ob = finish(tag,forest,buf,needle_mats,smooth=True)
    return ob


pine_models = [
    make_pine("Scots pine · silver branching",21,2.86,.27,True),
    make_pine("Mountain pine · broad crown",48,2.59,.18,True),
    make_pine("Silver fir · tapered crown",112,2.13,.099,True),
    make_pine("Mountain fir · young growth",29,2.03,.13,False),
]


def place_pine(name, source, pos, height, angle, width=1):
    ob = bpy.data.objects.new(name,source.data)
    forest.objects.link(ob)
    ob.location = pos
    ob.scale = (height/8*width,height/8*width,height/8)
    ob.rotation_euler.z = angle
    return ob


# Established pines frame the terrace without covering its glazing.
hero_trees = [
    (-16.4,-4.4,10.6,0,1.09),(-18.7,.86,8.3,1,1.11),(-15.35,5.1,7.5,2,1.01),
    (-18.65,7.23,11.1,1,1.04),(-21.22,-9.8,10.1,2,1.07),(-15.0,11.3,8.4,0,1.00),
    (-11.8,10.3,7.8,2,1.00),(-6.8,11.2,5.9,3,.96),(-9.1,13.8,8.2,1,.93),
    (14.95,8.0,9.8,2,1.01),(15.6,10.9,11.6,1,1.16),(16.81,4.92,8.6,0,1.1),
    (15.44,1.0,6.7,2,1.07),(12.53,9.54,6.1,3,.99),(20.3,-.92,9.6,1,1.04),
    (-12.35,-10.93,3.05,3,1.17),(-13.90,-12.0,4.62,3,1.14),(12.72,-11.3,3.62,3,1.18),
    (12.80,-6.63,3.92,3,1.09),(16.3,-10.87,4.6,1,1.03),(-13.1,8.55,4.2,3,.98),
]
for i,(x,y,h,s,width) in enumerate(hero_trees):
    place_pine("Ledge pine %02d"%(i+1),pine_models[s],(x,y,ground(x,y)-.13),h,rng.uniform(0,2*pi),width)

for j in range(122):
    y = rng.uniform(-5.9,34)
    x = rng.uniform(-37,30)
    if -12.4<x<12.4 and y<9:
        continue
    if 4.2<x<12.8 and 7<y<15.5:
        continue
    if any((x-t[0])**2+(y-t[1])**2<3.6 for t in hero_trees):
        continue
    h = rng.uniform(2.9,6.8) if y<15 else rng.uniform(3.3,9.5)
    place_pine("Mountain stand",pine_models[rng.randrange(4)],(x,y,ground(x,y)-.13),h,rng.uniform(0,2*pi),
               rng.uniform(.81,1.27))

# Distant forest instances retain a serrated treeline without heavy geometry.
far_buf = batch()
for i,(z,rad,depth) in enumerate(((1.2,.89,1.57),(2.33,.85,1.94),(3.56,.72,1.95),
                                 (4.68,.53,1.85),(5.74,.41,1.63),(6.71,.28,1.31),(7.50,.17,.82))):
    tube(far_buf,(.01*sin(i),.015*i,z),(0,.014*i,z+depth),rad,.02,1+i%2,8)
tube(far_buf,(0,0,0),(0,0,6.5),.11,.033,0,8)
far_pine = finish("Distant fir · reference",forest,far_buf,
    ["Bark | silver pine","Needles | far pine","Needles | deep fir"],smooth=True)

for i in range(1280):
    u,d = rng.uniform(-116,118),rng.uniform(42,112)
    z = ridge_height(u,d,RIDGES[0])
    if z < -21.7 or z > 14:
        continue
    if rng.random() > .77+noise_at(u,d,.08)*.6:
        continue
    h = rng.uniform(1.8,5.5)
    place_pine("Foothill forest",far_pine,(AX*u+DX*d,AY*u+DY*d,z-.21),h,rng.uniform(0,2*pi),
               rng.uniform(.78,1.36))

for ob in [*pine_models,far_pine]:
    bpy.data.objects.remove(ob,do_unlink=True)
print("Placed",len(forest.objects),"pines across the ledge and foothills")
