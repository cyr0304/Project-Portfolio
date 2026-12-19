shader_type spatial;
render_mode cull_disabled;
varying vec3 world_pos;
varying vec3 world_normal;
uniform vec4 snow_color : source_color = vec4(0.72,0.82,0.88,1.0);
uniform float rock_mix = 0.0;
uniform float route_rock = 0.0;
uniform float scenery_rock = 0.0;
uniform sampler2D rock_albedo : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rock_normal_tex : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
float hash(vec3 p) { p = fract(p * 0.3183099 + vec3(0.17,0.23,0.41)); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float noise(vec3 p) { vec3 i=floor(p); vec3 f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
void vertex(){ world_pos=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz; world_normal=normalize(MODEL_NORMAL_MATRIX*NORMAL); }
void fragment(){
 float n=noise(world_pos*0.6)*0.5+noise(world_pos*2.8)*0.3+noise(world_pos*12.0)*0.2;
 float grain=noise(world_pos*80.0);
 vec3 snow=snow_color.rgb*(0.88+n*0.19);
 vec3 w=pow(abs(world_normal),vec3(4.0)); w/=max(w.x+w.y+w.z,0.001);
 vec3 coords=world_pos*0.32;
 vec3 rock=texture(rock_albedo,coords.yz).rgb*w.x+texture(rock_albedo,coords.xz).rgb*w.y+texture(rock_albedo,coords.xy).rgb*w.z;
 rock*=mix(vec3(0.66,0.73,0.79),vec3(0.32,0.34,0.38),route_rock)*(0.90+n*0.12);
 vec3 nx=texture(rock_normal_tex,coords.yz).rgb*2.0-1.0;
 vec3 ny=texture(rock_normal_tex,coords.xz).rgb*2.0-1.0;
 vec3 nz=texture(rock_normal_tex,coords.xy).rgb*2.0-1.0;
 vec3 mapped=normalize(vec3(nx.z*sign(world_normal.x),nx.y,nx.x)*w.x+vec3(ny.x,ny.z*sign(world_normal.y),ny.y)*w.y+vec3(nz.x,nz.y,nz.z*sign(world_normal.z))*w.z);
 float cover=smoothstep(0.32+rock_mix*0.2,0.66+rock_mix*0.15,world_normal.y+(n-0.5)*0.34);
 cover*=1.0-route_rock*0.58;
 ALBEDO=mix(rock,snow,cover);
 ALBEDO=mix(ALBEDO,vec3(0.43,0.56,0.65)*(0.85+n*0.2),scenery_rock*0.53);
 // A restrained warm mineral rim preserves the rock texture and its silhouette at night.
 float rim=pow(1.0-max(dot(normalize(NORMAL),normalize(VIEW)),0.0),3.0);
 EMISSION=route_rock*(vec3(0.018,0.022,0.030)+rim*vec3(0.055,0.036,0.015));
 ROUGHNESS=mix(0.92,0.7+grain*0.15,cover);
 SPECULAR=0.32;
 NORMAL=normalize(mix(NORMAL,(VIEW_MATRIX*vec4(mapped,0.0)).xyz,(1.0-cover)*0.5)+vec3((grain-0.5)*0.035,0.0,(n-0.5)*0.025));
}
