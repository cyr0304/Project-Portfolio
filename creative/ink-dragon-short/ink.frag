#version 430
uniform sampler2D art,noiseTex,fluid;
uniform float t;
in vec2 uv;
out vec4 frag;
#define S(a,b,x) smoothstep(float(a),float(b),x)
float n(vec2 p){return textureLod(noiseTex,(p+.5)/1024.,0.).r;}
float fb(vec2 p){return .48*n(p)+.25*n(p*2.07)+.15*n(p*4.12)+.08*n(p*8.3)+.04*n(p*17.5);}
float rid(vec2 p){return abs(fb(p)-.5);}
void main(){
vec2 p=(uv-.5)*vec2(1920,1080);
float grain=n(p*2.)-.5, fiber=n(p*vec2(.26,1.6))-.5;
float a=fb(p*.024),b=fb(p*.15);
vec2 q=p+vec2(a-.5,b-.5)*5.+grain*.88;
vec3 pap=vec3(.953,.923,.851)+.052*(a-.5)+.06*(fb(p*.005)-.5);
vec3 black=vec3(.059,.058,.055),c=pap;
float end=S(16.36,17.69,t),dist=length(q),theta=atan(q.y,q.x);
float zoom=1.+.19*S(2.9,7.4,t)+.43*S(12.2,13.85,t)-.61*S(13.8,15.4,t);
vec2 cam=q/zoom;
float day=S(3.,4.28,t)*(1.-end);
float sun=length(cam-vec2(505.-88.*S(5.,8.,t)-655.*S(12.2,13.85,t)+625.*S(13.86,14.8,t),-271.));
c=mix(c,vec3(.78,.175,.083)+.13*(a-.5)+.06*grain,day*S(119,113,sun+5.*(b-.5)));
float fog=fb(cam*vec2(.0026,.007)+vec2(t*.41,-t*.13)+2.*fb(cam*.004-t*.1));
if(t>1.04){
vec3 land=c;
for(int i=0;i<6;i++){
 float j=float(i);
 vec2 m=cam+vec2(1101.*j+17.*t*j+480.*j*(S(12.2,13.8,t)-S(13.81,14.9,t)),0);
 float X=m.x*.0036;
 float tier=fb(vec2(X,16.53*j));
 float rock=fb(vec2(X*7.+m.y*.003,m.y*.006)+3.*tier+2.*a);
 float base=-190.+j*146.-abs(cam.x)*(.15+j*.034)+225.*exp(-pow(abs(cam.x*.002),2.));
 float y=base+(tier-.5)*780.+(rock-.5)*121.+(b-.5)*27.;
 float h=m.y-y;
 float cliffs=fb(vec2(m.x*.068+m.y*.011,m.y*.006)+rock*3.);
 float density=S(-4,6,h)*(.92-.88*S(29,391,h+190.*(fog-.47)));
 float wash=clamp(1.13-.68*cliffs+.4*(rock-.5)+.6*(tier-.5)+.34*(b-.5),.11,1.);
 wash+=.24*S(.51,.59,cliffs)+.21*S(.53,.66,b);
 vec3 mt=mix(pap,black,clamp(wash*(.14+.17*j),.0,1.));
 land=mix(land,mt,density);
}
float reveal=S(1.25,3.13,t);
c=mix(c,land,(1.-.91*end)*S(.06,.39,reveal*1.8-length((q-vec2(0,160))*vec2(.00077,.001))+.76*(a-.5)));
}
if(t>.75 && t<3.25){
 vec2 st=(p-vec2(0,160))/vec2(1920,1080)+.5;
 float ink=texture(fluid,st+vec2(a-.5,b-.5)*.058).r*S(1.,.90,st.y);
 c=mix(c,black,clamp(ink*1.12,0.,1.)*S(3.1,1.36,t));
}
if(t>13.78){
 float u=mod(theta-2.62+6.283185,6.283185);
 float br=fb(vec2(dist*.44,theta*3.));
 float x=dist-390.+13.*sin(theta*3.)+12.*(a-.5);
 float w=29.+17.*cos(theta-3.6)+11.*sin(theta*2.)+25.*br+16.*(b-.5);
 float dry=S(w-25.,w+3.,abs(x)+8.*grain);
 float mark=S(w+4.,w-5.,abs(x))*(1.-dry*S(.26,.61,br));
 mark=max(mark,.64*S(.72,.83,br)*S(w+33.,w,abs(x)));
 c=mix(c,black+.12*(br-.48),mark*S(u-.08,u+.06,6.49*S(13.84,16.52,t)-.13));
}
vec2 offset=vec2(b-.5,n(q*.19)-.5)*1.5+grain*.65;
if(t>16.87)offset*=3.;
vec2 pos=uv+offset/vec2(1920,1080);
vec4 artc=texture(art,pos).bgra;
float blur=S(12.,12.54,t)*S(13.86,13.32,t);
if(blur>0.){
 for(int i=1;i<8;i++)artc+=texture(art,pos+vec2(float(i)*.00095*blur,0)).bgra;
 artc*=.125;
}
float fade=1.;
if(t>4.79&&t<8.4)fade=S(4.8,5.46,t)*S(565.,350.,p.y+220.*(fog-.5));
if(t>13.81&&t<16.87)fade=S(16.71,16.07,t);
if(t>1.2&&t<2.)fade=S(1.59,1.2,t);
if(t>16.87)fade=1.-S(.72,.89,b+.13*grain)*.83;
c=c*(1.-artc.a*fade)+fade*(artc.rgb+artc.a*(.11*(a-.5)+.09*(b-.5)));
float cloud=S(7.57,8.31,t)*S(9.94,8.55,t);
float fly=S(12.27,12.45,t)*S(12.75,12.49,t)+S(13.2,13.78,t)*S(14.22,13.82,t);
float cloudmask=S(.19,.95,cloud*1.38+(fog-.5)*1.4);
c=mix(c,pap+.25*(fog-.5),max(cloudmask*cloud,.42*S(.53,.79,fog)*S(2.2,4.,t)*(1.-end)));
if(t>8.52&&t<12.4){
 float sc=.27+.69*S(8.5,10.69,t)+1.16*S(10.13,11.83,t)+3.9*S(11.65,12.52,t);
 vec2 e=(p-vec2(-1280.*S(12.04,12.49,t),-35.+sc*17.+22.*sin(t*4.)))/sc;
 float ang=.069813*sin(t*2.);
 e=mat2(cos(ang),-sin(ang),sin(ang),cos(ang))*e;
 float d=length(vec2(abs(e.x)-66.,e.y+21.));
 c+=vec3(1.,.53,.085)*(.74*exp(-d*.097)+.29*exp(-d*.028))*S(8.52,9.07,t);
}
if(fly>0.)c=mix(c,black,S(.2,.81,fly+.65*(a-.5)+.12*p.y/540.));
frag=vec4(c+.072*grain+.029*fiber-.041*dot(uv-.5,uv-.5),1);
}
