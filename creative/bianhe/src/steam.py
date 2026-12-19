"""Small true 3D procedural vapour volumes above two kitchen pots. No domain cache or billboards."""
import math, bpy
def add_plume(link, node, plug, x,y,index):
    m=bpy.data.materials.new('余温 · 水汽 %02d'%index);m.use_nodes=True;t=m.node_tree
    t.nodes.remove(t.nodes.get('Principled BSDF'))
    a=node(t,'ShaderNodeTexCoord',-1400,300)
    sep=node(t,'ShaderNodeSeparateXYZ',-940,550);plug(t,a,'Generated',sep,0)
    w=node(t,'ShaderNodeVectorMath',-1160,240);w.operation='SUBTRACT';w.inputs[1].default_value=(.5,.5,0.)
    plug(t,a,'Generated',w,0)
    adv=node(t,'ShaderNodeVectorMath',-1180,-120);adv.operation='ADD';plug(t,a,'Object',adv,0)
    for fr in (1,1440):
        adv.inputs[1].default_value=(0.,index,-fr*.008)
        adv.inputs[1].keyframe_insert('default_value',frame=fr)
    tex=node(t,'ShaderNodeTexNoise',-912,-150);tex.inputs['Scale'].default_value=3.24;tex.inputs['Detail'].default_value=3.51;tex.inputs['Roughness'].default_value=.67
    plug(t,adv,0,tex,'Vector')
    mask=node(t,'ShaderNodeVectorMath',-927,266);mask.operation='MULTIPLY';mask.inputs[1].default_value=(1.,1.,0.)
    plug(t,w,0,mask,0)
    rad=node(t,'ShaderNodeVectorMath',-721,260);rad.operation='LENGTH';plug(t,mask,0,rad,0)
    fade=node(t,'ShaderNodeMapRange',-698,581);fade.interpolation_type='SMOOTHSTEP';fade.inputs[1].default_value=.12;fade.inputs[2].default_value=.94
    fade.inputs[3].default_value=1.;fade.inputs[4].default_value=0.;plug(t,sep,'Z',fade,0)
    fb=node(t,'ShaderNodeMapRange',-502,270);fb.inputs[1].default_value=.036;fb.inputs[2].default_value=.475;fb.inputs[3].default_value=1.;fb.inputs[4].default_value=0.
    plug(t,rad,'Value',fb,0)
    fl=node(t,'ShaderNodeMapRange',-652,-150);fl.inputs[1].default_value=.391;fl.inputs[2].default_value=.68;fl.inputs[3].default_value=0.;fl.inputs[4].default_value=.795
    plug(t,tex,'Fac',fl,0)
    p=node(t,'ShaderNodeMath',-231,400);p.operation='MULTIPLY';plug(t,fb,0,p,0);plug(t,fade,0,p,1)
    q=node(t,'ShaderNodeMath',-55,218);q.operation='MULTIPLY';plug(t,p,0,q,0);plug(t,fl,0,q,1)
    scatter=node(t,'ShaderNodeVolumeScatter',171,60);scatter.inputs['Color'].default_value=(.88,.90,.97,1.)
    scatter.inputs['Anisotropy'].default_value=.19
    plug(t,q,0,scatter,'Density')
    out=t.nodes.get('Material Output');out.location=(450,190);plug(t,scatter,0,out,'Volume')
    verts=[];faces=[]
    for j in range(7):
        frac=j/6;r=.138+.284*frac
        for k in range(16):
            theta=k*math.pi/8
            verts.append((r*math.cos(theta)-.144*frac,r*math.sin(theta)+.201*frac,1.36*frac))
        if j:
            for k in range(16):
                a=(j-1)*16+k;b=(j-1)*16+(k+1)%16
                faces.append((a,b,b+16,a+16))
    faces.extend([tuple(reversed(range(16))),tuple(range(96,112))])
    mesh=bpy.data.meshes.new('蒸汽包络 %02d'%index);mesh.from_pydata(verts,[],faces);mesh.materials.append(m);mesh.update()
    o=link(mesh.name,mesh,'08 · 生活痕迹 | Market');o.location=(x,y,3.355);o.display_type='WIRE'
    for fr in range(1,1452,12):
        o.rotation_euler.x=.06*math.sin(fr*.055+index)
        o.rotation_euler.y=.09*math.cos(fr*.062+index)
        o.keyframe_insert('rotation_euler',frame=fr)
