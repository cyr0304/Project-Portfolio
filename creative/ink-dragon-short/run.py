exec(open('film.py',encoding='utf-8-sig').read())
exec(open('body.py',encoding='utf-8-sig').read())
ctx=gl.create_standalone_context()
print(ctx.info['GL_RENDERER'],flush=True)
preview=len(sys.argv)>1
W=1440 if preview else 3840;H=W*9//16
vs="""#version 430
out vec2 uv;void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.-1.,0,1);}"""
def shader(src):
 pr=ctx.program(vertex_shader=vs,fragment_shader=src)
 return pr,ctx.vertex_array(pr,[])
pr,quad=shader(open('ink.frag',encoding='utf-8-sig').read())
A=ctx.texture((W,H),4);N=ctx.texture((1024,1024),1,np.random.default_rng(104).integers(0,256,(1024,1024),dtype='u1').tobytes())
pr['art']=0;pr['noiseTex']=1;pr['fluid']=2;N.use(1)
fb=ctx.simple_framebuffer((W,H))
dims=(960,540)
F=[ctx.texture(dims,4,dtype='f4') for _ in range(2)]
for f in F:f.repeat_x=f.repeat_y=False
buf=[ctx.framebuffer([f]) for f in F]
for g in buf:g.clear()
flow,fq=shader("""#version 430
uniform sampler2D prev;uniform sampler2D noiseTex;uniform float T;uniform int stepNo;
in vec2 uv;out vec4 o;
vec4 R(vec2 d){return texture(prev,uv+d/vec2(960,540));}
void main(){
vec2 p=(uv-.5)*vec2(960,540);
vec4 l=R(vec2(-1,0)),r=R(vec2(1,0)),b=R(vec2(0,-1)),a=R(vec2(0,1)),u=R(vec2(0));
float div=(r.y-l.y+a.z-b.z)*.5;
if(stepNo==0){
 vec2 vel=u.yz-.5*vec2(r.w-l.w,a.w-b.w);
 vec4 q=R(-vel);
 vec2 n=texture(noiseTex,uv*vec2(.033,.021)+T*.003).rg;
 vec2 force=vec2(n.x,texture(noiseTex,uv*.04+vec2(.23,.37)).r)-.5;
 float source=smoothstep(77.,12.,length(p*vec2(.56,2.))+force.x*45.)*smoothstep(.65,.23,T);
 vec2 jet=normalize(p+vec2(0,-1))*vec2(7.,4.)+vec2(0,-1.8);
 o=vec4(max(q.x*.996,source),mix(q.yz*.998+force*.72,jet+force*3.,source),0);
}else o=vec4(u.xyz,(l.w+r.w+a.w+b.w-div)*.25);
}""")
flow['prev']=3;flow['noiseTex']=1
ix=0;cur=45
def advance(last):
 global cur,ix
 while cur<min(last,196):
  cur+=1;flow['T']=(cur-45)/60
  for k in range(10):
   flow['stepNo']=k;F[ix].use(3);ix=1-ix;buf[ix].use();fq.render(vertices=3)
dust=ctx.program(vertex_shader="""#version 430
uniform float t,scale;out vec4 color;
float rnd(uint i){i^=i>>16;i*=0x7feb352du;i^=i>>15;i*=0x846ca68bu;i^=i>>16;return float(i)/4294967296.;}
#define S(a,b,x) smoothstep(float(a),float(b),x)
void main(){
 uint id=uint(gl_VertexID)*5u;
 float a=rnd(id)*6.283185,b=rnd(id+1u),c=rnd(id+2u),d=rnd(id+3u);
 vec2 p;float op;float g=0.;
 if(t<4.){
 float u=S(.87,3.58,t);float r=(.18+b)*u;
 p=vec2(0,160)+vec2(1170,630)*r*vec2(cos(a+.4*sin(6.*u+b*12.)),sin(a+.4*sin(6.*u+b*12.)));
 p.y=mix(p.y,247.+143.*sin(p.x*.006)+75.*cos(p.x*.019)+155.*d,S(1.8,3.55,t));
 op=.22*S(.94,1.62,t)*S(3.56,2.18,t);
 }else if(t<8.4){
 float u=fract(b+t*.48);
 p=vec2(385.+1290.*S(4.78,7.98,t)-1150.*u+cos(a)*d*230.,630.-1050.*u+sin(a)*d*209.+120.*sin(u*7.+t));
 op=S(4.75,5.55,t)*S(8.19,7.41,t)*sin(u*3.14)*.64;g=step(.91,c);
 }else if(t<13.82){
 float r=fract(b+t*.29+1.23*S(10.5,12.2,t));p=vec2(cos(a),sin(a))*r*1300.;g=step(.79,c);op=.65*r*S(8.73,10.,t)*S(13.77,13.37,t);
 }else{
 float u=S(13.84,16.52,t);float j=2.62+6.23*b;
 p=vec2(cos(j),sin(j))*(390.+(d-.5)*(132.+(t-14.)*c*c*105.))+vec2(sin(t+a),cos(a+t))*16.;
 op=.79*S(b,b+.04,u)*mix(1.,.19,S(16.,18.5,t));g=step(.92,c)*S(16.8,15.6,t);
 }
 gl_Position=vec4(p/vec2(960,540),0,1);gl_PointSize=scale*(.61+pow(c,19.)*5.);
 color=vec4(mix(vec3(.045),vec3(1.,.72,.29),g),op);
}""",fragment_shader="""#version 430
in vec4 color;out vec4 o;void main(){o=color;o.a*=smoothstep(.5,.27,length(gl_PointCoord-.5));}""")
dq=ctx.vertex_array(dust,[]);dust['scale']=W/1920
surface=sk.Surface(W,H);v=surface.getCanvas();v.scale(W/1920,W/1920)
def render(i):
 global t
 t=i/60;advance(i);v.clear(0);paint()
 A.write(np.asarray(surface.makeImageSnapshot()).tobytes());A.use(0);F[ix].use(2)
 fb.use();pr['t']=t;quad.render(vertices=3)
 ctx.enable(gl.BLEND|gl.PROGRAM_POINT_SIZE);dust['t']=t;dq.render(gl.POINTS,vertices=220000 if t<4 else 4900);ctx.disable(gl.BLEND)
 return fb.read(components=4)
if preview:
 for arg in sys.argv[1:]:
  im=Image.frombytes('RGBA',(W,H),render(round(float(arg)*60)));im.convert('RGB').save(arg+'.jpg',quality=94)
else:
 proc=subprocess.Popen([ff.get_ffmpeg_exe(),'-y','-loglevel','error','-f','rawvideo','-pix_fmt','rgba','-s','3840x2160','-r','60','-i','-','-vf','scale=out_color_matrix=bt709,format=yuv420p','-c:v','h264_nvenc','-preset','p5','-rc','vbr','-cq','16','-b:v','52M','-maxrate','100M','-bufsize','120M','-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','silent.mp4'],stdin=subprocess.PIPE)
 start=time.time()
 for i in range(1200):
  if i<=1110:frame=render(i)
  proc.stdin.write(frame)
  if i%60==0:print(i,time.time()-start,flush=True)
 proc.stdin.close();sys.exit(proc.wait())
