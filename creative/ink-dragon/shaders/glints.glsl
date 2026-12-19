#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uPos1;
uniform vec2 uPos2;
uniform float uSize1;
uniform float uSize2;
uniform float uAmt;
uniform vec3 uColor;

void main(){
    vec2 p = (v_uv - 0.5) * vec2(ASPECT, 1.0);
    vec2 d1 = (p - uPos1) / uSize1;
    vec2 d2 = (p - uPos2) / uSize2;
    float r1 = dot(d1, d1), r2 = dot(d2, d2);
    float glow1 = exp(-r1 * 0.75) * 0.42 + exp(-r1 * 9.0) * 1.15 + exp(-r1 * 38.0) * 2.2;
    float glow2 = exp(-r2 * 0.75) * 0.42 + exp(-r2 * 9.0) * 1.15 + exp(-r2 * 38.0) * 2.2;
    float fl = 0.86 + 0.14 * sin(uTime * 11.0 + 0.7) * (0.6 + 0.4 * sin(uTime * 5.3));
    // a faint horizontal flare from each eye, like light catching wet ink
    float flare1 = exp(-pow(d1.y / 0.22, 2.0)) * exp(-abs(d1.x) * 0.55) * 0.45;
    float flare2 = exp(-pow(d2.y / 0.22, 2.0)) * exp(-abs(d2.x) * 0.55) * 0.45;
    vec3 c = uColor * (glow1 + glow2 + flare1 + flare2) * uAmt * fl;
    fragColor = vec4(c, 0.0);
}
