shader_type spatial;
varying vec3 p;
float h(vec3 v){return fract(sin(dot(v,vec3(12.9898,78.233,35.172)))*43758.5453);}
float n(vec3 v){vec3 i=floor(v);vec3 f=fract(v);f=f*f*(3.0-2.0*f);return mix(mix(mix(h(i),h(i+vec3(1,0,0)),f.x),mix(h(i+vec3(0,1,0)),h(i+vec3(1,1,0)),f.x),f.y),mix(mix(h(i+vec3(0,0,1)),h(i+vec3(1,0,1)),f.x),mix(h(i+vec3(0,1,1)),h(i+vec3(1,1,1)),f.x),f.y),f.z);}
void vertex(){p=(MODEL_MATRIX*vec4(VERTEX,1.0)).xyz;}
void fragment(){float grain=n(p*4.0)*0.65+n(p*15.0)*0.35;ALBEDO=vec3(0.72,0.83,0.90)*(0.88+grain*0.13);ROUGHNESS=0.98;SPECULAR=0.12;}
