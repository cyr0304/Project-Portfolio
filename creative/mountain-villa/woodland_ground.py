import math

import bpy
from mathutils import Vector
from common import (
    batch, bevel, block, box, bump, collection, ellipse, finish, mesh, ramp, rgba,
    solid, textured, texture_node, random, mn, pi, sin, cos, exp, sqrt,
)

X0, X1, Y0, Y1 = -11.64, 11.62, -9.20, 7.32
EYE = (26.7, -30.4, 5.86)
TARGET = (-.66, -.68, 2.66)
FORWARD = Vector((TARGET[0]-EYE[0], TARGET[1]-EYE[1], 0)).normalized()
RIGHT = Vector((FORWARD.y, -FORWARD.x, 0))
TRAIL = [(8.20,7.54,.835),(8.28,9.8,1.12),(9.58,12.4,1.71),
         (12.54,14.80,2.57),(15.18,17.55,3.60),(15.56,21.2,4.81),
         (13.08,24.10,6.16),(12.04,27.5,7.29),(13.65,31.2,8.45)]


def smooth(a, b, x):
    t = min(1,max(0,(x-a)/(b-a)))
    return t*t*(3-2*t)


def noise(x,y,scale,seed=7.12):
    return mn.noise(Vector((x*scale,y*scale,seed)))


def trail_sample(x,y):
    closest = 1e9
    elev = 0
    for a,b in zip(TRAIL,TRAIL[1:]):
        dx,dy = b[0]-a[0],b[1]-a[1]
        t = max(0,min(1,((x-a[0])*dx+(y-a[1])*dy)/(dx*dx+dy*dy)))
        ds = (x-a[0]-dx*t)**2 + (y-a[1]-dy*t)**2
        if ds < closest:
            closest = ds
            elev = a[2]+(b[2]-a[2])*t
    return sqrt(closest),elev


def ground(x,y):
    west,east = max(0,X0-x),max(0,x-X1)
    front,back = max(0,Y0-y),max(0,y-Y1)
    outside = max(x-X1,X0-x,y-Y1,Y0-y)
    if outside <= -.12:
        return -2.52 + .11*noise(x,y,.23)
    z = -.53
    z += west*(.39+.17*smooth(-12,12,y))*(1-.36*smooth(28,52,west))
    z += east*(.135+.32*smooth(-20,3,y))*(1-.27*smooth(26,46,east))
    z += back*(.32+.13*cos(x*.079))*(1-.25*smooth(41,78,back))
    z -= 3.45*exp(-((front-7.2)/5.2)**2)*smooth(0,2.3,front)
    z += max(0,front-11.7)*(.37+.067*cos(x*.078))
    z += (1.55*noise(x,y,.126,2.1)+.52*noise(x,y,.36,3.65)
          +.20*noise(x,y,1.18,7.9))*smooth(.12,2.4,outside)
    if y > 7.32 and 3.2 < x < 20.2 and y < 36:
        dist,h = trail_sample(x,y)
        fraction = (1-smooth(.76,2.55,dist))*smooth(7.32,7.59,y)
        z = z*(1-fraction)+(h-.09)*fraction
    return z


def terrain_material():
    mat,nt,p = solid("Forest floor | moss, needles and loam","434C34",.93)
    tx = texture_node(nt,.62,5,(1.1,1.1,1.7),(-720,180))
    shades = ramp(nt,tx.outputs["Fac"],[(.21,"272D22"),(.39,"363B2B"),
        (.55,"536244"),(.69,"667452"),(.85,"7D8961")],(-455,190))
    grit = texture_node(nt,18.2,3,(1,1,1.7),(-710,-160))
    speck = ramp(nt,grit.outputs["Fac"],[(.25,"5C6356"),(.72,"A5A382")],(-450,-58))
    color = nt.nodes.new("ShaderNodeMixRGB")
    color.blend_type = "MULTIPLY"
    color.location = (-148,142)
    color.inputs[0].default_value = .58
    nt.links.new(shades.outputs[0],color.inputs[1])
    nt.links.new(speck.outputs[0],color.inputs[2])
    nt.links.new(color.outputs[0],p.inputs["Base Color"])
    coarse = bump(nt,p,tx.outputs["Fac"],.35,.095,(36,-155))
    fine = bump(nt,p,grit.outputs["Fac"],.33,.025,(190,-85))
    nt.links.new(coarse.outputs[0],fine.inputs["Normal"])
    return mat


def rock_material():
    mat,nt,p = solid("Woodland granite | damp moss and mica","666C5D",.80)
    n = texture_node(nt,3.4,4,(1.1,1.0,3.5),(-690,110))
    stone = ramp(nt,n.outputs["Fac"],[(.17,"323A33"),(.45,"595F56"),(.65,"77786B"),(.84,"999487")],(-444,168))
    moss = ramp(nt,n.outputs["Fac"],[(.16,"384630"),(.52,"5F6E43"),(.79,"89935B")],(-447,-51))
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    geo.location = (-930,420)
    z = nt.nodes.new("ShaderNodeSeparateXYZ")
    z.location = (-706,420)
    nt.links.new(geo.outputs["Normal"],z.inputs[0])
    slope = ramp(nt,z.outputs["Z"],[(.25,(0,0,0,1)),(.80,(.70,.70,.70,1))],(-478,392))
    mix = nt.nodes.new("ShaderNodeMixRGB")
    mix.location = (-75,135)
    nt.links.new(slope.outputs[0],mix.inputs[0])
    nt.links.new(stone.outputs[0],mix.inputs[1])
    nt.links.new(moss.outputs[0],mix.inputs[2])
    nt.links.new(mix.outputs[0],p.inputs["Base Color"])
    flecks = texture_node(nt,37,3,(1,1,3.1),(-660,-295))
    bump(nt,p,flecks.outputs["Fac"],.46,.041,(150,-140))
    return mat


def ring_rock(buf, pos, size, angle, rng, detail=10, idx=0):
    verts,faces,ids = buf
    x,y,z = pos
    a,b,c = size
    start = len(verts)
    radials = [rng.uniform(.81,1.19) for j in range(detail)]
    for h,r in ((-.57,.69),(-.22,1),(.19,.89),(.52,.66),(.66,.32)):
        for j in range(detail):
            th = 2*pi*j/detail + angle + rng.uniform(-.10,.10)
            radius = r*radials[j]*rng.uniform(.91,1.09)
            dx = a*radius*cos(th)
            dy = b*radius*sin(th)
            verts.append((x+dx+.18*a*h,y+dy-.16*b*h,
                          z+c*(h+.15*dx/a+rng.uniform(-.099,.099))))
    for i in range(4):
        k = start+i*detail
        for j in range(detail):
            q = (j+1)%detail
            faces.append((k+j,k+q,k+detail+q,k+detail+j))
            ids.append(idx)
    faces.append(tuple(start+4*detail+j for j in range(detail)))
    ids.append(idx)


def make_ground():
    terrain = collection("05 · 林地与山坡")
    paths = collection("05b · 入林步道和场地边界")
    soil = terrain_material()
    granite = rock_material()
    gravel = textured("Forest path | crushed shale",("4E4C40","777468","938B77"),.93,5.7,39,.031)

    # The inner terrain is cut below the terrace and the pool, then rises around the clearing.
    xs = sorted(set([-57+110*i/259 for i in range(260)]+[X0-.18,X0-.10,X0,X1,X1+.10,X1+.18]))
    ys = sorted(set([-52+125*i/267 for i in range(268)]+[Y0-.19,Y0-.10,Y0,Y1,Y1+.11,Y1+.18]))
    verts = [(x,y,ground(x,y)) for y in ys for x in xs]
    n = len(xs)
    faces = []
    for j in range(len(ys)-1):
        for i in range(n-1):
            k = j*n+i
            faces.append((k,k+1,k+n+1,k+n))
    mesh("Half-slope · a cut within the forest floor",terrain,verts,faces,[soil],smooth=True)

    # Higher land on the far side of the ravine gives continuous forest behind the house.
    far_verts = []
    far_faces = []
    nx,ny = 129,74
    for j in range(ny+1):
        y = 69+1.1*j
        for i in range(nx+1):
            x = -91+1.36*i
            z = ground(x,y) + (6.5+5.2*sin(.063*x+.54))*smooth(71,106,y)
            far_verts.append((x,y,z))
    for j in range(ny):
        for i in range(nx):
            k = j*(nx+1)+i
            far_faces.append((k,k+1,k+nx+2,k+nx+1))
    mesh("Upper woodland · continuous mountain fold",terrain,far_verts,far_faces,[soil],smooth=True)

    rng = random.Random(52081)
    rocks = batch()
    for i in range(410):
        if i < 128:
            x,y = rng.uniform(-23.4,20.1),rng.uniform(-15.65,-9.55)
        elif i < 215:
            x,y = rng.uniform(-23.8,-11.9),rng.uniform(-14.5,16.5)
        elif i < 304:
            x,y = rng.uniform(12.0,28),rng.uniform(-20.2,19.5)
        else:
            x,y = rng.uniform(-25,24),rng.uniform(8.01,30.0)
        if y > 7.32 and trail_sample(x,y)[0] < 1.12:
            continue
        a = rng.uniform(.16,1.23)**1.34
        z = ground(x,y)-.115*a
        ring_rock(rocks,(x,y,z),(a*rng.uniform(.73,1.42),a*rng.uniform(.41,1.08),a*rng.uniform(.33,1.05)),
                  rng.uniform(0,pi),rng,8)
    for x,y,a,b,c in (
        (-12.18,-6.5,1.80,1.77,1.50),(-13.26,-3.4,1.8,1.4,1.67),(-14.40,1.10,2.66,1.68,1.9),
        (-8.12,-10.73,1.33,1.11,1.06),(-5.42,-10.04,1.48,.96,.78),(7.05,-10.30,1.73,1.05,.96),
        (12.69,-6.7,1.68,1.56,1.56),(13.20,-2.8,2.03,1.57,1.57),(12.72,2.56,1.88,1.55,1.84),
        (14.80,-16.38,2.7,1.57,1.83),(19.20,-22.28,2.43,1.29,1.47),
        (23.12,-24.71,2.31,1.38,1.32),(24.61,-28.12,2.39,1.60,1.51),
        (15.33,-12.0,2.46,1.89,1.84),(-11.55,8.54,1.38,1.28,1.28),
    ):
        ring_rock(rocks,(x,y,ground(x,y)+.14*c),(a,b,c),rng.uniform(-.35,.35),rng,11)
    finish("Wet granite · ledges and scattered glacial stones",terrain,rocks,[granite],.040,True,2)

    # Low stone lips replace the exposed cliff podium, with the overflow landing in gravel.
    limestone = "Limestone | smoke"
    box("Lawn edge · west terrace footing",paths,(-7.56,-9.035,-.262),(7.98,.35,.51),limestone,.022)
    box("Overflow garden · pebble catch strip",paths,(3.71,-9.24,-.730),(14.32,.47,.114),gravel,.018)
    box("Garden edge · east terrace footing",paths,(11.48,-.82,-.272),(.31,16.22,.525),limestone,.023)
    bank = batch()
    for i in range(205):
        x = rng.uniform(-3.47,10.96)
        y = rng.uniform(-9.65,-9.33)
        a = rng.uniform(.025,.143)
        ellipse(bank,(x,y,max(-.70,ground(x,y))+.014),(a,a*rng.uniform(.48,1.25),a*.42),0,7,4)
    finish("Overflow garden · rounded river gravel",paths,bank,[granite],smooth=True)

    # The approach follows the contour, using short flights of uneven limestone treads.
    tread = batch()
    edging = batch()
    for seg,(a,b) in enumerate(zip(TRAIL,TRAIL[1:])):
        length = sqrt((b[0]-a[0])**2+(b[1]-a[1])**2)
        angle = math.atan2(b[1]-a[1],b[0]-a[0])-pi/2
        count = max(3,round(length/.43))
        for j in range(count):
            t = (j+.5)/count
            x,y,z = (a[k]+(b[k]-a[k])*t for k in range(3))
            w = (1.81 if seg == 0 else 1.48)+rng.uniform(-.12,.13)
            depth = length/count + .017
            idx = rng.choices((0,1,2),(58,29,13))[0]
            block(tread,(x,y,z-.08),(w,depth,.16),idx,angle,irregular=.012,rng=rng)
            for side in (-1,1):
                if rng.random()<.68:
                    px = x+(w*.58)*cos(angle)*side
                    py = y+(w*.58)*sin(angle)*side
                    ring_rock(edging,(px,py,ground(px,py)+.04),(.18,.23,.14),angle,rng,6)
    finish("Forest entry · contour treads",paths,tread,
           ["Limestone | smoke","Limestone | dune","Ashlar | charcoal"],.019)
    finish("Forest entry · stone shoulders",paths,edging,[granite],.015,True)

    approach = batch()
    for i in range(9):
        x = -10.50-.46*i
        y = -9.32-.54*i
        z = ground(x,y)+.043
        block(approach,(x,y,z-.035),(.79,.49,.12),i%3,-.45,irregular=.016,rng=rng)
    finish("Woodland footpath · stepping slabs",paths,approach,
           ["Limestone | smoke","Limestone | dune","Ashlar | charcoal"],.014)
    print("Cut the half-slope clearing, softened the terrace edge, and laid a winding forest entry")
