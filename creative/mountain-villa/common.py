import bpy
import math
import random
from mathutils import Vector
from mathutils import noise as mn
from math import sin, cos, pi, sqrt, exp, radians

SCENE = "QILAN | Ridge House"
scene = bpy.data.scenes.get(SCENE)
if scene is None:
    scene = bpy.data.scenes.new(SCENE)
bpy.context.window.scene = scene


def collection(name):
    target = bpy.data.collections.get(name)
    if target is None:
        target = bpy.data.collections.new(name)
        scene.collection.children.link(target)
    return target


def renew(name):
    target = collection(name)
    for ob in list(target.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    return target


def srgb(value):
    value = value.lstrip("#")
    rgb = [int(value[i:i+2], 16) / 255 for i in (0, 2, 4)]
    return tuple(v / 12.92 if v < .04045 else ((v + .055) / 1.055)**2.4 for v in rgb)


def rgba(value):
    return (*srgb(value), 1)


def m(key):
    return bpy.data.materials[key]


def solid(key, color, rough=.4, metal=0):
    mat = bpy.data.materials.get(key)
    if mat is None:
        mat = bpy.data.materials.new(key)
    mat.diffuse_color = rgba(color)
    mat.use_nodes = True
    tree = mat.node_tree
    tree.nodes.clear()
    p = tree.nodes.new("ShaderNodeBsdfPrincipled")
    p.location = (380, 40)
    p.inputs["Base Color"].default_value = rgba(color)
    p.inputs["Roughness"].default_value = rough
    p.inputs["Metallic"].default_value = metal
    out = tree.nodes.new("ShaderNodeOutputMaterial")
    out.location = (710, 40)
    tree.links.new(p.outputs[0], out.inputs["Surface"])
    return mat, tree, p


def texture_node(tree, scale, detail=3, stretch=(1, 1, 1), loc=(-420, 100)):
    ns, lk = tree.nodes, tree.links
    coord = ns.new("ShaderNodeNewGeometry")
    coord.location = (loc[0]-410, loc[1])
    vector = ns.new("ShaderNodeVectorMath")
    vector.operation = "MULTIPLY"
    vector.inputs[1].default_value = stretch
    vector.location = (loc[0]-220, loc[1])
    tex = ns.new("ShaderNodeTexNoise")
    tex.location = loc
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Detail"].default_value = detail
    tex.inputs["Roughness"].default_value = .69
    lk.new(coord.outputs["Position"], vector.inputs[0])
    lk.new(vector.outputs[0], tex.inputs["Vector"])
    return tex


def ramp(tree, source, stops, loc=(-120, 140)):
    node = tree.nodes.new("ShaderNodeValToRGB")
    node.location = loc
    cr = node.color_ramp
    cr.elements.remove(cr.elements[1])
    for i, (position, color) in enumerate(stops):
        el = cr.elements[0] if i == 0 else cr.elements.new(position)
        el.position = position
        el.color = rgba(color) if isinstance(color, str) else color
    tree.links.new(source, node.inputs["Fac"])
    return node


def bump(tree, p, height, strength, distance, loc=(145, -150)):
    node = tree.nodes.new("ShaderNodeBump")
    node.location = loc
    node.inputs["Strength"].default_value = strength
    node.inputs["Distance"].default_value = distance
    tree.links.new(height, node.inputs["Height"])
    tree.links.new(node.outputs[0], p.inputs["Normal"])
    return node


def textured(key, colors, rough, scale, micro, distance, stretch=(1, 1, 1)):
    mat, tree, p = solid(key, colors[1], rough)
    broad = texture_node(tree, scale, 4, stretch)
    r = ramp(tree, broad.outputs["Fac"], list(zip((.23, .52, .77), colors)))
    tree.links.new(r.outputs[0], p.inputs["Base Color"])
    grain = texture_node(tree, micro, 2, stretch, (-410, -200))
    fine = bump(tree, p, grain.outputs["Fac"], .33, distance, (128, -135))
    relief = bump(tree, p, broad.outputs["Fac"], .17, distance*1.8, (146, -365))
    tree.links.new(relief.outputs[0], fine.inputs["Normal"])
    tree.links.new(fine.outputs[0], p.inputs["Normal"])
    return mat


def emit(key, color, strength):
    mat, tree, p = solid(key, color, .34)
    p.inputs["Emission Color"].default_value = rgba(color)
    p.inputs["Emission Strength"].default_value = strength
    return mat


def mesh(name, coll, verts, faces, mats, indices=None, smooth=False):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts, [], faces)
    data.update()
    ob = bpy.data.objects.new(name, data)
    coll.objects.link(ob)
    for mat in mats:
        data.materials.append(m(mat) if isinstance(mat, str) else mat)
    if indices is not None:
        data.polygons.foreach_set("material_index", indices)
    if smooth:
        data.polygons.foreach_set("use_smooth", [True]*len(data.polygons))
    return ob


def bevel(ob, radius, segments=2):
    if radius > 0:
        mod = ob.modifiers.new("Rounded edges", "BEVEL")
        mod.width = radius
        mod.segments = segments
        mod.affect = "EDGES"
        mod = ob.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
    return ob


def batch():
    return ([], [], [])


def block(buf, pos, size, idx=0, angle=0, irregular=0, rng=None):
    verts, faces, ids = buf
    x, y, z = pos
    a, b, c = [v*.5 for v in size]
    cs, sn = cos(angle), sin(angle)
    start = len(verts)
    for dx, dy, dz in ((-a,-b,-c),(a,-b,-c),(a,b,-c),(-a,b,-c),
                       (-a,-b,c),(a,-b,c),(a,b,c),(-a,b,c)):
        if irregular > 0:
            dx += rng.uniform(-irregular, irregular)
            dy += rng.uniform(-irregular, irregular)
            dz += rng.uniform(-irregular, irregular)*.45
        verts.append((x+dx*cs-dy*sn, y+dx*sn+dy*cs, z+dz))
    for face in ((0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)):
        faces.append(tuple(start+i for i in face))
        ids.append(idx)


def finish(name, coll, buf, mats, roundness=0, smooth=False, segments=2):
    ob = mesh(name, coll, buf[0], buf[1], mats, buf[2], smooth)
    return bevel(ob, roundness, segments)


def box(name, coll, pos, size, mat, roundness=.012, angle=0, segments=2):
    buf = batch()
    block(buf, (0, 0, 0), size)
    ob = finish(name, coll, buf, [mat], roundness, segments=segments)
    ob.location = pos
    ob.rotation_euler.z = angle
    return ob


def pane(name, coll, vertices, mat="Glazing | low iron"):
    return mesh(name, coll, vertices, [(0,1,2,3)], [mat])


def tube(buf, a, b, ra, rb, idx=0, sides=12, caps=True):
    verts, faces, ids = buf
    va, vb = Vector(a), Vector(b)
    axis = (vb-va).normalized()
    u = axis.cross(Vector((0,0,1)))
    if u.length < .001:
        u = axis.cross(Vector((1,0,0)))
    u.normalize()
    v = axis.cross(u)
    start = len(verts)
    for origin, radius in ((va,ra),(vb,rb)):
        for k in range(sides):
            theta = 2*pi*k/sides
            verts.append(tuple(origin + radius*(cos(theta)*u + sin(theta)*v)))
    for k in range(sides):
        nxt = (k+1)%sides
        faces.append((start+k,start+nxt,start+sides+nxt,start+sides+k))
        ids.append(idx)
    if caps:
        faces.append(tuple(start+k for k in range(sides-1,-1,-1)))
        faces.append(tuple(start+sides+k for k in range(sides)))
        ids.extend((idx, idx))


def cyl(name, coll, pos, radius, height, mat, roundness=.008, sides=32, top=None):
    buf = batch()
    tube(buf, (0,0,-height/2), (0,0,height/2), radius,
         radius if top is None else top, sides=sides)
    ob = finish(name, coll, buf, [mat], roundness, True)
    ob.location = pos
    return ob


def ellipse(buf, pos, size, idx=0, sides=16, rings=8, angle=0):
    verts, faces, ids = buf
    start = len(verts)
    x, y, z = pos
    rx, ry, rz = size
    cs, sn = cos(angle), sin(angle)
    verts.append((x, y, z-rz))
    for j in range(1, rings):
        phi = pi*j/rings
        for i in range(sides):
            th = 2*pi*i/sides
            dx,dy = rx*sin(phi)*cos(th), ry*sin(phi)*sin(th)
            verts.append((x+cs*dx-sn*dy, y+sn*dx+cs*dy, z-rz*cos(phi)))
    top = len(verts)
    verts.append((x, y, z+rz))
    for i in range(sides):
        nxt = (i+1)%sides
        faces.append((start,start+1+nxt,start+1+i))
        ids.append(idx)
        for j in range(rings-2):
            q = start+1+j*sides
            faces.append((q+i,q+nxt,q+sides+nxt,q+sides+i))
            ids.append(idx)
        end = top-sides
        faces.append((end+i,end+nxt,top))
        ids.append(idx)


def sphere(name, coll, pos, size, mat):
    buf = batch()
    ellipse(buf, (0,0,0), size, sides=28, rings=14)
    ob = finish(name, coll, buf, [mat], smooth=True)
    ob.location = pos
    return ob


def curve(name, coll, points, thickness, mat):
    data = bpy.data.curves.new(name, "CURVE")
    data.dimensions = "3D"
    data.bevel_depth = thickness
    data.bevel_resolution = 2
    spline = data.splines.new("POLY")
    spline.points.add(len(points)-1)
    for p, (x,y,z) in zip(spline.points,points):
        p.co = (x,y,z,1)
    ob = bpy.data.objects.new(name, data)
    coll.objects.link(ob)
    data.materials.append(m(mat))
    return ob


def local(pos, theta, x, y, z):
    return (pos[0]+cos(theta)*x-sin(theta)*y, pos[1]+sin(theta)*x+cos(theta)*y, pos[2]+z)


def light(name, coll, pos, target, kind, watts, color, size=1, length=None):
    data = bpy.data.lights.new(name, kind)
    data.energy = watts
    data.color = srgb(color)
    if kind == "AREA":
        data.shape = "RECTANGLE" if length is not None else "DISK"
        data.size = size
        if length is not None:
            data.size_y = length
    elif kind == "POINT":
        data.shadow_soft_size = size
    ob = bpy.data.objects.new(name, data)
    coll.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(target)-ob.location).to_track_quat("-Z","Y").to_euler()
    return ob


def camera(name, coll, pos, target, lens, shift=0):
    data = bpy.data.cameras.new(name)
    data.lens = lens
    data.clip_end = 850
    data.shift_y = shift
    ob = bpy.data.objects.new(name, data)
    coll.objects.link(ob)
    ob.location = pos
    ob.rotation_euler = (Vector(target)-ob.location).to_track_quat("-Z","Y").to_euler()
    return ob
