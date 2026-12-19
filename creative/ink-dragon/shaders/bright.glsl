#version 330 core
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform float uThreshold;
uniform float uKnee;
uniform float uGain;
void main(){
    vec3 c = texture(uScene, v_uv).rgb;
    float l = max(max(c.r, c.g), c.b);
    float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 1e-4);
    float contrib = max(soft, l - uThreshold) / max(l, 1e-4);
    fragColor = vec4(c * contrib * uGain, 1.0);
}
