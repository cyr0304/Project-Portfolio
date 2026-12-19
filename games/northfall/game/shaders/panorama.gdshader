shader_type spatial;
render_mode unshaded, fog_disabled, cull_disabled, depth_draw_never;
uniform sampler2D panorama : source_color, filter_linear_mipmap;
uniform float night = 0.0;
uniform float shift = 0.0;
void fragment(){
 vec2 uv=UV;
 uv.x=clamp(uv.x+shift,0.002,0.998);
 vec3 day=texture(panorama,uv).rgb;
 float lum=dot(day,vec3(0.299,0.587,0.114));
 vec3 dark=mix(day*vec3(0.12,0.2,0.36),vec3(0.045,0.082,0.15)+lum*vec3(0.11,0.14,0.20),0.35);
 ALBEDO=mix(day,dark,night);
}
