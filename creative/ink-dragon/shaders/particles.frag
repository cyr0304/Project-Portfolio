#version 330 core
in float vAlpha;
in float vSeed;
out vec4 fragColor;

uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uOpacity;
uniform float uAdditive;

void main(){
    vec2 d = gl_PointCoord - 0.5;
    float r = length(d) * 2.0;
    if(r > 1.0) discard;
    float a = pow(max(1.0 - r, 0.0), 2.2) * vAlpha * uOpacity;
    vec3 col = mix(uColorA, uColorB, vSeed);
    // tiny bright core for sparks
    col += mix(uColorA, uColorB, 0.5) * smoothstep(0.35, 0.0, r) * 0.5 * step(0.5, uAdditive);
    if(uAdditive > 0.5){
        fragColor = vec4(col * a, a);
    } else {
        fragColor = vec4(col, a);
    }
}
