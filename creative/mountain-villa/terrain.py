land = renew("05 · Mountains and granite ledge")


def terrain_mat(key, soil, rock, amount, scale, mist, relief):
    mat, nt, p = solid(key, soil[1], .93)
    tex = texture_node(nt,scale,4,(1,1,2.1),(-570,80))
    earth = ramp(nt,tex.outputs["Fac"],list(zip((.19,.54,.81),soil)),(-325,235))
    grit = ramp(nt,tex.outputs["Fac"],list(zip((.18,.52,.79),rock)),(-325,-17))
    ns, lk = nt.nodes, nt.links
    geom = ns.new("ShaderNodeNewGeometry")
    geom.location = (-1080,450)
    normal = ns.new("ShaderNodeSeparateXYZ")
    normal.location = (-820,420)
    lk.new(geom.outputs["Normal"],normal.inputs[0])
    steepness = ramp(nt,normal.outputs["Z"],[(amount[0],(1,1,1,1)),(amount[1],(0,0,0,1))],(-576,415))
    mix = ns.new("ShaderNodeMixRGB")
    mix.location = (85,135)
    lk.new(steepness.outputs[0],mix.inputs[0])
    lk.new(earth.outputs[0],mix.inputs[1])
    lk.new(grit.outputs[0],mix.inputs[2])
    lk.new(mix.outputs[0],p.inputs["Base Color"])
    lk.new(mix.outputs[0],p.inputs["Emission Color"])
    p.inputs["Emission Strength"].default_value = mist
    if relief > 0:
        stone = texture_node(nt,scale*8.9,3,(1,1,2.9),(-630,-350))
        bump(nt,p,stone.outputs["Fac"],.41,relief,(144,-159))
    return mat


terrain_mat("Terrain | granite and meadow",("3B4633","505746","777359"),
            ("5C5E55","77766C","A39D8E"),(.49,.86),.82,.012,.056)
terrain_mat("Range | fir and shale",("354B3B","475D49","667061"),
            ("55645F","707C72","828B81"),(.52,.89),.51,.087,.11)
terrain_mat("Range | glacial granite",("536A68","657D7C","839293"),
            ("617B85","798F95","9BA9AC"),(.53,.92),.31,.18,.07)
terrain_mat("Range | distant slate",("6D8A98","8196A2","9CAEB4"),
            ("7993A4","90A4AF","ADBDC6"),(.49,.93),.14,.31,0)
terrain_mat("Range | atmospheric blue",("8EA9B9","A4B9C7","B6C8D2"),
            ("97B0BF","AAC0CE","BDCFD8"),(.47,.93),.075,.43,0)
textured("Rock | weathered granite",("57584D","76766C","969286"),.86,3.0,42,.026,(1.0,1.0,2.6))
textured("Rock | graphite seams",("3E453A","575C4E","767563"),.94,3.6,40,.022,(1.0,1.0,4.5))


def surface(name, dims, sections, coll, material, spec=None):
    xmin,xmax,ymin,ymax = dims
    nx,ny = sections
    verts,faces = [],[]
    for j in range(ny+1):
        y = ymin+(ymax-ymin)*j/ny
        for i in range(nx+1):
            x = xmin+(xmax-xmin)*i/nx
            z = ridge_height(x,y,spec) if spec is not None else ground(x,y)
            p = (AX*x+DX*y,AY*x+DY*y,z) if spec is not None else (x,y,z)
            verts.append(p)
    for j in range(ny):
        for i in range(nx):
            k = j*(nx+1)+i
            faces.append((k,k+1,k+nx+2,k+nx+1))
    return mesh(name,coll,verts,faces,[material],smooth=True)


surface("Alpine ledge · shaped bedrock",(-47,43,-40,46),(232,214),land,"Terrain | granite and meadow")
materials = ["Range | fir and shale","Range | glacial granite","Range | distant slate","Range | atmospheric blue"]
for spec, material in zip(RIDGES,materials):
    name,center,width,span = spec[:4]
    surface(name,(-span,span,center-width-6,center+width+13),(274,92),land,material,spec)
lake, tree, shader = solid("Lake | glacial water", "426A71", .28, .18)
flicker = texture_node(tree, 1.8, 2.6, (.52,2.4,1))
bump(tree,shader,flicker.outputs["Fac"],.22,.008)
v = [(AX*u+DX*d,AY*u+DY*d,-23.25) for u,d in [(-155,38),(155,38),(155,215),(-155,215)]]
mesh("Lower valley · alpine tarn",land,v,[(0,1,2,3)],[lake])

# Granite outcrops nest the retaining wall into the slope.
rng = random.Random(4201)
rocks = batch()
for i in range(272):
    if i < 92:
        x,y = rng.uniform(-18.8,14.8),rng.uniform(-13.7,-9.24)
    elif i < 172:
        x,y = rng.uniform(11.6,29.0),rng.uniform(-12.6,11)
    elif i < 248:
        x,y = rng.uniform(-23,-11.6),rng.uniform(-15.0,12.7)
    else:
        x,y = rng.uniform(-29.0,20),rng.uniform(7.9,24.8)
    scale = rng.uniform(.21,1.21)**1.39
    z = ground(x,y)-scale*.11
    sx,sy,sz = scale*rng.uniform(.71,1.47),scale*rng.uniform(.42,1.05),scale*rng.uniform(.31,.76)
    begin = len(rocks[0])
    ellipse(rocks,(x,y,z),(sx,sy,sz),rng.choices((0,1),(4,1))[0],rng.randint(7,10),5,rng.uniform(-pi,pi))
    for v in range(begin,len(rocks[0])):
        px,py,pz = rocks[0][v]
        factor = rng.uniform(.71,1.15)
        rocks[0][v] = (x+(px-x)*factor,y+(py-y)*factor,z+(pz-z)*factor+rng.uniform(-.14,.14)*scale)

for x,y,rx,ry,rz in [
    (-13.7,-8.9,3.15,1.97,1.44),(-12.0,-11.8,2.65,1.54,1.69),
    (-5.6,-10.4,2.75,1.11,1.18),(-.3,-10.0,2.43,1.15,1.04),
    (5.6,-9.94,3.25,1.12,1.32),(10.3,-10.8,2.60,1.83,1.67),
    (12.62,-5.82,2.28,1.82,1.80),(13.13,-2.5,2.18,1.82,1.43),
    (12.32,5.63,2.34,1.81,1.43),(-15.75,4.11,2.85,2.46,1.42)
]:
    z = ground(x,y)+rz*.27
    begin = len(rocks[0])
    ellipse(rocks,(x,y,z),(rx,ry,rz),0,12,6,-.2)
    for v in range(begin,len(rocks[0])):
        px,py,pz = rocks[0][v]
        a = rng.uniform(.78,1.12)
        rocks[0][v] = (x+(px-x)*a+.16*(pz-z),y+(py-y)*a,z+(pz-z)*a)
finish("Alpine ledge · talus and exposed outcrops",land,rocks,["Rock | weathered granite","Rock | graphite seams"],smooth=True)

# Inclined beds run beneath the ledge so the rocks read as part of the hill.
strata = batch()
for x,y,rx,ry,rz in [(-11.24,-9.96,2.48,1.19,1.44),(-7.50,-10.24,2.66,1.43,1.18),
                      (-2.52,-10.10,2.87,1.25,1.15),(2.98,-10.20,2.18,1.31,1.11),
                      (7.31,-10.37,2.65,1.25,1.15),(10.98,-10.52,2.51,1.59,1.31),
                      (12.37,-7.52,1.45,2.27,1.72)]:
    verts,faces,ids = strata
    start = len(verts)
    z = ground(x,y)+.64*rz
    sides = 9
    ang = rng.uniform(-.22,.22)
    contour = [rng.uniform(.80,1.13) for j in range(sides)]
    for j,(radius,h) in enumerate(((.74,-1.17),(1,-.62),(.90,.13),(.64,.70),(.39,.85))):
        for k in range(sides):
            a = 2*pi*k/sides+ang
            r = radius*contour[k]*rng.uniform(.82,1.16)
            xx,yy = x+rx*r*cos(a)-.23*h,y+ry*r*sin(a)+.28*h
            verts.append((xx,yy,z+rz*h+.12*(xx-x)+rng.uniform(-.15,.15)))
    for j in range(4):
        for k in range(sides):
            a = start+j*sides
            b = (k+1)%sides
            faces.append((a+k,a+b,a+sides+b,a+sides+k))
            ids.append(1 if (j%2==0 and rng.random()<.55) else 0)
    faces.append(tuple(start+4*sides+k for k in range(sides)))
    ids.append(0)
finish("Granite · folded beds under terrace",land,strata,["Rock | weathered granite","Rock | graphite seams"],.055,True,3)
print("Built relief, valley water, and granite outcrops")
