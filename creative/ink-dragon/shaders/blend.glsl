#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D uA;
uniform sampler2D uB;
uniform float uMix;
uniform vec2 uCenter;
uniform float uFeather;
uniform float uNoise;
uniform float uTime;
uniform vec2 uRes;

void main(){
    vec3 a = texture(uA, v_uv).rgb;
    vec3 b = texture(uB, v_uv).rgb;
    vec2 q = (v_uv - 0.5) * vec2(ASPECT, 1.0);
    vec2 d = q - uCenter;
    float r = length(d);
    if(uMix <= 0.0001){
        fragColor = vec4(a, 1.0);
        return;
    }
    if(uMix >= 0.9999){
        fragColor = vec4(b, 1.0);
        return;
    }
    float R = mix(-0.12, 1.35, uMix);
    vec2 wq = d * vec2(3.2, 3.2);
    vec2 warp = vec2(fbm(wq + vec2(3.0, 1.0) + uTime * 0.12), fbm(wq + vec2(8.0, 5.0) - uTime * 0.10)) - 0.5;
    float n = fbm(wq * 2.0 + warp * 1.8 + 4.0) - 0.5;
    float rr = r + warp.x * 0.45 + n * uNoise;
    float m = 1.0 - smoothstep(R - uFeather, R + uFeather * 0.35, rr);
    // wet darker edge where the landscape bleeds through
    float edge = exp(-pow((rr - R) / max(uFeather * 0.8, 0.001), 2.0)) * (1.0 - abs(uMix * 2.0 - 1.0) * 0.0);
    vec3 col = mix(a, b, m);
    col = mix(col, col * vec3(0.72, 0.72, 0.74), edge * 0.20 * (1.0 - m * 0.5));
    fragColor = vec4(col, 1.0);
}
