#ifndef INK_COMMON
#define INK_COMMON
const float PI = 3.14159265359;
const float ASPECT = 16.0 / 9.0;

// Linear-light palette (render in linear, convert to sRGB in post)
const vec3 PAPER      = vec3(0.878, 0.800, 0.655);
const vec3 PAPER_HI   = vec3(0.975, 0.915, 0.790);
const vec3 PAPER_LO   = vec3(0.700, 0.610, 0.455);
const vec3 INK        = vec3(0.0055, 0.0052, 0.0050);
const vec3 INK_SOFT   = vec3(0.060, 0.058, 0.056);
const vec3 CINNABAR   = vec3(0.520, 0.030, 0.013);
const vec3 CINNABAR_D = vec3(0.270, 0.014, 0.008);
const vec3 GOLD       = vec3(0.620, 0.300, 0.048);
const vec3 GOLD_HI    = vec3(0.980, 0.680, 0.235);
const vec3 GOLD_DEEP  = vec3(0.215, 0.090, 0.016);
const vec3 MIST       = vec3(0.910, 0.865, 0.765);

// ---------------- hashes and noise ----------------
float hash11(float p){
    p = fract(p * 0.1031);
    p *= p + 33.33;
    p *= p + p;
    return fract(p);
}
float hash21(vec2 p){
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
vec2 hash22(vec2 p){
    vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.xx + p3.yz) * p3.zy);
}
float hash31(vec3 p){
    p = fract(p * 0.1031);
    p += dot(p, p.zyx + 31.32);
    return fract((p.x + p.y) * p.z);
}

float noise1(float x){
    float i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(hash11(i), hash11(i + 1.0), f);
}
float vnoise(vec2 p){
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
float vnoise3(vec3 p){
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float n000 = hash31(i);
    float n100 = hash31(i + vec3(1,0,0));
    float n010 = hash31(i + vec3(0,1,0));
    float n110 = hash31(i + vec3(1,1,0));
    float n001 = hash31(i + vec3(0,0,1));
    float n101 = hash31(i + vec3(1,0,1));
    float n011 = hash31(i + vec3(0,1,1));
    float n111 = hash31(i + vec3(1,1,1));
    return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
               mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
float fbm(vec2 p){
    float s = 0.0, a = 0.5;
    mat2 m = mat2(1.62, 1.18, -1.18, 1.62);
    for(int i = 0; i < 5; i++){
        s += a * vnoise(p);
        p = m * p + vec2(17.3, 9.1);
        a *= 0.5;
    }
    return s;
}
float fbm3(vec2 p){
    float s = 0.0, a = 0.5;
    for(int i = 0; i < 3; i++){ s += a * vnoise(p); p = p * 2.03 + vec2(7.1, 3.3); a *= 0.5; }
    return s;
}
float fbm6(vec2 p){
    float s = 0.0, a = 0.5;
    mat2 m = mat2(1.62, 1.18, -1.18, 1.62);
    for(int i = 0; i < 6; i++){
        s += a * vnoise(p);
        p = m * p + vec2(11.3, 5.7);
        a *= 0.5;
    }
    return s;
}
float wetNoise(vec2 p){
    // soft, billowy value-noise built from a rotating fbm
    float a = fbm(p);
    float b = fbm(p * 1.9 + vec2(13.1, 4.2));
    return a * 0.72 + b * 0.28;
}
float ridgeNoise(vec2 p){
    // billowy turbulence used for ink clouds and mountains
    float s = 0.0, a = 0.55, f = 1.0;
    for(int i = 0; i < 5; i++){
        float n = vnoise(p * f + vec2(i * 13.7, i * 5.1));
        n = 1.0 - abs(n * 2.0 - 1.0);
        s += a * n * n;
        f *= 2.07; a *= 0.48;
    }
    return s;
}

mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

// ---------------- paper ----------------
// procedural xuan-paper: mottled pulp, long fibres, tiny specks. px in 0..1 aspect-corrected pixels scale.
vec3 xuanPaper(vec2 frag, vec2 res, float t){
    vec2 q = frag / res;                 // 0..1
    vec2 px = frag;                      // pixel coords
    float n1 = fbm(q * vec2(5.0, 9.0) + vec2(3.1, 7.7));
    float n2 = fbm(q * vec2(18.0, 31.0) + vec2(1.3, 5.9));
    float n3 = fbm(q * vec2(55.0, 90.0) + vec2(9.3, 1.1));
    // long fibres: two anisotropic noise fields
    float sc = max(res.y / 2160.0, 0.6);
    float fibA = vnoise(vec2(px.x / (160.0 * sc), px.y / (7.0 * sc)) + vec2(2.0, 5.0));
    float fibB = vnoise(vec2((px.x + px.y * 0.6) / (24.0 * sc), (px.y - px.x * 0.15) / (90.0 * sc)) + vec2(7.0, 1.0));
    float fibC = vnoise(vec2(px.x / (390.0 * sc), px.y / (3.2 * sc)) + vec2(11.0, 3.0));
    float fib = smoothstep(0.80, 0.97, fibA) * 0.55 + smoothstep(0.84, 0.98, fibB) * 0.30 + smoothstep(0.86, 0.99, fibC) * 0.45;
    // specks
    vec2 g = floor(px / (2.2 * sc));
    float speck = step(0.9975, hash21(g + 17.0)) * 0.6;
    float mott = 0.94 + 0.085 * (n1 - 0.5) * 2.0 + 0.045 * (n2 - 0.5) * 2.0 + 0.02 * (n3 - 0.5) * 2.0;
    vec3 col = PAPER * mott;
    col = mix(col, PAPER_HI, clamp(fib * 0.42, 0.0, 0.7));
    col = mix(col, PAPER_LO, clamp(0.25 * (1.0 - fibA) * (1.0 - fibB), 0.0, 0.35));
    col = mix(col, PAPER_LO * 0.62, speck * 0.45);
    // warm/cool wash variation, very gentle
    col *= vec3(1.0 + 0.018 * sin(q.x * 5.1 + 0.7), 1.0, 1.0 - 0.022 * sin(q.x * 4.2 + 1.1));
    return col;
}

// background wash with soft vignette
vec3 paperBase(vec2 frag, vec2 res, float t){
    vec2 uv = frag / res;
    vec3 c = xuanPaper(frag, res, t);
    float v = 1.0 - smoothstep(0.25, 1.15, length((uv - 0.5) * vec2(1.0, 1.1)));
    c *= mix(0.88, 1.0, v);
    return c;
}

// ---------------- ink helpers ----------------
// soft deposit of ink on paper: alpha = coverage, col = darkening
vec3 inkOver(vec3 base, float coverage, float density, vec3 inkColor){
    float a = clamp(coverage * density, 0.0, 1.0);
    // multiply-like blend keeps paper texture visible through thin washes
    vec3 mult = mix(vec3(1.0), inkColor / max(PAPER, vec3(1e-4)) * 0.90, a);
    return base * mult;
}

float sdfSeg2(vec2 p, vec2 a, vec2 b, out float h){
    vec2 pa = p - a, ba = b - a;
    h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h);
}
#endif
