"""Headless Blender 4.3+ build. Run from this folder; mesh and pigments wholly embedded."""
from pathlib import Path
import bpy, os, sys, math, struct, numpy as np
from mathutils import Vector
from math import sin,cos,pi
root=Path(__file__).parent.absolute()
sys.path.insert(0,str(root))
import geo,cameras
bpy.ops.wm.read_factory_settings(use_empty=True)
sc=bpy.context.scene;sc.name='汴水春晓 | At the Rainbow Bridge'
sc.unit_settings.system='METRIC';sc.unit_settings.scale_length=1.
sc.frame_start=1;sc.frame_end=1440;sc.render.fps=24
sc.render.resolution_x=3840;sc.render.resolution_y=2160;sc.render.resolution_percentage=100
sc.render.engine='CYCLES';sc.cycles.samples=32;sc.cycles.use_denoising=True;sc.cycles.use_adaptive_sampling=True;sc.cycles.adaptive_threshold=.065;sc.cycles.adaptive_min_samples=6
sc.cycles.max_bounces=5;sc.cycles.diffuse_bounces=2;sc.cycles.glossy_bounces=2;sc.cycles.transmission_bounces=2
sc.cycles.sample_clamp_indirect=3.;sc.render.image_settings.file_format='PNG'
sc.render.filepath='//frames/汴河_'
sc.view_settings.look='AgX - Medium High Contrast';sc.view_settings.exposure=0.0
sc.render.use_persistent_data=False
sc['Restoration_note']='Interprets a handscroll as a composite spatial world. Historical order, not a surveyed plan. See 读我 in the Text Editor.'
groups={}
def collect(name):
    if name not in groups:
        c=bpy.data.collections.new(name);sc.collection.children.link(c);groups[name]=c
    return groups[name]
def link(name,data,collection):
    obj=bpy.data.objects.new(name,data);collect(collection).objects.link(obj);return obj
def node(tree,kind,x,y):
    n=tree.nodes.new(kind);n.location=(x,y);return n
def plug(t,a,o,b,i):
    t.links.new(a.outputs[o],b.inputs[i])
world=bpy.data.worlds.new('薄霭 · April air');sc.world=world;world.use_nodes=True
t=world.node_tree;bg=t.nodes.get('Background');bg.inputs[1].default_value=.18
sky=node(t,'ShaderNodeTexSky',-570,220);sky.sky_type='NISHITA';sky.sun_disc=False;sky.sun_elevation=math.radians(31);sky.sun_rotation=-1.11;sky.air_density=1.1;sky.dust_density=2.37
# Match the distant terrestrial atmosphere at the physical horizon without painting a background.
vec=node(t,'ShaderNodeTexCoord',-1120,-250);sep=node(t,'ShaderNodeSeparateXYZ',-905,-250)
plug(t,vec,'Generated',sep,0)
range0=node(t,'ShaderNodeMapRange',-709,-183)
range0.interpolation_type='SMOOTHSTEP';range0.inputs[1].default_value=.0;range0.inputs[2].default_value=.17
plug(t,sep,'Z',range0,0)
mixsky=node(t,'ShaderNodeMixRGB',-295,-117);mixsky.inputs[1].default_value=(3.31,3.45,3.52,1.)
plug(t,range0,0,mixsky,0);plug(t,sky,0,mixsky,2);plug(t,mixsky,0,bg,0)
c='01 · 日光与镜头 | Cameras'
light=bpy.data.lights.new('早春斜阳','SUN');light.color=(1.,.791,.545);light.energy=4.3;light.angle=.039
l=link('早春斜阳',light,c);l.location=(0,0,40);l.rotation_euler=Vector((-.58,.56,-.52)).to_track_quat('-Z','Y').to_euler()
def material(name):
    m=bpy.data.materials.new(name);m.use_nodes=True;t=m.node_tree
    b=t.nodes.get('Principled BSDF');b.location=(50,280)
    t.nodes.get('Material Output').location=(1000,220)
    a=node(t,'ShaderNodeAttribute',-1060,520);a.attribute_name='Pigment'
    uv=node(t,'ShaderNodeTexCoord',-1650,10)
    scale,rough,bump={
     'wood':(6.,.66,.011),'stone':(9.,.79,.023),'tile':(18.,.63,.008),'cloth':(46.,.82,.006),'plaster':(13.,.81,.025),'ground':(1.35,.88,.064),'soil':(2.5,.88,.067),'bark':(9.,.82,.027),'water':(1.45,.097,.024),'mud':(3.,.45,.032),'ceramic':(15.,.29,.006),'metal':(7.,.43,.004),'basket':(28.,.74,.007),'leaf':(12.,.73,.002),'straw':(19.,.85,.012)
    }.get(name,(8.,.69,.013))
    b.inputs['Roughness'].default_value=rough
    if name=='metal':b.inputs['Metallic'].default_value=.69
    if name=='cloth':b.inputs['Sheen Weight'].default_value=.32
    if name=='glow':plug(t,a,'Color',b,'Emission Color');b.inputs['Emission Strength'].default_value=3.
    noise=node(t,'ShaderNodeTexNoise',-940,15);noise.inputs['Scale'].default_value=scale
    noise.inputs['Detail'].default_value=4.6;noise.inputs['Roughness'].default_value=.59
    coord=node(t,'ShaderNodeVectorMath',-1200,50);coord.operation='MULTIPLY'
    coord.inputs[1].default_value={'wood':(1.4,1.22,5.8),'bark':(4.,4.,.84),'water':(.74,2.7,1.),'straw':(2.15,1.,1.)}.get(name,(1.,1.,1.))
    plug(t,uv,'Object',coord,0);plug(t,coord,0,noise,'Vector')
    if name=='wood':
        grain=node(t,'ShaderNodeAttribute',-1640,-260);grain.attribute_name='Axis'
        plug(t,grain,'Vector',coord,1)
    # Low-frequency deformation and wear remain in object space as boats move.
    wear=node(t,'ShaderNodeTexNoise',-974,-465);wear.inputs['Scale'].default_value=2.61;wear.inputs['Detail'].default_value=6.
    wear.inputs['Roughness'].default_value=.62;plug(t,uv,'Object',wear,'Vector')
    if name=='water':
        noise.noise_dimensions='4D';noise.inputs['W'].default_value=0.;noise.inputs['W'].keyframe_insert('default_value',frame=1);noise.inputs['W'].default_value=13.3;noise.inputs['W'].keyframe_insert('default_value',frame=1440)
        b.inputs['IOR'].default_value=1.333;b.inputs['Transmission Weight'].default_value=.12
        b.inputs['Base Color'].default_value=(.045,.085,.066,1)
    else:
        r=node(t,'ShaderNodeValToRGB',-650,190)
        r.color_ramp.elements[0].position=.235 if name=='ground' else .285;r.color_ramp.elements[0].color=(.34,.286,.248,1)
        r.color_ramp.elements[1].position=.80 if name=='ground' else .713;r.color_ramp.elements[1].color=(1.23,1.21,1.17,1)
        plug(t,noise,'Fac',r,0)
        mix=node(t,'ShaderNodeMixRGB',-290,420);mix.blend_type='MULTIPLY';mix.inputs[0].default_value=.91
        plug(t,a,'Color',mix,1);plug(t,r,'Color',mix,2)
        spot=node(t,'ShaderNodeMixRGB',-37,516);spot.blend_type='MULTIPLY';spot.inputs[0].default_value=.23
        plug(t,mix,0,spot,1);plug(t,wear,'Fac',spot,2)
        if name=='ground':
            def op(operation,x,y,source,num=None):
                q=node(t,'ShaderNodeMath',x,y);q.operation=operation;plug(t,source[0],source[1],q,0)
                if isinstance(num,tuple):plug(t,num[0],num[1],q,1)
                elif num is not None:q.inputs[1].default_value=num
                return (q,0)
            sep=node(t,'ShaderNodeSeparateXYZ',-1450,-910);plug(t,uv,'Object',sep,0)
            val=op('MULTIPLY',-1160,-910,(sep,'X'),.27);val=op('SINE',-930,-910,val)
            val=op('MULTIPLY',-718,-910,val,.175);val=op('SUBTRACT',-509,-910,(sep,'Y'),val)
            val=op('ABSOLUTE',-320,-910,val);val=op('SUBTRACT',-136,-910,val,.55);val=op('ABSOLUTE',47,-910,val)
            val=op('MULTIPLY',228,-910,val,7.08);delta=op('MULTIPLY',228,-1090,(wear,'Fac'),.54)
            val=op('ADD',419,-910,val,delta);val=op('SUBTRACT',613,-910,val,.97)
            val=op('MAXIMUM',830,-910,val,0);val=op('ADD',1050,-910,val,.57);val=op('MINIMUM',1265,-910,val,1.0)
            track=node(t,'ShaderNodeMixRGB',270,605);track.blend_type='MULTIPLY';track.inputs[0].default_value=.85
            plug(t,spot,0,track,1);plug(t,val[0],0,track,2);plug(t,track,0,b,'Base Color')
        elif name in {'plaster','stone'}:
            # Subsurface dark courses, wash erosion and local patch repairs.
            geom=node(t,'ShaderNodeNewGeometry',-1400,-1490)
            sep=node(t,'ShaderNodeSeparateXYZ',-1200,-1480);plug(t,geom,'Position',sep,0)
            rem=node(t,'ShaderNodeMapRange',-663,-1470);rem.interpolation_type='SMOOTHSTEP'
            rem.inputs[1].default_value=2.37 if name=='plaster' else .18;rem.inputs[2].default_value=3.1 if name=='plaster' else 1.36
            rem.inputs[3].default_value=.26;rem.inputs[4].default_value=1.;plug(t,sep,'Z',rem,0)
            strata=node(t,'ShaderNodeVectorMath',-1180,-1070);strata.operation='MULTIPLY'
            strata.inputs[1].default_value=(3.7,3.7,.84);plug(t,uv,'Object',strata,0)
            chip=node(t,'ShaderNodeTexNoise',-924,-1090);chip.inputs['Scale'].default_value=1.21;chip.inputs['Detail'].default_value=7.
            chip.inputs['Roughness'].default_value=.71;plug(t,strata,0,chip,'Vector')
            mottled=node(t,'ShaderNodeValToRGB',-630,-1010)
            mottled.color_ramp.elements[0].position=.31;mottled.color_ramp.elements[0].color=(.23,.163,.116,1.)
            mottled.color_ramp.elements[1].position=.625;mottled.color_ramp.elements[1].color=(.98,1.,1.,1.)
            sig=mottled.color_ramp.elements.new(.419);sig.color=(.80,.775,.696,1.)
            plug(t,chip,'Fac',mottled,0)
            wash=node(t,'ShaderNodeMixRGB',-96,-1012);wash.blend_type='MULTIPLY';wash.inputs[0].default_value=.79
            plug(t,spot,0,wash,1);plug(t,mottled,0,wash,2)
            stain=node(t,'ShaderNodeMixRGB',240,-1030);stain.blend_type='MULTIPLY';stain.inputs[0].default_value=.89
            plug(t,wash,0,stain,1);plug(t,rem,0,stain,2);plug(t,stain,0,b,'Base Color')
        else:plug(t,spot,0,b,'Base Color')
    n=node(t,'ShaderNodeBump',-310,0);n.inputs['Strength'].default_value=.68 if name=='water' else .34;n.inputs['Distance'].default_value=bump
    plug(t,noise,'Fac',n,'Height')
    if name in {'water','wood','stone','tile','ground','cloth','plaster','basket','bark'}:
        detail=node(t,'ShaderNodeTexNoise',-659,-742);detail.inputs['Scale'].default_value={'water':5.5,'ground':49.,'wood':22.,'stone':73.,'tile':97.}.get(name,83.)
        detail.inputs['Detail'].default_value=2.4;plug(t,coord,0,detail,'Vector')
        if name=='water':
            detail.noise_dimensions='4D'
            for fr,w in [(1,0.),(1440,-19.8)]:detail.inputs['W'].default_value=w;detail.inputs['W'].keyframe_insert('default_value',frame=fr)
        fine=node(t,'ShaderNodeBump',-201,-517);fine.inputs['Distance'].default_value=.0037 if name=='water' else .011
        fine.inputs['Strength'].default_value=.37 if name=='water' else .36
        plug(t,detail,'Fac',fine,'Height');plug(t,fine,'Normal',n,'Normal')
        if name!='water':
            range1=node(t,'ShaderNodeMapRange',-315,-259)
            range1.inputs[3].default_value=rough*.61;range1.inputs[4].default_value=min(1.,rough*1.19)
            plug(t,wear,'Fac',range1,0);plug(t,range1,0,b,'Roughness')
    plug(t,n,'Normal',b,'Normal')
    # Distance shading is per camera sample, before AA. No flat mist compositing halos.
    if name!='glow':
        lp=node(t,'ShaderNodeLightPath',80,-385);air=node(t,'ShaderNodeMapRange',300,-245)
        air.interpolation_type='SMOOTHSTEP';air.inputs[1].default_value=4.;air.inputs[2].default_value=393. if name!='water' else 344.
        air.inputs[3].default_value=0.;air.inputs[4].default_value=1.;plug(t,lp,'Ray Length',air,0)
        weight=node(t,'ShaderNodeMath',524,-223);weight.operation='MULTIPLY';plug(t,lp,'Is Camera Ray',weight,0);plug(t,air,0,weight,1)
        fog=node(t,'ShaderNodeEmission',524,50);fog.inputs[0].default_value=(.60,.623,.64,1.)
        out=node(t,'ShaderNodeMixShader',771,278);plug(t,weight,0,out,0);plug(t,b,0,out,1);plug(t,fog,0,out,2)
        plug(t,out,0,t.nodes.get('Material Output'),0)
        if hasattr(m.cycles,'emission_sampling'):m.cycles.emission_sampling='NONE'
    return m
mats=[material(n) for n in geo.mattypes]
def animation(o,m,p):
    if not m or m==5:return
    for frame in range(1,1449,12 if m!=2 else 8):
        sec=(frame-1)/24.;u=sec*1.42+p
        if m==1:
            o.location.z=basez+.034*sin(u)+.007*sin(u*2.13)
            o.rotation_euler[1]=.011*sin(u+.4);o.rotation_euler[0]=.003*sin(u*.74)
            o.keyframe_insert('location',index=2,frame=frame);o.keyframe_insert('rotation_euler',index=0,frame=frame);o.keyframe_insert('rotation_euler',index=1,frame=frame)
        elif m==2:
            o.rotation_euler[1]=.063*sin(2*u)+.029*cos(u*3.7);o.rotation_euler[2]=.047*sin(u*3.)
            o.keyframe_insert('rotation_euler',index=1,frame=frame);o.keyframe_insert('rotation_euler',index=2,frame=frame)
        elif m==3:
            o.rotation_euler[0]=.0086*sin(u*1.1);o.rotation_euler[1]=.0126*sin(u*.99+.8)
            o.keyframe_insert('rotation_euler',index=0,frame=frame);o.keyframe_insert('rotation_euler',index=1,frame=frame)
def typ(name,m,cur):
    if '汴河水面' in name:return '02 · 汴河与两岸 | River'
    if name in ('buildings','bridge','boats','terrain','extras'):return name
    if name.startswith('Bridge'):return '05 · 虹桥 | Woven bridge'
    if m==1:return '06 · 舟船 | Boats'
    if m==2:return '07 · 旗旌 | Cloth'
    if m==3 or name.startswith('柳树盘根'):return '03 · 树木 | Willows'
    return cur
with open(root/'river.q3d','rb') as f:
    count,=struct.unpack('<I',f.read(4));cur='02 · 陆地与郊野 | Landscape';total=0
    for i in range(count):
        nv,nt,nl,m,*p=struct.unpack('<4I4f',f.read(32))
        name=f.read(nl).decode();v=np.fromfile(f,'<f4',nv*3).reshape(-1,3);tri=np.fromfile(f,'<u4',nt*4).reshape(-1,4)
        if name.startswith('食肆') or name.startswith('河市') or name.startswith('街边货摊'):cur='08 · 生活痕迹 | Market'
        if '汴河水面' in name:cur='02 · 陆地与郊野 | Landscape'
        if any(j in name.lower() for j in ['shop','gate','城楼','商铺','城门','建筑','店','铺面','门楼','客栈','屋舍','铺舍','街巷','铺户']):cur='04 · 城门与沿街铺面 | Streets'
        if any(j in name.lower() for j in ['bridge','虹桥','编木','横梁','主肋']):cur='05 · 虹桥 | Woven bridge'
        if m==1:cur='06 · 舟船 | Boats'
        basez=p[2];v-=np.array(p[:3],dtype='f4')
        mesh=bpy.data.meshes.new(name)
        mesh.vertices.add(nv);mesh.vertices.foreach_set('co',v.ravel())
        mesh.loops.add(nt*3);mesh.loops.foreach_set('vertex_index',tri[:,:3].astype('i4').ravel())
        mesh.polygons.add(nt);mesh.polygons.foreach_set('loop_start',np.arange(nt,dtype='i4')*3)
        ids=(tri[:,3]>>24);indices,inverse=np.unique(ids,return_inverse=True)
        for idx in indices:mesh.materials.append(mats[idx])
        mesh.polygons.foreach_set('material_index',inverse.astype('i4'))
        rgba=np.ones((nt,4),'f4');rgb=((tri[:,3:4]>>np.array([16,8,0],'u4'))&255).astype('f4')/255
        rgba[:,:3]=np.where(rgb<=.04045,rgb/12.92,((rgb+.055)/1.055)**2.4)
        a=mesh.attributes.new('Pigment','FLOAT_COLOR','FACE');a.data.foreach_set('color',rgba.ravel())
        if (ids==1).any():
            x=v[tri[:,1]]-v[tri[:,0]];y=v[tri[:,2]]-v[tri[:,0]];z=y-x
            lot=np.where((np.sum(x*x,axis=1)>np.sum(y*y,axis=1))[:,None],x,y)
            lot=np.where((np.sum(z*z,axis=1)>np.sum(lot*lot,axis=1))[:,None],z,lot)
            axis=np.zeros((nt,3),'f4')+6.76
            axis[np.arange(nt),abs(lot).argmax(axis=1)]=.49
            a=mesh.attributes.new('Axis','FLOAT_VECTOR','FACE');a.data.foreach_set('vector',axis.ravel())
        mesh.update()
        if np.any(np.isin(ids,[11,13])):
            mesh.polygons.foreach_set('use_smooth',np.isin(ids,[11,13]))
            if hasattr(mesh,'set_sharp_from_angle'):mesh.set_sharp_from_angle(angle=math.radians(53.))
        total+=nt
        ob=link(name,mesh,typ(name,m,cur));ob.location=p[:3];ob['motion']=geo.motions[m];ob['phase']=p[3]
        animation(ob,m,p[3])
        if m==2:
            ob.shape_key_add(name='挂轴 · Rest')
            for phase in (0,1.57079633):
                k=ob.shape_key_add(name='风褶 %.2f'%phase);k.slider_min=-1.
                pts=v.copy();q=np.clip(-pts[:,2]/.65,0,1)
                pts[:,1]+=.072*q*np.sin(q*7+phase+pts[:,0]*1.9);pts[:,0]+=.061*q*np.sin(q*8+phase+pts[:,1]*1.6)
                pts[:,2]+=.035*q*np.sin(q*4+phase+.42)
                k.data.foreach_set('co',pts.ravel())
                for keyframe in range(1,1451,7):
                    k.value=.77*sin(keyframe*.132+phase+p[3])+.134*cos(keyframe*.211+phase)
                    k.keyframe_insert('value',frame=keyframe)
print(f'Built {count} mesh objects and {total} triangles',flush=True)
for shot in cameras.SHOTS:
    name,start,end,lens=shot[:4]
    cam=bpy.data.cameras.new(name);cam.lens=lens;cam.sensor_fit='HORIZONTAL';cam.sensor_width=36;cam.clip_start=.045;cam.clip_end=750
    ob=link(name,cam,c);ob.rotation_mode='QUATERNION'
    marker=sc.timeline_markers.new(name,frame=start);marker.camera=ob
    if start==1:sc.camera=ob
    for frame in [*range(start,end,3),end]:
        eye,target,_=cameras.camera(frame);ob.location=eye;ob.rotation_quaternion=(Vector(target)-Vector(eye)).to_track_quat('-Z','Y')
        ob.keyframe_insert('location',frame=frame);ob.keyframe_insert('rotation_quaternion',frame=frame)
for i,(x,y) in enumerate([(41.85,4.43),(34.73,-4.62),(65.9,4.7),(23.82,12.7),(-23.67,-16.54),(24.25,-31.18)]):
    lamp=bpy.data.lights.new('炉火 %02d'%i,'POINT');lamp.color=(1.,.191,.038);lamp.energy=12.;lamp.shadow_soft_size=.20
    fire=link('炭火 %02d'%i,lamp,'08 · 生活痕迹 | Market');fire.location=(x-.3,y,2.72)
    for frame in range(1,1445,6):
        lamp.energy=10.+1.33*cos(frame*.33+i)+1.27*sin(frame*.124+i);lamp.keyframe_insert('energy',frame=frame)
import steam
for idx,(x,y) in enumerate([(41.85,4.43),(65.9,4.7)]):steam.add_plume(link,node,plug,x,y,idx)
sc.frame_set(1)
sc.use_nodes=False
# Slight off-axis directionality from the physical sky. No photographic backgrounds.
txt=bpy.data.texts.new('读我 | READ ME')
txt.write('汴水春晓｜北宋东京，汴河虹桥一带的空间推演。\n单帧单位：米。六台活动摄影机，1–1440帧，24fps，原生 UHD 3840×2160。\n使用时间轴标记切换镜头；数字键盘0进入摄影机视图。物体按主题分组；Pigment 属性给出每面颜色，材质的细部由节点生成。\n依据故宫博物院藏《清明上河图》卷及相关文献。散点透视不等于测绘数据，河宽、道路、背街与隐蔽结构均为有依据的复原设想。无人物，无单视角背景拼贴。\n')
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            a=area.spaces.active;a.region_3d.view_perspective='CAMERA';a.clip_end=1000;a.shading.color_type='MATERIAL';a.overlay.show_overlays=False
bpy.context.preferences.filepaths.save_version=0
target=root/os.environ.get('SCENE','BianHe.blend')
bpy.ops.wm.save_as_mainfile(filepath=str(target),compress=True)
print('SAVED',target,flush=True)
