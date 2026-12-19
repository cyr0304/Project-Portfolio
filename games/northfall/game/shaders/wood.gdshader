shader_type spatial;
varying vec3 local_pos;
uniform vec4 wood_color : source_color = vec4(0.27,0.14,0.07,1.0);
void vertex(){ local_pos=VERTEX; }
void fragment(){
 float grain=sin(local_pos.y*100.0+sin(local_pos.x*8.0+local_pos.z*5.0)*3.0)*0.03;
 float knots=sin(local_pos.y*21.0+sin(local_pos.z*9.0)*2.0)*0.06;
 ALBEDO=wood_color.rgb*(0.91+grain+knots);
 ROUGHNESS=0.86;
}
