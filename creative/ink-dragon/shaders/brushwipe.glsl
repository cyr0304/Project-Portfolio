#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uWipeFront;   // diagonal coordinate of the leading edge
uniform float uWipeWidth;   // width of the black ink band
uniform float uWipeAngle;
uniform float uWipeAmt;

void main(){
    if(uWipeAmt <= 0.0001){
        fragColor = vec4(0.0);
        return;
    }
    vec2 p = (v_uv - 0.5) * vec2(ASPECT, 1.0);
    vec2 dir = vec2(cos(uWipeAngle), sin(uWipeAngle));
    vec2 perp = vec2(-dir.y, dir.x);
    float u = dot(p, dir);
    float v = dot(p, perp);

    float n1 = fbm(vec2(v * 5.0 + 2.0, u * 2.6 + 1.0)) - 0.5;
    float n2 = fbm(vec2(v * 13.0 + 7.0, u * 5.0 + 3.0)) - 0.5;
    float n3 = fbm(vec2(v * 31.0 + 1.0, u * 11.0 + 9.0)) - 0.5;

    float lead = uWipeFront + n1 * 0.16 + n2 * 0.05;
    float trail = uWipeFront - uWipeWidth + n1 * 0.20 + n2 * 0.08;

    float mLead = 1.0 - smoothstep(lead - 0.045, lead + 0.035, u);
    float mTrail = smoothstep(trail - 0.05, trail + 0.05, u);
    float band = mLead * mTrail;
    // brush ridges and flying-white streaks running with the stroke
    float ridge = fbm(vec2(v * 42.0 + 3.0, u * 1.8 + 2.0));
    float streak = fbm(vec2(v * 95.0 + 5.0, u * 6.0 + 8.0));
    // the trailing edge of the band is drier (brush lifting off)
    float tailDist = u - (uWipeFront - uWipeWidth);
    float dryZone = 1.0 - smoothstep(0.0, 0.55, tailDist);
    float dry = smoothstep(0.58, 0.84, ridge + 0.18 * dryZone + 0.10 * n2) * dryZone;
    float a = band * (0.90 + 0.10 * ridge);
    a *= 1.0 - 0.62 * dry;
    a *= 1.0 - 0.28 * smoothstep(0.64, 0.90, streak + 0.1 * n3);
    // thin ragged leading spur
    float spur = smoothstep(0.90, 1.0, ridge + 0.25 * n3) * (1.0 - smoothstep(lead, lead + 0.09, u)) * smoothstep(lead - 0.02, lead + 0.01, u);
    a = clamp(a + spur * 0.25, 0.0, 1.0) * uWipeAmt;
    vec3 col = vec3(0.008, 0.0075, 0.007) * (0.8 + 0.5 * ridge);
    fragColor = vec4(col, a);
}
