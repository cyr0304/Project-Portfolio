#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uDensity;     // overall opacity
uniform float uCoverage;   // lower = more solid cloud (threshold)
uniform float uSoft;       // softness of threshold
uniform float uScale;
uniform float uSpeed;
uniform vec2 uDir;
uniform float uSeed;
uniform vec2 uEnv;         // y centre, height (height<=0: no vertical envelope)
uniform float uWarm;
uniform float uContrast;
uniform vec3 uShadow;
uniform vec3 uLight;
uniform float uBurst;      // 0..1 radial burst opening around uBurstCenter
uniform vec2 uBurstCenter;
uniform float uBurstRadius;
uniform float uStreak;     // horizontal wind streaks

float cloudField(vec2 q, float t){
    // slow billowing domain warp
    vec2 w1 = vec2(fbm(q * 0.62 + vec2(3.1, 1.7)), fbm(q * 0.62 + vec2(8.3, 5.2))) - 0.5;
    vec2 w2 = vec2(fbm(q * 1.35 + w1 * 1.2 + vec2(1.3, 9.1)), fbm(q * 1.35 - w1 * 1.0 + vec2(6.6, 2.7))) - 0.5;
    vec2 qq = q + w1 * 1.35 + w2 * 0.45;
    float n = 0.68 * fbm(qq) + 0.32 * fbm(qq * 2.15 + vec2(4.2, 1.1));
    return n;
}

void main(){
    vec2 uv = v_uv;
    vec2 p = (uv - 0.5) * vec2(ASPECT, 1.0);
    float t = uTime;
    vec2 flow = vec2(uTime * uSpeed * uDir.x, uTime * uSpeed * uDir.y) + vec2(uSeed * 7.3, uSeed * 3.9);
    vec2 q = p * uScale + flow;

    float n = cloudField(q, t);
    // high-frequency puffs give the cloud its texture
    float puff = fbm(q * 3.4 - flow * 0.4 + vec2(2.0, 7.0));
    float val = n * 0.82 + puff * 0.18;
    // slow evolution in time
    val += 0.045 * sin(uTime * 0.7 + q.x * 1.7 + q.y * 1.1);

    float a = smoothstep(uCoverage, uCoverage + uSoft, val);
    // wispy fringes
    float fr = smoothstep(uCoverage - uSoft * 0.7, uCoverage + uSoft * 0.15, val) * 0.26;
    a = clamp(a + fr * (0.5 + 0.5 * puff), 0.0, 1.0);

    // wind streaks (long thin horizontal wisps)
    if(uStreak > 0.001){
        float st = fbm(vec2(q.x * 0.55 + 10.0, q.y * 7.0 + 2.0));
        a *= mix(1.0, smoothstep(0.25, 0.75, st) * 0.7 + 0.3, uStreak);
    }

    // vertical envelope for low mist / valley cloud banks
    if(uEnv.y > 0.001){
        float e = exp(-pow((p.y - uEnv.x) / uEnv.y, 2.0));
        a *= e;
    }

    // radial burst opening: remove cloud in a growing ring around a point (roar shockwave)
    if(uBurst > 0.001){
        float r = length((p - uBurstCenter) * vec2(1.0, 1.25));
        float ring = exp(-pow((r - uBurstRadius) / 0.085, 2.0));
        float hole = 1.0 - smoothstep(0.0, uBurstRadius * 0.75 + 0.02, r);
        a *= 1.0 - uBurst * clamp(ring * 0.95 + hole * 0.75, 0.0, 0.95);
    }

    // lighting / shading
    float shade = smoothstep(uCoverage - 0.08, uCoverage + uSoft * 1.6, val);
    shade = clamp(shade * (0.55 + 0.55 * puff), 0.0, 1.0);
    shade = mix(shade, smoothstep(0.25, 0.8, shade), uContrast);
    vec3 col = mix(uShadow, uLight, shade);
    // warm rim on upper-left lit puffs
    float rim = smoothstep(0.55, 0.95, n) * smoothstep(0.25, 0.9, puff);
    col += vec3(0.10, 0.075, 0.035) * rim * uWarm;

    a *= uDensity;
    fragColor = vec4(col, clamp(a, 0.0, 1.0));
}
