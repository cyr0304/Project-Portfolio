import bpy
from mathutils import Vector
from common import (
    batch, bump, collection, ellipse, finish, random, solid, textured, texture_node, tube,
    pi, sin, cos,
)
from woodland_ground import (
    EYE, FORWARD, RIGHT, X0, X1, Y0, Y1, ground, smooth, noise, trail_sample,
)

BARK = "Woodland bark | deeply furrowed cedar"
TREE_MATS = [BARK,"Canopy | evergreen shadow","Canopy | hemlock","Canopy | silver fir",
             "Canopy | new needles","Canopy | pine","Canopy | dry tip"]
UNDER_MATS = [BARK,"Fern | green","Fern | sunlit tip","Fern | olive","Leaf | hazel shade",
              "Leaf | hazel new growth","Grass | straw green","Moss | woodland cushion",
              "Moss | forest olive","Leaf | birch lime"]


def make_materials():
    bark = textured(BARK,("302820","594937","85745F"),.87,5.5,41,.037,(3.6,3.6,.34))
    nt = bark.node_tree
    p = next(node for node in nt.nodes if node.type=="BSDF_PRINCIPLED")
    ridge = texture_node(nt,12.4,4,(2.9,2.9,.16),(-640,-565))
    old_normal = p.inputs["Normal"].links[0].from_socket
    bark_grain = bump(nt,p,ridge.outputs["Fac"],.61,.049,(183,-376))
    nt.links.new(old_normal,bark_grain.inputs["Normal"])
    colors = [
        "243B2B","39543A","4C6345","647C4B","41523B","706953",
        "476837","6D8B47","50623A","3D5C3A","6C874E","817A51","475C33","63704A","819356",
    ]
    for key,color in zip(TREE_MATS[1:]+UNDER_MATS[1:],colors):
        mat,nt,p = solid(key,color,.81)
        p.inputs["Subsurface Weight"].default_value = .07 if key.startswith("Fern") else .045
        p.inputs["Subsurface Radius"].default_value = (.18,.35,.12)
        if key.startswith(("Canopy","Fern","Leaf")):
            translucence = nt.nodes.new("ShaderNodeBsdfTranslucent")
            translucence.location = (380,-200)
            translucence.inputs["Color"].default_value = p.inputs["Base Color"].default_value
            blend = nt.nodes.new("ShaderNodeMixShader")
            blend.location = (630,40)
            blend.inputs[0].default_value = .17
            nt.links.new(p.outputs[0],blend.inputs[1])
            nt.links.new(translucence.outputs[0],blend.inputs[2])
            out = next(node for node in nt.nodes if node.type == "OUTPUT_MATERIAL")
            out.location = (850,40)
            nt.links.new(blend.outputs[0],out.inputs["Surface"])


def needle_spray(buf, root, angle, length, width, lift, color, rng, detail):
    verts,faces,ids = buf
    root = Vector(root)
    d = Vector((cos(angle),sin(angle),lift))
    w = Vector((-sin(angle),cos(angle),0))
    starts = []
    for t,f in ((0,.06),(.21,.70),(.48,1),(.73,.65),(1.05,.03)):
        center = root+d*length*t+Vector((0,0,.14*length*sin(pi*t)))
        wid = width*f*rng.uniform(.82,1.19)
        k = len(verts)
        starts.append(k)
        core = wid*.38
        verts.extend((tuple(center-w*core),tuple(center+Vector((0,0,core*.47))),tuple(center+w*core)))
        if 0 < t < 1:
            for sign in (-1,1):
                reach = rng.uniform(1.20,1.79)
                lilt = rng.uniform(-.11,.12)
                col = color if rng.random()<.83 else 4
                layers = 6 if detail else 4
                if detail:
                    reach += rng.uniform(-.13,.18)
                for j in range(layers):
                    f = j/(layers-1)
                    start = center+d*((f-.49)*.225*length)+w*(sign*core*.23)
                    tip = start+w*(sign*wid*(reach+.43*sin(5.1*f+3*t)))+d*((.088+.186*f)*length)
                    tip.z += (lilt+.20*sin(6.7*f+2.7*t))*length
                    edge = start.lerp(tip,.41)
                    blade = length*(.019+.012*sin(2.8*f+.9))
                    a = len(verts)
                    verts.extend((tuple(start),tuple(edge-d*blade),tuple(tip),tuple(edge+d*blade)))
                    faces.append((a,a+1,a+2,a+3) if sign<0 else (a+3,a+2,a+1,a))
                    ids.append(col if j%3 else max(1,col-1))
    for a,b in zip(starts,starts[1:]):
        faces.extend(((a,b,b+1,a+1),(a+1,b+1,b+2,a+2)))
        ids.extend((color,max(1,color-1) if rng.random()<.28 else color))


def trunk(buf,bend,lean,height,dense):
    verts,faces,ids = buf
    sides = 18 if dense else 12
    rings = 24 if dense else 17
    start = len(verts)
    for j in range(rings+1):
        t = j/rings
        r = (.264*(1-t)**1.40+.010)*(1+.51*(1-smooth(0,.061,t)))
        for k in range(sides):
            a = 2*pi*k/sides
            radius = r*(1+.073*sin(5*a+1.9*t)+.037*cos(7*a+2.4*t)+.036*sin(3*a-5*t))
            verts.append((bend*t*t+radius*cos(a),lean*t*t+radius*sin(a),height*t))
    for j in range(rings):
        for k in range(sides):
            a = start+j*sides
            q = (k+1)%sides
            faces.append((a+k,a+q,a+sides+q,a+sides+k))
            ids.append(0)
    faces.append(tuple(start+rings*sides+k for k in range(sides)))
    ids.append(0)


def make_tree(coll,name,seed,width,base,density):
    rng = random.Random(seed)
    buf = batch()
    h = 18
    bend = rng.uniform(-.65,.65)
    lean = rng.uniform(-.51,.63)
    trunk(buf,bend,lean,h,density==2)
    steps = 20 if density==2 else 15
    phase = rng.uniform(0,pi)
    for j in range(steps):
        t = base+(.985-base)*j/(steps-1)
        count = rng.randint(5,8) if t<.78 else rng.randint(4,6)
        whorl = phase+j*2.399 + rng.uniform(-.27,.25)
        branch_scale = width*((1.07-t)/(1.07-base))**1.11*(.86+.27*sin(j*.9+.45))
        for k in range(count):
            phi = whorl + 2*pi*k/count + rng.uniform(-.31,.29)
            length = branch_scale*rng.uniform(.69,1.26)
            along = Vector((cos(phi),sin(phi),0))
            root = Vector((bend*t*t,lean*t*t,h*t+rng.uniform(-.22,.22)))
            down = rng.uniform(-.25,-.09)
            mid = root+along*(length*.53)+Vector((0,0,length*down))
            tip = root+along*length+Vector((0,0,length*(down*.5+.21*t)))
            rad = .014 + .061*(1-t)
            tube(buf,root,mid,rad,rad*.47,sides=7)
            tube(buf,mid,tip,rad*.48,.005,sides=6)
            twins = 5 if density==2 else 3
            for n in range(twins):
                u = .22+.73*n/(twins-1)
                at = root.lerp(mid,u/.53) if u < .53 else mid.lerp(tip,(u-.53)/.47)
                for side in (-1,1):
                    turn = phi + side*rng.uniform(.48,1.18)
                    reach = length*rng.uniform(.23,.38)*(1.17-.53*u)+.09
                    twig = at + Vector((reach*cos(turn),reach*sin(turn),reach*.23))
                    if density==2:
                        tube(buf,at,twig,.014*(1-t)+.003,.002,sides=5)
                    fan_count = 4 if density==2 else 3
                    for q in range(fan_count):
                        stem = at.lerp(twig,q/fan_count*.58)
                        angle = turn+(.77*(q/(fan_count-1)-.5)+rng.uniform(-.29,.27))*side
                        L = reach*rng.uniform(.61,1.11)
                        color = rng.choices((1,2,3,4,5,6),(20,33,24,11,10,2))[0]
                        needle_spray(buf,stem,angle,L,L*rng.uniform(.13,.232),rng.uniform(-.10,.53),color,rng,density==2)
            for q in range(3):
                stem = mid.lerp(tip,.72+.07*q)
                angle = phi+(q-1)*.43
                L = .22 + length*rng.uniform(.18,.30)
                needle_spray(buf,stem,angle,L,L*.21,.31,3 if q<2 else 4,rng,density==2)
    for k in range(7):
        angle = k*2*pi/7
        needle_spray(buf,(bend,lean,17.52),angle,.45,.12,1.22,4,rng,density==2)
    return finish(name,coll,buf,TREE_MATS,smooth=True)


def make_distant(coll):
    rng = random.Random(9324)
    result = []
    for kind in range(3):
        buf = batch()
        tube(buf,(0,0,0),(.04,.06,17.2),.17,.04,sides=8)
        for j in range(9):
            t = (.20+kind*.035)+.70*j/8
            z = 18*t
            rad = (3.1-.37*kind)*(1.05-(t-.22)/.83)
            for k in range(5):
                a = 2*pi*k/5+j*2.399
                ellipse(buf,(rad*.39*cos(a),rad*.39*sin(a),z+.21*rng.uniform(-1,1)),
                        (rad*.64,rad*.29,1.11-(.64*t)),rng.choices((1,2,3,5),(16,44,24,16))[0],8,5,a)
        tube(buf,(.04,.06,16.1),(.04,.06,18.1),.29,.016,3,sides=8)
        result.append(finish("Remote fir reference %d"%kind,coll,buf,TREE_MATS,smooth=True))
    return result


def place_tree(coll, source, name, x,y,z,h,width,angle):
    ob = bpy.data.objects.new(name,source.data)
    coll.objects.link(ob)
    ob.location = (x,y,z)
    scale = h/18
    ob.scale = (scale*width,scale*width,scale)
    ob.rotation_euler.z = angle
    return ob


def in_building(x,y,padding):
    return X0-padding<x<X1+padding and Y0-padding<y<Y1+padding


def perspective(x,y):
    offset = Vector((x-EYE[0],y-EYE[1],0))
    return offset.dot(FORWARD),offset.dot(RIGHT)


def forest():
    high = collection("06 · 近景成林")
    mid = collection("06b · 山坡密林")
    far = collection("06c · 远山树冠")
    rng = random.Random(764610)
    make_materials()
    models = [
        make_tree(high,"Hemlock reference",81,3.63,.29,2),
        make_tree(high,"Silver fir reference",256,3.59,.16,2),
        make_tree(high,"Pine reference",227,4.08,.444,2),
        make_tree(high,"Cedar reference",105,3.72,.235,2),
        make_tree(mid,"Young hemlock reference",371,3.20,.25,1),
        make_tree(mid,"Upper spruce reference",489,3.34,.185,1),
        make_tree(mid,"Upper cedar reference",135,3.22,.34,1),
    ]
    distant = make_distant(far)

    # These stems sit in front of the camera and beside the terrace, breaking up the house outline.
    framing = []
    for d,offset,h,kind,width in [
        (7.8,-2.58,20.9,2,1.08),(11.50,4.91,22.3,2,.99),
        (15.3,-5.25,20.3,2,1.10),(20.5,6.33,23.5,3,1.09),
        (23.4,-6.20,22.0,2,.94),(27.8,4.62,19.5,2,1.02),
        (31.0,-6.47,17.3,1,.98),(16.4,7.80,22.7,0,1.06),
    ]:
        x = EYE[0]+d*FORWARD.x+offset*RIGHT.x
        y = EYE[1]+d*FORWARD.y+offset*RIGHT.y
        framing.append((x,y,h,kind,width))
    framing.extend([
        (-12.87,-6.62,20.6,0,1.12),(-14.1,-2.77,22.1,3,1.03),(-14.22,2.86,18.5,1,1.07),
        (-13.4,7.08,19.6,2,1.03),(-10.7,8.93,19.5,0,1.04),(-7.20,9.45,22.1,2,1.10),
        (-3.63,10.19,17.0,1,.91),(.84,10.55,22.8,0,1.12),(4.41,11.01,19.6,3,1.07),
        (12.40,9.33,17.6,1,.97),(13.90,6.63,20.1,0,1.05),(13.39,2.37,19.8,2,1.03),
        (13.87,-2.28,22.4,3,1.08),(12.94,-6.28,20.8,2,1.06),
        (-10.36,-11.88,17.3,2,1.08),(-5.13,-12.85,18.5,2,1.04),
        (11.29,-11.15,21.5,2,1.01),(-16.83,5.68,22.0,3,1.12),
        (-13.72,-11.41,15.3,1,1.02),(14.86,12.51,18.8,0,1.07),
    ])

    roots = batch()
    for i,(x,y,h,kind,width) in enumerate(framing):
        pos = ground(x,y)
        place_tree(high,models[kind],"Old-growth pine %02d"%(i+1),x,y,pos-.13,h,width,rng.uniform(-pi,pi))
        for k in range(rng.randint(4,6)):
            a = rng.uniform(0,2*pi)
            L = h*rng.uniform(.046,.112)
            rx,ry = x+cos(a)*L,y+sin(a)*L
            mx,my = .54*x+.46*rx,.54*y+.46*ry
            f1,f2 = (x,y,pos+.16),(mx,my,ground(mx,my)+.088)
            tube(roots,f1,f2,h*.008,h*.0047,sides=7)
            tube(roots,f2,(rx,ry,ground(rx,ry)-.065),h*.0048,.009,sides=7)
    finish("Roots · exposed on the damp hillside",high,roots,[BARK],smooth=True)

    for j in range(29):
        for i in range(27):
            x = -53.5+i*4.03+rng.uniform(-1.67,1.67)
            y = -44.5+j*4.16+rng.uniform(-1.69,1.69)
            if in_building(x,y,1.36) or (y>7.5 and trail_sample(x,y)[0]<1.52):
                continue
            d,lat = perspective(x,y)
            if -.5<d<34 and abs(lat)<3.40+d*.049:
                continue
            if 0<d<8 and abs(lat)<9:
                continue
            if any((x-f[0])**2+(y-f[1])**2 < 6.60 for f in framing):
                continue
            if rng.random() < .045 + .16*smooth(.19,.54,noise(x,y,.085,4.91)):
                continue
            h = rng.uniform(11.1,23.1)
            h *= (.83+.24*smooth(-.5,.46,noise(x,y,.114,11.12)))
            if rng.random() < .14:
                h *= rng.uniform(.58,.77)
            close = (x*x+(y+3)**2)< 28**2 or (0<d<33 and abs(lat)<10.8)
            if close:
                src = models[rng.randrange(4)]
                group = high
            elif d < 88:
                src = models[rng.randrange(4,7)]
                group = mid
            else:
                src = distant[rng.randrange(3)]
                group = far
            place_tree(group,src,"Pine stand",x,y,ground(x,y)-.17,h,rng.uniform(.81,1.22),rng.uniform(-pi,pi))

    for j in range(15):
        for i in range(33):
            x = -90+i*5.39+rng.uniform(-1.92,1.92)
            y = 71.4+j*5.60+rng.uniform(-1.91,1.91)
            z = ground(x,y)+(6.5+5.2*sin(.063*x+.54))*smooth(71,106,y)
            place_tree(far,distant[rng.randrange(3)],"Upper ridge fir",x,y,z-.23,rng.uniform(10.4,24.4),
                       rng.uniform(.85,1.20),rng.uniform(-pi,pi))
    for src in models+distant:
        bpy.data.objects.remove(src,do_unlink=True)
    print("Placed",len(high.objects)+len(mid.objects)+len(far.objects),"evergreens around and above the clearing")


def leaf(buf, start, end, width, color, crease):
    verts,faces,ids = buf
    a,b = Vector(start),Vector(end)
    delta = b-a
    q = Vector((-delta.y,delta.x,0)).normalized()*width
    k = len(verts)
    verts.append(tuple(a))
    stations = ((.17,.58),(.38,.96),(.61,.88),(.83,.54)) if width > .030 else ((.26,.84),(.57,.95),(.83,.50))
    for t,w in stations:
        mid = a.lerp(b,t)+Vector((0,0,crease*.66*sin(pi*t)))
        apex = mid+Vector((0,0,crease*w))
        verts.extend((tuple(mid-q*w),tuple(apex),tuple(mid+q*w*.93)))
    tip = len(verts)
    verts.append(tuple(b))
    faces.extend(((k,k+1,k+2),(k,k+2,k+3)))
    ids.extend((color,color))
    for j in range(len(stations)-1):
        p = k+1+j*3
        faces.extend(((p,p+3,p+4,p+1),(p+1,p+4,p+5,p+2)))
        ids.extend((color,color))
    p = tip-3
    faces.extend(((p,tip,p+1),(p+1,tip,p+2)))
    ids.extend((color,color))


def fern(buf,x,y,z,scale,rng):
    root = Vector((x,y,z-.026))
    phase = rng.uniform(-pi,pi)
    num = rng.randint(6,10)
    for j in range(num):
        a = phase+2*pi*j/num+rng.uniform(-.36,.30)
        direction = Vector((cos(a),sin(a),0))
        side = Vector((-sin(a),cos(a),0))
        L = scale*rng.uniform(.66,1.26)
        h = scale*rng.uniform(.38,.74)
        last = root
        for k in range(1,10):
            t = k/9
            center = root + direction*L*t + Vector((0,0,h*(sin(pi*t*.75)+.17*t)))
            if k%2==0 or k==1:
                tube(buf,last,center,.007*scale*(1-.60*t),.006*scale*(1-.63*t),3,5,False)
                last = center
            breadth = scale*(.064+.19*sin(pi*t)**.81)*(1-.62*t)
            for sign in (-1,1):
                end = center+side*(sign*breadth*rng.uniform(.79,1.16))+direction*(.12*scale)*(1-t*.45)
                end.z += rng.uniform(-.10,.09)*scale
                leaf(buf,center,end,breadth*.26,rng.choices((1,2,3),(57,25,18))[0],.018*scale)


def shrub(buf,x,y,z,scale,rng,birch=False):
    base = Vector((x,y,z-.032))
    for j in range(9 if birch else rng.randint(4,8)):
        a = j*2.399+rng.uniform(-.32,.32)
        axis = Vector((cos(a),sin(a),0))
        up = scale*rng.uniform(.5,1.24)
        ray = scale*rng.uniform(.30,.62)
        start = base+Vector((0,0,.2*up))
        middle = base+axis*ray*.52+Vector((0,0,.54*up))
        end = base+axis*ray+Vector((0,0,up))
        tube(buf,start,middle,scale*.019,scale*.009,0,sides=6)
        tube(buf,middle,end,scale*.009,scale*.003,0,sides=5)
        for i in range(rng.randint(11,17)):
            t = rng.uniform(.28,1.08)
            point = start.lerp(middle,t/.56) if t<.56 else middle.lerp(end,(t-.56)/.44)
            ang = a+(-1 if i%2 else 1)*rng.uniform(.30,1.9)
            L = scale*rng.uniform(.069,.173)
            b = point+Vector((L*cos(ang),L*sin(ang),scale*rng.uniform(-.04,.07)))
            color = rng.choice((4,4,5,9)) if birch else rng.choice((4,4,4,5))
            leaf(buf,point,b,L*rng.uniform(.31,.47),color,.017*scale)


def understory():
    coll = collection("06d · 林下蕨丛、苔藓与幼树")
    rng = random.Random(90612)
    ferns,moss,hazel,dead = batch(),batch(),batch(),batch()
    for i in range(700):
        if i < 208:
            x,y = rng.uniform(-19.2,19.8),rng.uniform(-15.7,-9.38)
        elif i < 330:
            x,y = rng.uniform(11.66,26),rng.uniform(-14.7,15.2)
        elif i < 456:
            x,y = rng.uniform(-25.5,-11.69),rng.uniform(-13.5,18.8)
        elif i < 583:
            x,y = rng.uniform(-14.2,23.5),rng.uniform(7.6,27)
        else:
            d,lat = rng.uniform(1.5,22.3),rng.uniform(-10.5,12.6)
            x = EYE[0]+FORWARD.x*d+RIGHT.x*lat
            y = EYE[1]+FORWARD.y*d+RIGHT.y*lat
        if in_building(x,y,.13) or (y>7.5 and trail_sample(x,y)[0]<1.01):
            continue
        z = ground(x,y)
        if i%5 == 1:
            shrub(hazel,x,y,z,rng.uniform(.42,1.26),rng,i%10==1)
        elif i%5 in (0,2,3):
            fern(ferns,x,y,z,rng.uniform(.38,1.19),rng)
        else:
            for k in range(rng.randint(4,9)):
                r = rng.uniform(.11,.31)
                dx,dy = rng.uniform(-.34,.34),rng.uniform(-.34,.34)
                ellipse(moss,(x+dx,y+dy,ground(x+dx,y+dy)+.035),(r,r*rng.uniform(.62,1.04),r*.32),
                        rng.choice((7,8)),7,4,rng.uniform(-pi,pi))

    # The deeper woodland stays visible through pockets of taller, light-catching saplings.
    for x,y,h in (
        (-12.13,-3.3,2.44),(-12.86,-6.36,1.69),(-13.65,.81,2.26),(-11.0,-10.19,1.63),
        (10.98,-10.50,1.93),(11.94,-6.16,2.07),(12.11,-2.84,2.11),(12.12,3.83,1.83),
        (11.65,8.94,1.89),(5.74,8.23,2.07),(-2.63,8.53,1.95),
        (18.95,-22.24,1.55),(20.28,-19.80,1.64),(24.65,-24.40,1.34),(17.96,-17.52,1.57)
    ):
        shrub(hazel,x,y,ground(x,y),h,rng,True)

    for i in range(16):
        x,y = rng.uniform(12.7,26.7),rng.uniform(-28.3,-11.3)
        radius = rng.uniform(.08,.22)
        a = rng.uniform(-pi,pi)
        L = rng.uniform(1.4,3.6)
        ox,oy = x+L*cos(a),y+L*sin(a)
        if in_building(ox,oy,.36):
            continue
        tube(dead,(x,y,ground(x,y)+radius*.9),(ox,oy,ground(ox,oy)+radius*.71),radius,radius*.74,0,sides=11)
    finish("Bracken · fern beds beside the terrace and path",coll,ferns,UNDER_MATS,smooth=True)
    finish("Hazel and birch · understory",coll,hazel,UNDER_MATS,smooth=True)
    finish("Moss · cushions on moist soil",coll,moss,UNDER_MATS,smooth=True)
    finish("Deadwood · small fallen branches",coll,dead,UNDER_MATS,smooth=True)
    print("Planted fern beds, moss, saplings and ground cover")
