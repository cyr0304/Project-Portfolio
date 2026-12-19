#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec3 uCamPos;
uniform vec3 uCamTarget;
uniform vec3 uCamUp;
uniform float uFov;        // vertical field of view, radians
uniform float uJaw;        // 0 closed .. 1 open
uniform float uEyes;       // eye glow 0..1
uniform float uEmerge;     // 0..1 scales materialising from head to tail
uniform float uRoar;       // throat / mouth energy
uniform float uShimmer;
uniform float uGoldAmt;
uniform float uWhiskerAmt;
uniform float uBodyAmp;
uniform float uGap;        // debug / cutaway unused
uniform float uExposureD;
uniform vec3 uModelPivot;  // pivot point in dragon-local space
uniform vec3 uModelPos;    // where the pivot sits in world space
uniform float uModelRotZ;  // rotation about Z (after translation to pivot)
uniform float uCircle;     // 0 = natural body curve, 1 = body curled into a ring
uniform float uCircleR;    // ring radius in dragon units (body length / 2pi)

const float LEN = 30.0;
const int NSEG = 30;
const float DS = 1.0;

// material ids
const int M_SKIN = 2;
const int M_GOLD = 3;
const int M_EYE = 4;
const int M_TOOTH = 5;
const int M_MOUTH = 6;
const int M_HAIR = 7;
const int M_WHISK = 8;
const int M_BODY = 10;

float smin(float a, float b, float k){
    float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
    return mix(b, a, h) - k * h * (1.0 - h);
}
float smax(float a, float b, float k){ return -smin(-a, -b, k); }

float sdEllipsoid(vec3 p, vec3 c, vec3 r){
    vec3 q = p - c;
    float k0 = length(q / r);
    float k1 = length(q / (r * r));
    return k0 * (k0 - 1.0) / max(k1, 1e-5);
}
float sdCapsule(vec3 p, vec3 a, vec3 b, float r){
    vec3 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h) - r;
}
float sdCapsuleVar(vec3 p, vec3 a, vec3 b, float ra, float rb){
    vec3 pa = p - a, ba = b - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    return length(pa - ba * h) - mix(ra, rb, h);
}
float sdEllipsoidLow(vec3 p, vec3 c, vec3 r){
    vec3 q = (p - c) / r;
    return (length(q) - 1.0) * min(min(r.x, r.y), r.z);
}

// ---------------------------------------------------------------
// Procedural body
// ---------------------------------------------------------------
vec3 bodyCenter(float s){
    float w = smoothstep(0.15, 7.0, s);
    float amp = 0.55 * uBodyAmp * (0.50 + 0.50 * exp(-s * 0.018));
    float y = amp * sin(s * 0.56 - uTime * 2.15) * w;
    float z = 0.42 * uBodyAmp * sin(s * 0.37 - uTime * 1.45 + 0.9) * w;
    // gentle arch just behind the shoulders, tail curls upward slightly at the very end
    y += 0.20 * uBodyAmp * sin(s * 0.21 + 0.4) * w;
    z += 0.10 * uBodyAmp * sin(s * 0.19 - uTime * 0.7) * w;
    vec3 pn = vec3(-s, y + 0.03, z);
    float Rc = max(uCircleR, 0.5);
    float phi = s / Rc;
    vec3 pc = vec3(Rc * sin(phi), -Rc + Rc * cos(phi), 0.0);
    pc.z += 0.10 * sin(phi * 3.0 - uTime * 1.8) * uCircle;
    return mix(pn, pc, clamp(uCircle, 0.0, 1.0));
}
float bodyRadius(float s){
    float neck = 0.35 + 0.17 * smoothstep(0.0, 3.0, s);
    float thick = 0.53 + 0.10 * smoothstep(2.0, 9.0, s);
    float r = mix(neck, thick, smoothstep(0.8, 4.0, s));
    r *= 1.0 - 0.93 * smoothstep(10.0, 29.0, s);
    r += 0.035 * smoothstep(25.0, 30.0, s);
    return r;
}

vec3 bodyUp(float s){
    vec3 T = normalize(bodyCenter(s + 0.2) - bodyCenter(s - 0.2));
    return normalize(vec3(0.0, 1.0, 0.0) - T * T.y);
}

// dorsal fin spines along the back
float sdSpines(vec3 p){
    float d = 1e9;
    for(int i = 0; i < 13; i++){
        float fi = float(i);
        float s = 1.4 + fi * 1.95;
        vec3 c = bodyCenter(s);
        vec3 U = bodyUp(s);
        vec3 T = normalize(bodyCenter(s + 0.2) - bodyCenter(s - 0.2));
        float r = bodyRadius(s);
        float hgt = (0.30 + 0.20 * hash11(fi * 4.7 + 1.0)) * (0.85 + 0.25 * sin(s * 0.35 + 0.6));
        float sw = sin(uTime * 2.6 + fi * 1.31);
        vec3 root = c + U * (r * 0.88) - T * 0.04;
        vec3 mid = root + U * (hgt * 0.55) + T * (hgt * 0.18) + vec3(0.0, 0.0, 0.03 * sw);
        vec3 tip = root + U * (hgt * 0.95) + T * (hgt * 0.95) + vec3(0.0, 0.02 * sw, 0.06 * sw);
        d = min(d, sdCapsuleVar(p, root, mid, 0.085, 0.060));
        d = min(d, sdCapsuleVar(p, mid, tip, 0.060, 0.010));
    }
    return d;
}

// four legs with golden talons. mat set to M_SKIN or M_GOLD.
float sdLegs(vec3 p, out int mat){
    float d = 1e9;
    mat = M_SKIN;
    for(int pairi = 0; pairi < 2; pairi++){
        float s = (pairi == 0) ? 3.45 : 15.4;
        vec3 c = bodyCenter(s);
        vec3 T = normalize(bodyCenter(s + 0.25) - bodyCenter(s - 0.25));
        vec3 U = bodyUp(s);
        vec3 Rw = normalize(cross(T, U));
        float r = bodyRadius(s);
        for(int si = 0; si < 2; si++){
            float sg = (si == 0) ? 1.0 : -1.0;
            float sw = sin(uTime * 2.2 + s * 0.5 + (sg > 0.0 ? 0.0 : 1.4));
            float sw2 = cos(uTime * 1.9 + s * 0.4 + (sg > 0.0 ? 0.5 : 2.0));
            vec3 R = Rw * sg;
            vec3 shoulder = c + R * (0.66 * r) - U * (0.30 * r) - T * 0.15;
            vec3 elbow = shoulder + R * (0.46 + 0.06 * sw2) - U * (0.52 + 0.06 * sw) - T * (0.16 + 0.10 * sw);
            vec3 wrist = elbow + R * (0.24 + 0.05 * sw) - U * (0.48) + T * (0.20 + 0.14 * sw);
            vec3 paw = wrist - T * (0.10) - U * (0.10) + R * 0.06;
            float ds = sdCapsuleVar(p, shoulder, elbow, 0.245, 0.175);
            ds = min(ds, sdCapsuleVar(p, elbow, wrist, 0.175, 0.125));
            ds = min(ds, sdCapsuleVar(p, wrist, paw, 0.125, 0.100));
            if(ds < d){ d = ds; mat = M_SKIN; }
            // talons: 4 on the front feet, 3 on the rear feet
            int nclaw = (pairi == 0) ? 4 : 3;
            for(int k = 0; k < 4; k++){
                if(k >= nclaw) break;
                float fk = (nclaw == 4) ? (float(k) - 1.5) : (float(k) - 1.0);
                float curl = 0.10 * fk;
                vec3 baseP = paw - T * 0.05 + R * (0.10 * fk) - U * 0.02;
                vec3 midP = baseP - T * (0.24 + 0.04 * cos(fk)) - U * (0.10 + 0.05 * sw) + R * (0.06 * fk + curl);
                vec3 tipP = midP - T * (0.26) - U * (0.22 + 0.08 * sw) + R * (0.04 * fk + 0.03 * sg);
                float dc = sdCapsuleVar(p, baseP, midP, 0.062, 0.040);
                dc = min(dc, sdCapsuleVar(p, midP, tipP, 0.040, 0.006));
                if(dc < d){ d = dc; mat = M_GOLD; }
            }
        }
    }
    return d;
}

// distance to the body tube; returns nearest point parameter in sOut
float sdBody(vec3 p, out float sOut){
    float d = 1e9;
    float sBest = 0.0;
    vec3 pa = bodyCenter(0.0);
    float ra = bodyRadius(0.0);
    for(int i = 1; i <= NSEG; i++){
        float s1 = float(i) * DS;
        vec3 pb = bodyCenter(s1);
        float rb = bodyRadius(s1);
        vec3 ba = pb - pa, pp = p - pa;
        float h = clamp(dot(pp, ba) / dot(ba, ba), 0.0, 1.0);
        float dd = length(pp - ba * h) - mix(ra, rb, h);
        if(dd < d){ d = dd; sBest = (float(i) - 1.0 + h) * DS; }
        pa = pb; ra = rb;
    }
    sOut = sBest;
    return d;
}

// ---------------------------------------------------------------
// Head
// ---------------------------------------------------------------
float headBase(vec3 p){
    float d = sdEllipsoid(p, vec3(0.10, 0.13, 0.0), vec3(0.75, 0.52, 0.50));
    d = smin(d, sdEllipsoid(p, vec3(0.28, 0.40, 0.0), vec3(0.56, 0.27, 0.41)), 0.15);
    d = smin(d, sdEllipsoid(p, vec3(1.15, 0.035, 0.0), vec3(0.92, 0.285, 0.285)), 0.16);
    d = smin(d, sdEllipsoid(p, vec3(1.92, 0.095, 0.0), vec3(0.27, 0.225, 0.335)), 0.10);
    // cheeks
    d = smin(d, sdEllipsoid(p, vec3(0.62, -0.05,  0.34), vec3(0.42, 0.30, 0.21)), 0.12);
    d = smin(d, sdEllipsoid(p, vec3(0.62, -0.05, -0.34), vec3(0.42, 0.30, 0.21)), 0.12);
    // nose bridge
    d = smin(d, sdCapsuleVar(p, vec3(0.60, 0.33, 0.0), vec3(1.78, 0.30, 0.0), 0.165, 0.14), 0.10);
    d = smin(d, sdEllipsoidLow(p, vec3(1.66, 0.36, 0.0), vec3(0.24, 0.155, 0.20)), 0.06);
    // brow ridges
    d = smin(d, sdCapsuleVar(p, vec3(0.40, 0.52,  0.24), vec3(1.04, 0.34,  0.36), 0.180, 0.110), 0.07);
    d = smin(d, sdCapsuleVar(p, vec3(0.40, 0.52, -0.24), vec3(1.04, 0.34, -0.36), 0.180, 0.110), 0.07);
    // heavy upper and lower eyelids framing the eyes
    d = smin(d, sdCapsuleVar(p, vec3(0.68, 0.390,  0.552), vec3(0.98, 0.365,  0.552), 0.034, 0.028), 0.022);
    d = smin(d, sdCapsuleVar(p, vec3(0.68, 0.390, -0.552), vec3(0.98, 0.365, -0.552), 0.034, 0.028), 0.022);
    d = smin(d, sdCapsuleVar(p, vec3(0.68, 0.095,  0.552), vec3(0.98, 0.118,  0.552), 0.028, 0.024), 0.022);
    d = smin(d, sdCapsuleVar(p, vec3(0.68, 0.095, -0.552), vec3(0.98, 0.118, -0.552), 0.028, 0.024), 0.022);
    // upper lips (curling outwards at the front)
    d = smin(d, sdCapsuleVar(p, vec3(0.90, -0.16,  0.21), vec3(1.82, -0.13,  0.25), 0.080, 0.070), 0.06);
    d = smin(d, sdCapsuleVar(p, vec3(0.90, -0.16, -0.21), vec3(1.82, -0.13, -0.25), 0.080, 0.070), 0.06);
    // upper fang ridge bumps
    d = smin(d, sdEllipsoidLow(p, vec3(1.58, -0.20,  0.215), vec3(0.17, 0.10, 0.11)), 0.05);
    d = smin(d, sdEllipsoidLow(p, vec3(1.58, -0.20, -0.215), vec3(0.17, 0.10, 0.11)), 0.05);
    // flared nostril rims (small raised lobes, no dark holes)
    d = smin(d, sdEllipsoidLow(p, vec3(2.08, 0.155,  0.185), vec3(0.085, 0.070, 0.085)), 0.035);
    d = smin(d, sdEllipsoidLow(p, vec3(2.08, 0.155, -0.185), vec3(0.085, 0.070, 0.085)), 0.035);
    // earcup / cheek fin base
    d = smin(d, sdEllipsoidLow(p, vec3(-0.18, 0.10,  0.45), vec3(0.30, 0.26, 0.12)), 0.08);
    d = smin(d, sdEllipsoidLow(p, vec3(-0.18, 0.10, -0.45), vec3(0.30, 0.26, 0.12)), 0.08);
    return d;
}

float sdHorns(vec3 p){
    float d = 1e9;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        vec3 b0 = vec3( 0.15, 0.52, 0.30 * sg);
        vec3 b1 = vec3(-0.12, 0.95, 0.44 * sg);
        vec3 b2 = vec3(-0.58, 1.24, 0.54 * sg);
        vec3 b3 = vec3(-1.10, 1.40, 0.64 * sg);
        vec3 b4 = vec3(-1.56, 1.46, 0.72 * sg);
        d = min(d, sdCapsuleVar(p, b0, b1, 0.110, 0.096));
        d = min(d, sdCapsuleVar(p, b1, b2, 0.096, 0.078));
        d = min(d, sdCapsuleVar(p, b2, b3, 0.078, 0.056));
        d = min(d, sdCapsuleVar(p, b3, b4, 0.056, 0.026));
        d = min(d, sdCapsuleVar(p, vec3(-0.06, 0.98, 0.42 * sg), vec3(0.16, 1.42, 0.44 * sg), 0.064, 0.022));
        d = min(d, sdCapsuleVar(p, vec3(-0.54, 1.22, 0.53 * sg), vec3(-0.40, 1.72, 0.56 * sg), 0.056, 0.020));
        d = min(d, sdCapsuleVar(p, vec3(-1.05, 1.39, 0.62 * sg), vec3(-1.20, 1.70, 0.68 * sg), 0.046, 0.017));
        // small spur near the base
        d = min(d, sdCapsuleVar(p, vec3(0.19, 0.62, 0.33 * sg), vec3(0.48, 0.86, 0.39 * sg), 0.052, 0.018));
    }
    return d;
}

float sdBrowBlades(vec3 p){
    float d = 1e9;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        vec3 a = vec3(0.68, 0.54, 0.41 * sg);
        d = min(d, sdCapsuleVar(p, a, vec3(0.12, 0.94, 0.57 * sg), 0.075, 0.018));
        d = min(d, sdCapsuleVar(p, a, vec3(0.92, 0.76, 0.48 * sg), 0.052, 0.014));
    }
    return d;
}

vec3 jawToLocal(vec3 p);
float sdInlays(vec3 p){
    // golden ridge along the nose bridge
    float d = sdCapsuleVar(p, vec3(0.72, 0.475, 0.0), vec3(1.86, 0.375, 0.0), 0.040, 0.026);
    // forehead crest curl
    d = min(d, sdCapsuleVar(p, vec3(0.42, 0.66, 0.0), vec3(0.16, 0.55, 0.0), 0.038, 0.022));
    // cheek scrolls
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        vec3 a = vec3(0.92, 0.02, 0.565 * sg);
        vec3 b = vec3(0.62, 0.10, 0.615 * sg);
        vec3 c = vec3(0.34, 0.27, 0.585 * sg);
        vec3 e = vec3(0.28, 0.42, 0.50 * sg);
        d = min(d, sdCapsuleVar(p, a, b, 0.034, 0.036));
        d = min(d, sdCapsuleVar(p, b, c, 0.036, 0.030));
        d = min(d, sdCapsuleVar(p, c, e, 0.030, 0.018));
        // smaller lower scroll
        d = min(d, sdCapsuleVar(p, vec3(0.86, -0.14, 0.545 * sg), vec3(0.56, -0.10, 0.60 * sg), 0.028, 0.020));
        d = min(d, sdCapsuleVar(p, vec3(0.56, -0.10, 0.60 * sg), vec3(0.40, 0.04, 0.58 * sg), 0.024, 0.014));
    }
    // golden jaw scrolls (follow the lower jaw)
    vec3 q = jawToLocal(p);
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        vec3 a = vec3(0.74, -0.12, 0.37 * sg);
        vec3 b = vec3(1.18, -0.10, 0.345 * sg);
        vec3 c = vec3(1.62, -0.09, 0.295 * sg);
        d = min(d, sdCapsuleVar(q, a, b, 0.030, 0.034));
        d = min(d, sdCapsuleVar(q, b, c, 0.034, 0.020));
    }
    return d;
}

// lower jaw (rigid, rotates around hinge)
vec3 jawToLocal(vec3 p){
    float a = -uJaw * 0.58;
    float c = cos(a), s = sin(a);
    vec3 q = p - vec3(0.08, -0.28, 0.0);
    q.xy = vec2(c * q.x - s * q.y, s * q.x + c * q.y);
    return q + vec3(0.08, -0.28, 0.0);
}
float sdJaw(vec3 p){
    vec3 q = jawToLocal(p);
    float d = sdCapsuleVar(q, vec3(0.15, -0.29, 0.0), vec3(1.58, -0.29, 0.0), 0.200, 0.140);
    d = smin(d, sdEllipsoidLow(q, vec3(1.86, -0.225, 0.0), vec3(0.23, 0.135, 0.23)), 0.08);
    d = smin(d, sdEllipsoidLow(q, vec3(0.55, -0.21,  0.25), vec3(0.32, 0.23, 0.16)), 0.10);
    d = smin(d, sdEllipsoidLow(q, vec3(0.55, -0.21, -0.25), vec3(0.32, 0.23, 0.16)), 0.10);
    d = smin(d, sdCapsuleVar(q, vec3(0.88, -0.15,  0.20), vec3(1.78, -0.14,  0.18), 0.078, 0.058), 0.06);
    d = smin(d, sdCapsuleVar(q, vec3(0.88, -0.15, -0.20), vec3(1.78, -0.14, -0.18), 0.078, 0.058), 0.06);
    // chin beard root bulge
    d = smin(d, sdEllipsoidLow(q, vec3(1.74, -0.32, 0.0), vec3(0.23, 0.10, 0.16)), 0.08);
    return d;
}

float sdUpperTeeth(vec3 p){
    float d = 1e9;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        // long sabre fang
        d = min(d, sdCapsuleVar(p, vec3(1.68, -0.20, 0.215 * sg), vec3(1.60, -0.68, 0.245 * sg), 0.078, 0.010));
        // front teeth
        d = min(d, sdCapsuleVar(p, vec3(1.94, -0.11, 0.160 * sg), vec3(1.92, -0.35, 0.165 * sg), 0.050, 0.008));
        d = min(d, sdCapsuleVar(p, vec3(1.47, -0.20, 0.220 * sg), vec3(1.45, -0.41, 0.23 * sg), 0.052, 0.009));
        d = min(d, sdCapsuleVar(p, vec3(1.26, -0.19, 0.232 * sg), vec3(1.24, -0.36, 0.238 * sg), 0.050, 0.009));
        d = min(d, sdCapsuleVar(p, vec3(1.05, -0.18, 0.235 * sg), vec3(1.04, -0.32, 0.24 * sg), 0.044, 0.008));
    }
    return d;
}
float sdLowerTeeth(vec3 p){
    vec3 q = jawToLocal(p);
    float d = 1e9;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        d = min(d, sdCapsuleVar(q, vec3(1.60, -0.12, 0.195 * sg), vec3(1.55, 0.28, 0.21 * sg), 0.066, 0.010));
        d = min(d, sdCapsuleVar(q, vec3(1.39, -0.13, 0.215 * sg), vec3(1.38, 0.10, 0.22 * sg), 0.050, 0.009));
        d = min(d, sdCapsuleVar(q, vec3(1.18, -0.14, 0.22 * sg), vec3(1.17, 0.04, 0.225 * sg), 0.046, 0.008));
        d = min(d, sdCapsuleVar(q, vec3(1.00, -0.15, 0.22 * sg), vec3(0.99, 0.00, 0.225 * sg), 0.040, 0.008));
    }
    return d;
}
float sdMouthInterior(vec3 p){
    float ry = 0.16 + 0.22 * uJaw;
    float cy = -0.10 - 0.20 * uJaw;
    float d = sdEllipsoid(p, vec3(0.70, cy, 0.0), vec3(0.64, ry, 0.175));
    // tongue in jaw space
    vec3 q = jawToLocal(p);
    float tongue = sdCapsuleVar(q, vec3(0.40, -0.17, 0.0), vec3(1.48, -0.12 - 0.05 * sin(uTime * 2.0), 0.0), 0.105, 0.052);
    d = smin(d, tongue, 0.05);
    return d;
}

float sdEyes(vec3 p, out int side){
    float de = 1e9; side = 0;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        float dd = length(p - vec3(0.82, 0.242, 0.430 * sg)) - 0.157;
        if(dd < de){ de = dd; side = (k == 0) ? 1 : -1; }
    }
    return de;
}

// whiskers: 5 tapered segments per side
vec3 whiskerPoint(float u, float sg, float ph){
    float w = u * u;
    float x = 2.00 + 0.42 * u - 0.92 * w + 0.15 * sin(u * 5.0 - uTime * 2.1 + ph) * u;
    float y = 0.03 - 0.10 * w + 0.32 * sin(u * 4.0 + uTime * 1.8 + ph) * u + 0.12 * sin(uTime * 2.3 + ph) * w;
    float z = sg * (0.29 + 0.95 * u + 0.26 * u * sin(u * 3.2 - uTime * 2.0 + ph * 1.3));
    return vec3(x, y, z);
}
float sdWhiskers(vec3 p){
    float d = 1e9;
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        float ph = (k == 0) ? 0.0 : 1.7;
        vec3 prev = whiskerPoint(0.0, sg, ph);
        for(int j = 1; j <= 8; j++){
            float u0 = float(j - 1) / 8.0, u1 = float(j) / 8.0;
            vec3 cur = whiskerPoint(u1, sg, ph);
            d = min(d, sdCapsuleVar(p, prev, cur, mix(0.040, 0.009, u0), mix(0.040, 0.009, u1)));
            prev = cur;
        }
    }
    return d;
}

// flowing mane (black hair) and chin beard
float sdMane(vec3 p){
    float d = sdEllipsoidLow(p, vec3(-0.38, 0.34, 0.0), vec3(0.38, 0.34, 0.34));
    for(int i = 0; i < 28; i++){
        float fi = float(i);
        float h1 = hash11(fi * 7.13 + 1.3);
        float h2 = hash11(fi * 3.71 + 2.0);
        float h3 = hash11(fi * 5.17 + 0.5);
        vec3 root;
        vec3 dir;
        float len;
        if(i < 22){
            // crown and side mane
            root = vec3(-0.12 - 0.48 * h2, 0.18 + 0.42 * h3, -0.36 + 0.72 * h1);
            dir = normalize(vec3(-1.00, 0.02 + 0.30 * h2, (h3 - 0.5) * 0.58));
            len = 1.45 + 1.30 * h1;
        } else {
            // chin beard
            root = vec3(1.62 - 0.25 * (fi - 22.0), -0.40 - 0.05 * h1, -0.15 + 0.06 * (fi - 22.0));
            dir = normalize(vec3(-0.55, -0.52 + 0.20 * h2, (h1 - 0.5) * 0.5));
            len = 0.80 + 0.55 * h2;
        }
        float ph = fi * 1.31 + 0.4;
        vec3 p1 = root + dir * len * 0.5
                + vec3(0.00, 0.08 + 0.06 * h2, 0.05 * (h3 - 0.5))
                + vec3(0.06 * sin(uTime * 2.5 + ph), 0.20 * sin(uTime * 2.3 + ph + 1.2), 0.13 * cos(uTime * 2.1 + ph * 0.7));
        vec3 p2 = root + dir * len
                + vec3(0.28 * sin(uTime * 2.2 + ph + 0.8), 0.48 * sin(uTime * 2.1 + ph * 0.9 + 2.0) - 0.18, 0.38 * cos(uTime * 1.9 + ph * 0.8 + 0.4));
        float r0 = (i < 22) ? 0.070 : 0.055;
        float r1 = (i < 22) ? 0.044 : 0.038;
        float r2 = 0.009;
        d = min(d, sdCapsuleVar(p, root, p1, r0, r1));
        d = min(d, sdCapsuleVar(p, p1, p2, r1, r2));
    }
    return d;
}

// returns head-related SDF; mat assigned
float sdHeadPart(vec3 p, out int mat){
    float d = headBase(p); mat = M_SKIN;
    float dj = sdJaw(p); if(dj < d){ d = dj; mat = M_SKIN; }
    float dh = sdHorns(p); if(dh < d){ d = dh; mat = M_GOLD; }
    float dbb = sdBrowBlades(p); if(dbb < d){ d = dbb; mat = M_GOLD; }
    float di = sdInlays(p); if(di < d){ d = di; mat = M_GOLD; }
    int side;
    float de = sdEyes(p, side); if(de < d){ d = de; mat = M_EYE; }
    float dt = sdUpperTeeth(p); if(dt < d){ d = dt; mat = M_TOOTH; }
    float dlt = sdLowerTeeth(p); if(dlt < d){ d = dlt; mat = M_TOOTH; }
    float dm = sdMouthInterior(p); if(dm < d){ d = dm; mat = M_MOUTH; }
    float dw = sdWhiskers(p); if(dw < d){ d = dw; mat = M_WHISK; }
    float dmane = sdMane(p); if(dmane < d){ d = dmane; mat = M_HAIR; }
    return d;
}

float mapAll(vec3 p, out int mat, out float sBody){
    float sb;
    float db = sdBody(p, sb);
    // cheap bounding sphere for head parts
    vec3 hc = vec3(0.15, 0.45, 0.0);
    float hb = length(p - hc) - 4.3;
    int hm = M_SKIN;
    float dh = hb;
    if(hb < 0.35){
        dh = sdHeadPart(p, hm);
    }
    int lm;
    float dl = sdLegs(p, lm);
    float dsp = sdSpines(p);
    float d = db; mat = M_BODY;
    if(dh < d){ d = dh; mat = hm; }
    if(dl < d){ d = dl; mat = lm; }
    if(dsp < d){ d = dsp; mat = M_HAIR; }
    sBody = sb;
    return d;
}

float mapSDF(vec3 p){
    float sb;
    float db = sdBody(p, sb);
    vec3 hc = vec3(0.15, 0.45, 0.0);
    float hb = length(p - hc) - 4.3;
    float dh = hb;
    if(hb < 0.35){
        int hm; dh = sdHeadPart(p, hm);
    }
    int lm;
    float dl = sdLegs(p, lm);
    float dsp = sdSpines(p);
    return min(min(db, dh), min(dl, dsp));
}

// ---------------------------------------------------------------
// Shading
// ---------------------------------------------------------------
const vec3 LDIR = normalize(vec3(0.42, 0.76, 0.52));
const vec3 LDIR2 = normalize(vec3(-0.55, 0.35, -0.65));

vec3 shadeGold(vec3 p, vec3 N, vec3 V){
    float diff = clamp(dot(N, LDIR) * 0.6 + 0.4, 0.0, 1.0);
    float diff2 = clamp(dot(N, LDIR2) * 0.5 + 0.5, 0.0, 1.0);
    float tex = fbm(p.xz * vec2(17.0, 9.0) + p.y * 4.0 + 2.0);
    float rings = 0.5 + 0.5 * sin(p.x * 42.0 + p.y * 33.0 + p.z * 36.0 + tex * 4.0);
    vec3 base = mix(GOLD_DEEP, GOLD, 0.22 + 0.55 * diff + 0.18 * tex);
    base = mix(base, GOLD_HI, 0.16 * rings * diff);
    base *= 0.80 + 0.20 * tex;                 // dark patina in the recesses
    float spec = pow(clamp(dot(N, normalize(LDIR + V)), 0.0, 1.0), 36.0);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
    vec3 col = base * (0.35 + 0.70 * diff + 0.22 * diff2);
    col += GOLD_HI * spec * 1.10;
    col += GOLD * fres * 0.30 * (0.5 + 0.5 * tex);
    return col * uGoldAmt;
}

vec3 shadeHair(vec3 p, vec3 N, vec3 V){
    float diff = clamp(dot(N, LDIR) * 0.5 + 0.5, 0.0, 1.0);
    float streak = fbm(vec2(p.x * 18.0 + p.y * 5.0, p.z * 10.0 + p.y * 3.0));
    vec3 col = mix(INK, INK_SOFT * 2.2, 0.15 + 0.45 * diff * streak);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 4.0);
    col += vec3(0.16, 0.17, 0.19) * fres * 0.35;     // cool ink sheen
    // warm gold catch-light near the roots/top
    float sp = pow(clamp(dot(N, normalize(LDIR + V)), 0.0, 1.0), 18.0);
    col += GOLD * sp * 0.22;
    return col;
}

vec3 shadeEye(vec3 p, vec3 V){
    float sg = (p.z >= 0.0) ? 1.0 : -1.0;
    vec3 E = vec3(0.82, 0.242, 0.430 * sg);
    vec3 gaze = normalize(vec3(0.82, 0.05, 0.57 * sg));
    vec3 dirn = normalize(p - E);
    float ang = acos(clamp(dot(dirn, gaze), -1.0, 1.0));
    vec3 eu = normalize(cross(gaze, vec3(0.0, 1.0, 0.0)));
    vec3 ev = normalize(cross(eu, gaze));
    vec2 tuv = vec2(dot(dirn, eu), dot(dirn, ev)) / max(dot(dirn, gaze), 0.08);

    float r = length(tuv);
    float iris = 1.0 - smoothstep(0.56, 0.70, r);
    float pupil = 1.0 - smoothstep(0.82, 1.0, length(vec2(tuv.x / 0.075, tuv.y / 0.46)));
    float streak = 0.5 + 0.5 * sin(atan(tuv.y, tuv.x) * 21.0 + r * 9.0);
    float ring = smoothstep(0.38, 0.62, r);
    vec3 irisCol = mix(GOLD, GOLD_HI, 0.35 + 0.45 * streak);
    irisCol = mix(irisCol, GOLD_DEEP, ring * 0.55);
    irisCol *= 0.72 + 0.95 * uEyes + 0.40 * streak;
    // glowing inner ember near the pupil
    irisCol += CINNABAR * smoothstep(0.36, 0.10, r) * 0.30 * (0.4 + uEyes);
    vec3 bone = vec3(0.025, 0.020, 0.015);
    vec3 col = mix(bone, irisCol, iris);
    col = mix(col, vec3(0.004, 0.003, 0.003), pupil * iris);
    // specular glint
    float glint = pow(clamp(dot(dirn, normalize(vec3(0.35, 0.55, 0.75 * sg))), 0.0, 1.0), 60.0);
    col += vec3(1.0, 0.92, 0.72) * glint * 1.3;
    // outer rim
    float rim = smoothstep(0.80, 1.05, ang);
    col += GOLD * rim * 0.10;
    return col * (0.45 + 0.60 * uEyes);
}

vec3 shadeTooth(vec3 p, vec3 N, vec3 V){
    float diff = clamp(dot(N, LDIR) * 0.55 + 0.45, 0.0, 1.0);
    float v = 0.78 + 0.22 * smoothstep(0.0, 0.8, dot(N, V));
    vec3 base = mix(vec3(0.55, 0.48, 0.34), vec3(0.86, 0.79, 0.62), v);
    // gold-tinted tip gradient
    return base * (0.30 + 0.80 * diff);
}

vec3 shadeMouth(vec3 p, vec3 N, vec3 V){
    float diff = clamp(dot(N, LDIR) * 0.5 + 0.5, 0.0, 1.0);
    float n = fbm(p.xz * vec2(10.0, 16.0) + p.y * 5.0 + 3.0);
    vec3 base = mix(vec3(0.018, 0.0010, 0.0007), vec3(0.070, 0.004, 0.0018), 0.30 + 0.4 * n);
    // emissive glow deep inside the throat / tongue, intensifying with the roar
    float throat = smoothstep(1.15, 0.35, p.x) * smoothstep(-0.65, 0.05, p.y);
    float pulse = 0.75 + 0.25 * sin(uTime * 13.0);
    base += vec3(0.80, 0.11, 0.018) * throat * (0.06 + 0.70 * uRoar) * pulse;
    base += GOLD * smoothstep(0.62, 0.9, n) * 0.10 * (0.3 + uRoar);
    return base * (0.35 + 0.65 * diff);
}

vec3 shadeSkin(vec3 p, vec3 N, vec3 V){
    float diff = clamp(dot(N, LDIR) * 0.6 + 0.4, 0.0, 1.0);
    float diff2 = clamp(dot(N, LDIR2) * 0.5 + 0.5, 0.0, 1.0);
    float wash = fbm(p.xz * 5.0 + p.y * 3.0 + 1.7);
    vec3 base = mix(INK, INK_SOFT * 1.35, 0.16 + 0.36 * wash);
    vec3 col = base * (0.40 + 0.95 * diff + 0.22 * diff2);

    // mostly pure ink skin: only a faint gold catch on the heavy brows
    float gold = 0.0;
    float up = smoothstep(0.25, 0.8, N.y);
    for(int k = 0; k < 2; k++){
        float sg = (k == 0) ? 1.0 : -1.0;
        float ax = sdCapsule(p, vec3(0.42, 0.52, 0.24 * sg), vec3(1.04, 0.34, 0.36 * sg), 0.0);
        gold += smoothstep(0.035, 0.008, abs(ax - 0.172)) * up
              * smoothstep(0.36, 0.46, p.x) * (1.0 - smoothstep(0.98, 1.10, p.x)) * 0.55;
    }
    float nostril = 1.0 - smoothstep(0.03, 0.08, length((p - vec3(2.12, 0.085, 0.165 * sign(p.z))) / vec3(0.055, 0.045, 0.055)));
    gold *= 1.0 - nostril;

    gold = clamp(gold, 0.0, 1.0) * uGoldAmt * (0.50 + 0.50 * smoothstep(0.2, 0.8, diff));
    vec3 goldCol = mix(GOLD_DEEP, GOLD, 0.45 + 0.45 * wash) * (0.55 + 0.65 * diff);
    float spec = pow(clamp(dot(N, normalize(LDIR + V)), 0.0, 1.0), 28.0);
    col = mix(col, col * 0.5, gold * 0.6);
    col += goldCol * gold * 0.80;
    col += GOLD_HI * spec * (0.10 + 0.50 * gold);
    // fresnel rim: warm gold light catching the silhouette
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.5);
    col += GOLD * fres * 0.15;
    col *= 0.72 + 0.30 * clamp(dot(N, vec3(0.2, 0.95, 0.1)) * 0.5 + 0.5, 0.0, 1.0);
    return col;
}

vec3 shadeBody(vec3 p, vec3 N, vec3 V, float s, vec3 rel, float rad){
    vec3 T = normalize(bodyCenter(s + 0.12) - bodyCenter(s - 0.12));
    vec3 U = normalize(vec3(0.0, 1.0, 0.0) - T * T.y);
    vec3 R = normalize(cross(T, U));
    float cs = dot(rel, U) / max(rad, 1e-4);
    float sn = dot(rel, R) / max(rad, 1e-4);
    float phi = atan(sn, cs);
    float arc = phi * rad;

    float diff = clamp(dot(N, LDIR) * 0.55 + 0.45, 0.0, 1.0);
    float diff2 = clamp(dot(N, LDIR2) * 0.5 + 0.5, 0.0, 1.0);
    float fres = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);

    // ---------------- overlapping fish-scale armour (seigaiha style) ----------------
    float R0 = 0.185;                 // scale radius in arc units
    float hrow = 0.80;                // row spacing in radii
    float Us = s / R0, Vs = arc / R0;
    float r0 = floor(Us / hrow);
    float par0 = mod(r0, 2.0);
    float k0 = floor((Vs - par0) / 2.0 + 0.5);
    vec2 d0 = vec2(Us - r0 * hrow, Vs - (2.0 * k0 + par0));
    float d0l = length(d0);
    float r1 = r0 + 1.0;
    float par1 = mod(r1, 2.0);
    float k1 = floor((Vs - par1) / 2.0 + 0.5);
    vec2 d1 = vec2(Us - r1 * hrow, Vs - (2.0 * k1 + par1));
    float d1l = length(d1);
    vec2 dv = d0; float dl = d0l; float row = r0; float kk = k0;
    if(d1l < 1.0){ dv = d1; dl = d1l; row = r1; kk = k1; }   // tailward row overlaps the one before it

    float hv = hash21(vec2(kk, row) * 1.37 + 4.1);
    float cellS = (row * hrow + 0.40) * R0;

    // sparkle emission: scales gradually appear from head to tail and flash as they form
    float front = uEmerge * 31.0 + 1.0;
    float em = smoothstep(0.0, 1.0, (front - cellS) / 2.6);
    float emFlash = exp(-pow((front - cellS) / 0.85, 2.0));
    float shim = pow(0.5 + 0.5 * sin(s * 1.35 - uTime * 5.6 + phi * 1.7), 3.0);
    float shim2 = 0.5 + 0.5 * sin(s * 0.8 + arc * 2.6 + uTime * 1.9);

    vec3 base = mix(INK, INK_SOFT * 1.7, 0.18 + 0.42 * fbm(vec2(s * 2.2, arc * 4.8) + 2.0));
    base *= 0.72 + 0.56 * hv;
    float dome = 0.82 + 0.30 * (1.0 - smoothstep(0.0, 0.9, dl)) + 0.10 * smoothstep(-0.9, 0.8, dv.x);
    vec3 col = base * (0.42 + 1.0 * diff * dome + 0.16 * diff2);
    // warm bronze light soaking into each scale towards its free edge
    col += mix(GOLD_DEEP, GOLD, 0.25 + 0.45 * hv) * 0.50 * smoothstep(0.35, 0.92, dl) * (0.35 + 0.65 * diff) * (0.45 + 0.55 * em);
    float spec = pow(clamp(dot(N, normalize(LDIR + V)), 0.0, 1.0), 30.0);

    // free edge rim: a thin golden arc on the tailward side of every scale
    float rim = smoothstep(0.83, 0.965, dl) * smoothstep(-0.70, 0.25, dv.x);
    float innerLine = smoothstep(0.74, 0.86, dl) * (1.0 - smoothstep(0.86, 0.96, dl));
    float goldMask = rim * (0.55 + 0.35 * hv) * em;
    goldMask *= 0.50 + 0.45 * shim + 0.25 * shim2;

    vec3 goldCol = mix(GOLD_DEEP, GOLD, 0.30 + 0.5 * hv) * (0.45 + 0.65 * diff);
    goldCol = mix(goldCol, GOLD_HI, 0.35 * shim + 0.20 * hv);
    col *= 1.0 - 0.55 * innerLine * (1.0 - 0.5 * em);      // dark crease under the free edge
    col += goldCol * goldMask * (0.60 + 0.55 * diff) * 1.55 * uGoldAmt;
    col += GOLD_HI * (0.35 + 0.65 * hv) * emFlash * rim * 1.7 * uShimmer * uGoldAmt;
    col += GOLD_HI * spec * (0.55 * goldMask + 0.20 * emFlash * rim) * 1.9 * uGoldAmt;
    col += GOLD * fres * 0.14;
    col *= 0.93 + 0.07 * sin(dv.x * 9.0 + hv * 20.0);

    // ---------------- belly plates ----------------
    float belly = 1.0 - smoothstep(-0.58, -0.40, cs);
    if(belly > 0.001){
        float plate = fract(s / 0.23 + 0.16 * sin(phi * 2.0));
        float seam = smoothstep(0.085, 0.0, plate) + smoothstep(0.915, 1.0, plate);
        vec3 bbase = mix(vec3(0.10, 0.065, 0.028), vec3(0.36, 0.25, 0.10), 0.30 + 0.5 * fbm(vec2(s * 5.0, arc * 7.0) + 4.0));
        bbase *= 0.72 + 0.45 * smoothstep(-0.5, 0.5, cs);
        float bspec = pow(clamp(dot(N, normalize(LDIR + V)), 0.0, 1.0), 24.0);
        vec3 bcol = bbase * (0.50 + 0.75 * diff);
        bcol += GOLD * 0.30 * (1.0 - seam) * (0.3 + 0.5 * shim2) * em * uGoldAmt;
        bcol += GOLD_HI * bspec * 0.75 * (0.25 + 0.5 * em) * uGoldAmt;
        bcol *= 1.0 - 0.60 * seam;
        col = mix(col, bcol, belly);
    }

    // dorsal darkening: top ridge of the back
    col *= 1.0 - 0.22 * smoothstep(0.55, 1.0, cs);

    return col;
}

// ---------------------------------------------------------------
// Rendering
// ---------------------------------------------------------------
vec3 calcRay(vec2 uv){
    vec2 ndc = (uv - 0.5) * 2.0;
    float aspect = uRes.x / uRes.y;
    float th = tan(uFov * 0.5);
    vec3 f = normalize(uCamTarget - uCamPos);
    vec3 r = normalize(cross(f, uCamUp));
    vec3 u = cross(r, f);
    return normalize(f + r * ndc.x * aspect * th + u * ndc.y * th);
}

void main(){
    vec3 roW = uCamPos;
    vec3 rdW = calcRay(v_uv);
    // world -> dragon-local (pivot + Rz(-rot) * (world - modelPos))
    float cr = cos(-uModelRotZ), sr = sin(-uModelRotZ);
    vec3 relO = roW - uModelPos;
    vec3 relD = rdW;
    vec3 ro = uModelPivot + vec3(cr * relO.x - sr * relO.y, sr * relO.x + cr * relO.y, relO.z);
    vec3 rd = vec3(cr * relD.x - sr * relD.y, sr * relD.x + cr * relD.y, relD.z);

    // bounding box of the whole dragon in dragon-local space
    float circ = smoothstep(0.2, 0.8, uCircle);
    vec3 bmin = vec3(-31.5, mix(-3.6, -10.4, circ), -2.6);
    vec3 bmax = vec3(mix(2.7, 5.8, circ), 2.8, 2.6);
    vec3 inv = 1.0 / rd;
    vec3 t0 = (bmin - ro) * inv;
    vec3 t1 = (bmax - ro) * inv;
    vec3 tsm = min(t0, t1);
    vec3 tbg = max(t0, t1);
    float tmin = max(max(tsm.x, tsm.y), tsm.z);
    float tmax = min(min(tbg.x, tbg.y), tbg.z);
    tmin = max(tmin, 0.05);

    vec4 result = vec4(0.0);
    if(tmax > tmin){
        float t = tmin;
        int hit = 0;
        int hitMat = 0;
        float hitS = 0.0;
        for(int i = 0; i < 128; i++){
            vec3 p = ro + rd * t;
            int m; float sb;
            float d = mapAll(p, m, sb);
            if(d < 0.0007 * t + 0.0002){
                hit = 1; hitMat = m; hitS = sb;
                break;
            }
            t += d * 0.88;
            if(t > tmax) break;
        }
        if(hit == 1){
            vec3 p = ro + rd * t;
            float e = max(0.0012, 0.00055 * t);
            vec2 k = vec2(1.0, -1.0);
            vec3 n = normalize(k.xyy * mapSDF(p + k.xyy * e) +
                               k.yyx * mapSDF(p + k.yyx * e) +
                               k.yxy * mapSDF(p + k.yxy * e) +
                               k.xxx * mapSDF(p + k.xxx * e));
            vec3 V = -rd;
            vec3 col = vec3(0.0);
            int mat = hitMat;
            if(mat == M_BODY){
                float sb;
                float db = sdBody(p, sb);
                vec3 c = bodyCenter(sb);
                vec3 rel = p - c;
                vec3 T = normalize(bodyCenter(sb + 0.12) - bodyCenter(sb - 0.12));
                // radial normal corrected perpendicular to the tangent
                n = normalize(rel - T * dot(rel, T));
                col = shadeBody(p, n, V, sb, rel, bodyRadius(sb));
            } else if(mat == M_SKIN){
                col = shadeSkin(p, n, V);
            } else if(mat == M_GOLD){
                col = shadeGold(p, n, V);
            } else if(mat == M_EYE){
                col = shadeEye(p, V);
            } else if(mat == M_TOOTH){
                col = shadeTooth(p, n, V);
            } else if(mat == M_MOUTH){
                col = shadeMouth(p, n, V);
            } else if(mat == M_HAIR){
                col = shadeHair(p, n, V);
            } else if(mat == M_WHISK){
                float wh = 0.5 + 0.5 * sin(p.x * 4.0 - uTime * 2.2 + p.z * 3.0);
                col = mix(GOLD, GOLD_HI, 0.25 + 0.30 * wh) * (0.62 + 0.35 * dot(n, vec3(0.3, 0.8, 0.3)) + 0.10 * wh);
                col *= 0.85 + 0.20 * uShimmer;
                col *= uGoldAmt;
            }
            result = vec4(col, 1.0);
        }
    }
    fragColor = result;
}
