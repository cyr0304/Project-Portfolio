shader_type spatial;
render_mode unshaded, cull_front;
void vertex() {
 VERTEX += NORMAL * 0.065;
}
void fragment() {
 ALBEDO = vec3(1.0, 0.49, 0.10);
}
