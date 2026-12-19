#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uZoom;
uniform vec2 uPan;
uniform vec2 uSunPos;
uniform float uSunAmt;
uniform float uCraneT;
uniform float uCraneY;
uniform float uCraneAmt;
uniform float uMist;
uniform float uMountAmt;
uniform float uGhost;
uniform float uSunScale;
uniform float uCraneShift;

const int NL = 5;

float ridge1(float x, float seed){
    float s = 0.0, a = 0.55, f = 1.0, norm = 0.0;
    for(int i = 0; i < 5; i++){
        float v = noise1(x * f + seed * (1.0 + float(i) * 0.77) + float(i) * 17.7);
        v = 1.0 - abs(2.0 * v - 1.0);
        v = pow(v, 1.7);
        s += a * v; norm += a;
        f *= 2.07; a *= 0.5;
    }
    return s / norm;
}

float massif(float x, float c, float h, float w, float skew, float p){
    float d = x - c;
    float ww = (d < 0.0) ? w : w * skew;
    float t = abs(d) / ww;
    return (t >= 1.0) ? 0.0 : h * pow(1.0 - t * t, p);
}

float layerTop(float x, int i){
    float baseY[5] = float[5](-0.075, -0.140, -0.210, -0.310, -0.430);
    float jag[5]   = float[5]( 0.050,  0.060,  0.072,  0.082,  0.095);
    float freq[5]  = float[5]( 1.25,   1.75,   2.30,   2.90,   3.60);
    float seed[5]  = float[5]( 3.20,   9.70,  21.40,  33.90,  47.50);
    // warped horizontal coordinate gives crooked, hand-drawn flanks
    float xw = x + 0.022 * sin(x * 5.3 + seed[i]) + 0.010 * sin(x * 12.7 + seed[i] * 2.1) + 0.004 * sin(x * 29.0 + seed[i] * 0.7);
    float h = 0.0;
    if(i == 0){
        h = max(massif(xw, -0.62, 0.24, 0.52, 1.0, 1.15), massif(xw, 0.08, 0.21, 0.55, 1.0, 1.2));
        h = max(h, massif(xw, 0.72, 0.18, 0.36, 1.0, 1.2));
        h = max(h, massif(xw, -0.86, 0.21, 0.10, 1.10, 1.45));
        h = max(h, massif(xw, -0.66, 0.12, 0.07, 1.00, 1.45));
        h = max(h, massif(xw, -0.42, 0.19, 0.11, 0.90, 1.45));
        h = max(h, massif(xw, -0.18, 0.14, 0.08, 1.00, 1.45));
        h = max(h, massif(xw, 0.02, 0.21, 0.10, 0.90, 1.5));
        h = max(h, massif(xw, 0.30, 0.13, 0.07, 1.00, 1.45));
        h = max(h, massif(xw, 0.56, 0.11, 0.08, 1.00, 1.45));
        h = max(h, massif(xw, 0.86, 0.17, 0.10, 1.10, 1.45));
    } else if(i == 1){
        h = max(massif(xw, -0.72, 0.30, 0.38, 1.0, 1.2), massif(xw, -0.16, 0.23, 0.33, 1.0, 1.2));
        h = max(h, massif(xw, 0.50, 0.17, 0.34, 1.0, 1.2));
        h = max(h, massif(xw, 0.96, 0.25, 0.28, 1.0, 1.2));
        h = max(h, massif(xw, -0.93, 0.27, 0.10, 1.0, 1.45));
        h = max(h, massif(xw, -0.76, 0.37, 0.11, 0.85, 1.5));
        h = max(h, massif(xw, -0.62, 0.25, 0.08, 1.15, 1.4));
        h = max(h, massif(xw, -0.45, 0.18, 0.08, 1.0, 1.4));
        h = max(h, massif(xw, -0.20, 0.31, 0.11, 0.85, 1.5));
        h = max(h, massif(xw, -0.04, 0.20, 0.09, 1.1, 1.4));
        h = max(h, massif(xw, 0.20, 0.13, 0.07, 1.0, 1.4));
        h = max(h, massif(xw, 0.45, 0.23, 0.10, 0.9, 1.4));
        h = max(h, massif(xw, 0.72, 0.12, 0.08, 1.0, 1.4));
        h = max(h, massif(xw, 0.95, 0.28, 0.10, 1.0, 1.4));
    } else if(i == 2){
        h = max(massif(xw, -0.58, 0.30, 0.34, 1.0, 1.15), massif(xw, -0.10, 0.25, 0.30, 1.0, 1.15));
        h = max(h, massif(xw, 0.45, 0.18, 0.28, 1.0, 1.2));
        h = max(h, massif(xw, 0.95, 0.25, 0.25, 1.0, 1.2));
        h = max(h, massif(xw, -0.88, 0.32, 0.080, 1.00, 1.35));
        h = max(h, massif(xw, -0.73, 0.45, 0.072, 0.85, 1.4));
        h = max(h, massif(xw, -0.62, 0.37, 0.062, 1.15, 1.3));
        h = max(h, massif(xw, -0.51, 0.28, 0.065, 1.00, 1.3));
        h = max(h, massif(xw, -0.40, 0.21, 0.060, 1.00, 1.35));
        h = max(h, massif(xw, -0.20, 0.37, 0.085, 0.85, 1.4));
        h = max(h, massif(xw, -0.05, 0.29, 0.062, 1.10, 1.3));
        h = max(h, massif(xw, 0.08, 0.17, 0.050, 1.00, 1.35));
        h = max(h, massif(xw, 0.21, 0.14, 0.055, 1.15, 1.35));
        h = max(h, massif(xw, 0.38, 0.22, 0.070, 0.90, 1.3));
        h = max(h, massif(xw, 0.55, 0.18, 0.060, 1.10, 1.3));
        h = max(h, massif(xw, 0.72, 0.14, 0.060, 1.00, 1.35));
        h = max(h, massif(xw, 0.86, 0.28, 0.078, 0.95, 1.35));
    } else if(i == 3){
        h = max(massif(xw, -0.72, 0.34, 0.30, 1.0, 1.15), massif(xw, -0.32, 0.25, 0.22, 1.0, 1.15));
        h = max(h, massif(xw, 0.55, 0.28, 0.26, 1.0, 1.15));
        h = max(h, massif(xw, 0.98, 0.34, 0.24, 1.0, 1.15));
        h = max(h, massif(xw, -1.02, 0.45, 0.085, 1.00, 1.35));
        h = max(h, massif(xw, -0.86, 0.57, 0.080, 0.85, 1.38));
        h = max(h, massif(xw, -0.73, 0.45, 0.055, 1.10, 1.28));
        h = max(h, massif(xw, -0.61, 0.33, 0.060, 1.00, 1.3));
        h = max(h, massif(xw, -0.50, 0.24, 0.055, 1.00, 1.32));
        h = max(h, massif(xw, -0.36, 0.21, 0.050, 1.00, 1.35));
        h = max(h, massif(xw, -0.22, 0.14, 0.050, 1.20, 1.35));
        h = max(h, massif(xw, 0.28, 0.17, 0.055, 1.15, 1.3));
        h = max(h, massif(xw, 0.40, 0.13, 0.050, 1.00, 1.35));
        h = max(h, massif(xw, 0.54, 0.28, 0.060, 0.90, 1.3));
        h = max(h, massif(xw, 0.67, 0.43, 0.060, 0.90, 1.3));
        h = max(h, massif(xw, 0.79, 0.36, 0.055, 1.00, 1.3));
        h = max(h, massif(xw, 0.93, 0.41, 0.065, 0.95, 1.3));
        h = max(h, massif(xw, 1.06, 0.37, 0.070, 1.00, 1.3));
    } else {
        h = max(massif(xw, -0.95, 0.40, 0.30, 1.0, 1.15), massif(xw, -0.55, 0.26, 0.18, 1.0, 1.2));
        h = max(h, massif(xw, 0.78, 0.34, 0.28, 1.0, 1.15));
        h = max(h, massif(xw, 1.15, 0.46, 0.22, 1.0, 1.15));
        h = max(h, massif(xw, -1.08, 0.56, 0.095, 1.00, 1.3));
        h = max(h, massif(xw, -0.93, 0.68, 0.085, 0.90, 1.32));
        h = max(h, massif(xw, -0.80, 0.54, 0.055, 1.10, 1.28));
        h = max(h, massif(xw, -0.68, 0.42, 0.058, 1.00, 1.3));
        h = max(h, massif(xw, -0.56, 0.32, 0.055, 1.00, 1.3));
        h = max(h, massif(xw, -0.44, 0.22, 0.050, 1.00, 1.32));
        h = max(h, massif(xw, 0.28, 0.13, 0.045, 1.20, 1.35));
        h = max(h, massif(xw, 0.42, 0.15, 0.050, 1.00, 1.35));
        h = max(h, massif(xw, 0.55, 0.23, 0.055, 0.90, 1.3));
        h = max(h, massif(xw, 0.67, 0.33, 0.055, 0.90, 1.3));
        h = max(h, massif(xw, 0.80, 0.47, 0.065, 0.90, 1.28));
        h = max(h, massif(xw, 0.92, 0.62, 0.070, 0.90, 1.28));
        h = max(h, massif(xw, 1.06, 0.56, 0.080, 1.00, 1.28));
    }
    // A continuous rolling ridge under the peaks: without it the gaps between
    // massifs would become flat-topped plateaus at exactly baseY.
    float roll = 0.045 + 0.17 * pow(ridge1(xw * freq[i] * 0.55 + seed[i] * 0.37, seed[i] * 1.31), 1.25)
               + 0.055 * ridge1(xw * freq[i] * 1.15 + seed[i] * 0.83, seed[i] * 0.71);
    h = max(h, roll);
    float env = smoothstep(0.0, 0.10, h);
    float j = ridge1(x * freq[i] + seed[i], seed[i]) - 0.42;
    float j2 = ridge1(x * freq[i] * 2.4 + seed[i] * 1.9, seed[i] * 0.7) - 0.45;
    float y = baseY[i] + h + env * (jag[i] * j + jag[i] * 0.42 * j2);
    y += env * 0.018 * (ridge1(x * 24.0 + seed[i] * 3.1, seed[i] * 1.3) - 0.42);
    return y;
}

// ---------------------------------------------------------------
// Flying red-crowned crane (procedural SDF drawing, in crane units)
// ---------------------------------------------------------------
vec3 drawCrane(vec3 col, vec2 p, vec2 c, float s, float phase, float alpha){
    vec2 q = (p - c) / s;
    q.x *= -1.0;                       // fly toward the left
    float px = s / uRes.y;
    float e = max(px * 1.6, 0.005);

    float wingAng = 3.02 + 0.82 * sin(phase);       // sweeps back, flapping up and down

    vec3 outCol = col;

    // ---------------- wings behind / above body ----------------
    for(int k = 0; k < 2; k++){
        float ang = wingAng + (k == 0 ? 0.10 : -0.14);
        vec2 w = q - vec2(0.04, 0.07);
        w = rot2(ang) * w;                 // wing points "up/forward" in local +x
        // wing: leaf-shaped, widest at 0.55, pointed tip at 1.35
        float t = clamp(w.x / 1.42, 0.0, 1.0);
        float halfW = 0.022 + 0.185 * sin(pow(t, 0.68) * PI) * (1.0 - 0.28 * t);
        // trailing edge feathers: three soft notches
        halfW += 0.018 * sin(t * 19.0 + float(k) * 1.3) * smoothstep(0.35, 0.9, t);
        float d = abs(w.y) - halfW;
        d = max(d, -w.x - 0.02);
        d = max(d, w.x - 1.42);
        d *= 0.85;
        float m = 1.0 - smoothstep(-e, e, d);
        float black = smoothstep(0.70, 0.96, t) * 0.96;
        float shade = 0.82 + 0.18 * smoothstep(-0.2, 0.2, w.y);
        vec3 cw = mix(vec3(0.965, 0.94, 0.875) * shade, vec3(0.04, 0.038, 0.036), black);
        // soft gray feather separations
        cw = mix(cw, vec3(0.55, 0.52, 0.47), 0.16 * smoothstep(0.55, 0.75, sin(t * 16.0 + w.y * 9.0)) * smoothstep(0.25, 0.7, t));
        outCol = mix(outCol, cw, m * alpha);
        // thin ink contour
        float contour = smoothstep(0.0, 0.028, abs(d));
        outCol = mix(outCol, vec3(0.07, 0.065, 0.06), (1.0 - contour) * 0.30 * alpha * m * (1.0 - black));
    }

    // ---------------- legs ----------------
    float h1, h2, h3, h4;
    float dl1 = sdfSeg2(q, vec2(-0.28, -0.02), vec2(-0.92, 0.045), h1) - mix(0.020, 0.010, h1);
    float dl2 = sdfSeg2(q, vec2(-0.28, -0.045), vec2(-0.88, -0.075), h2) - mix(0.020, 0.010, h2);
    float dl3 = sdfSeg2(q, vec2(-0.92, 0.045), vec2(-1.10, 0.02), h3) - 0.009;
    float dl4 = sdfSeg2(q, vec2(-0.88, -0.075), vec2(-1.06, -0.09), h4) - 0.009;
    float dlegs = min(min(dl1, dl2), min(dl3, dl4));
    float mlegs = 1.0 - smoothstep(-e, e, dlegs);
    outCol = mix(outCol, vec3(0.07, 0.065, 0.06), 0.88 * mlegs * alpha);

    // ---------------- neck & head ----------------
    float hn1, hn2;
    float dn1 = sdfSeg2(q, vec2(0.28, 0.045), vec2(0.66, 0.115), hn1) - mix(0.085, 0.045, hn1);
    float dn2 = sdfSeg2(q, vec2(0.66, 0.115), vec2(1.02, 0.165), hn2) - mix(0.045, 0.038, hn2);
    float dneck = min(dn1, dn2);
    float mneck = 1.0 - smoothstep(-e, e, dneck);
    outCol = mix(outCol, vec3(0.965, 0.94, 0.875), mneck * alpha);
    // black neck stripe on the lower side
    float stripe = 0.016 - abs((q.y - 0.10) - (q.x - 0.3) * 0.145 + 0.018);
    outCol = mix(outCol, vec3(0.05, 0.047, 0.043), smoothstep(0.0, 0.02, stripe) * mneck * alpha * 0.8);

    float dhead = length(q - vec2(1.06, 0.175)) - 0.062;
    float mhead = 1.0 - smoothstep(-e, e, dhead);
    outCol = mix(outCol, vec3(0.965, 0.94, 0.875), mhead * alpha);
    // red crown
    float dcrown = length((q - vec2(1.055, 0.228)) / vec2(0.050, 0.036)) - 1.0;
    float mcrown = 1.0 - smoothstep(-e * 1.2, e * 1.2, dcrown * 0.036);
    outCol = mix(outCol, vec3(0.64, 0.065, 0.038), mcrown * alpha);
    // beak
    float hbk; float dbeak = sdfSeg2(q, vec2(1.10, 0.175), vec2(1.48, 0.135), hbk) - mix(0.032, 0.004, hbk);
    float mbeak = 1.0 - smoothstep(-e, e, dbeak);
    outCol = mix(outCol, vec3(0.06, 0.055, 0.05), mbeak * alpha);

    // ---------------- body ----------------
    float dbody = (length((q - vec2(-0.04, 0.0)) / vec2(0.50, 0.155)) - 1.0) * 0.155;
    float dtail = (length((q - vec2(-0.52, 0.005)) / vec2(0.22, 0.085)) - 1.0) * 0.085;
    float dbodyAll = min(dbody, dtail);
    float mbody = 1.0 - smoothstep(-e, e, dbodyAll);
    vec3 bodyCol = mix(vec3(0.975, 0.95, 0.885), vec3(0.80, 0.77, 0.70), (1.0 - smoothstep(-0.14, 0.02, q.y)) * 0.55);
    outCol = mix(outCol, bodyCol, mbody * alpha);
    // black tail feathers
    float mtail = 1.0 - smoothstep(-e, e, dtail);
    outCol = mix(outCol, vec3(0.045, 0.042, 0.04), mtail * alpha * (1.0 - smoothstep(-0.62, -0.4, q.x)));
    // ink contour around body
    float mcont = (1.0 - smoothstep(0.0, 0.035, abs(dbodyAll))) * (1.0 - mbody);
    outCol = mix(outCol, vec3(0.07, 0.065, 0.06), mcont * 0.30 * alpha);

    // tip of the wing in front of the body for depth (skip - already drawn on top)
    return outCol;
}

vec3 drawCranes(vec3 col, vec2 p, float t, float alpha){
    if(alpha <= 0.001) return col;
    // leader travels from right to left through the valley
    float prog = clamp((t - 2.90) / 2.65, 0.0, 1.0);
    vec2 c0 = vec2(mix(1.10, -1.05, prog), 0.020 + 0.030 * sin(t * 0.8));
    for(int i = 5; i >= 0; i--){
        float fi = float(i);
        vec2 off = vec2(-0.135 * fi - 0.040 * mod(fi, 2.0), 0.075 * sin(fi * 1.7 + 0.6) + 0.016 * fi);
        float sz = 0.060 - 0.004 * fi;
        float ph = t * 5.0 + fi * 1.35;
        vec2 c = c0 + off;
        float a = alpha * (i == 0 ? 1.0 : 0.94);
        if(i == 0){ c = c0; sz = 0.080; }
        if(i == 5){ c = c0 + vec2(-0.98, -0.105); sz = 0.105; ph = t * 4.6 + 0.7; }
        col = drawCrane(col, p, c, sz, ph, a);
    }
    return col;
}

void main(){
    vec2 uv = v_uv;
    vec3 col = paperBase(uv * uRes, uRes, uTime);

    float zoom = uZoom;
    vec2 base = (uv - 0.5) * vec2(ASPECT, 1.0);
    float t = uTime;

    // warm light wash on the paper sky
    {
        vec2 q = base + uPan * 0.15;
        float sky = smoothstep(-0.05, 0.5, q.y);
        col = mix(col, PAPER_HI * 1.015, 0.16 * sky);
        // very pale far-distance wash
        col = mix(col, vec3(0.80, 0.78, 0.74), 0.05 * (1.0 - smoothstep(-0.2, 0.15, q.y)));
    }

    // ---------------- sun (slow parallax) ----------------
    {
        vec2 ps = base / mix(1.0, zoom, 0.35) + uPan * 0.35;
        float r = 0.118 * uSunScale;
        float bleed = fbm(ps * 26.0 + vec2(4.0, 1.0)) - 0.5;
        float d = length(ps - uSunPos) + bleed * 0.016;
        float edge = 0.0045 + 0.003 * fbm(ps * 90.0);
        float disc = 1.0 - smoothstep(r - edge, r + edge, d);
        float m1 = fbm(ps * 48.0 + 3.0);
        float m2 = ridgeNoise((ps - uSunPos) * 22.0 + 5.0);
        vec3 sunCol = mix(CINNABAR_D, CINNABAR, 0.55 + 0.45 * m1);
        sunCol = mix(sunCol, CINNABAR_D * 0.85, smoothstep(0.55, 1.0, m2) * 0.30);   // ink pooling
        sunCol = mix(sunCol, CINNABAR * 1.10, (1.0 - smoothstep(0.38, 0.66, d / r)) * 0.15);
        col = mix(col, sunCol, disc * uSunAmt);
        // wet edge bleed: narrow darker rim + soft halo
        float rim = (1.0 - smoothstep(r - 0.001, r + 0.014, d)) * (1.0 - disc);
        col = mix(col, CINNABAR * 1.05, rim * 0.20 * uSunAmt);
        col = mix(col, CINNABAR * 1.12, (1.0 - smoothstep(r * 0.95, r * 2.4, d)) * 0.045 * uSunAmt * (1.0 - disc));
    }

    float baseY[5]  = float[5](-0.070, -0.130, -0.200, -0.300, -0.430);
    float strength[5] = float[5](0.30, 0.48, 0.70, 0.90, 1.00);
    float falloff[5]  = float[5](1.7, 2.0, 2.4, 3.0, 3.8);
    float par[5]      = float[5](0.16, 0.30, 0.48, 0.74, 1.00);

    for(int i = 0; i < NL; i++){
        float pz = 1.0 / mix(1.0, zoom, par[i]);
        vec2 q = base * pz + uPan * par[i];

        float top = layerTop(q.x, i);
        float slope = (layerTop(q.x + 0.012, i) - layerTop(q.x - 0.012, i)) / 0.024;
        float below = top - q.y;
        float px = 1.0 / uRes.y / zoom;

        // ink bleeding halo above the ridge (wet edge)
        if(i >= 1){
            float haloMask = exp(-max(-below, 0.0) * 70.0) * 0.20 * strength[i];
            float haloN = fbm(q * vec2(22.0, 14.0) + float(i) * 3.1);
            col = mix(col, vec3(0.20, 0.20, 0.205), haloMask * smoothstep(0.20, 0.85, haloN) * uMountAmt);
        }

        float cov = smoothstep(-px * 1.2, px * 1.2, below);
        if(cov > 0.0005){
            float depth = max(below, 0.0);
            float fade = exp(-depth * falloff[i]);
            float cun = fbm6(vec2(q.x * (16.0 + 8.0 * float(i)) + float(i) * 7.0, q.y * (4.0 + 1.4 * float(i)) + float(i) * 11.0));
            float blotch = wetNoise(q * vec2(7.0, 8.0) + float(i) * 5.7 + vec2(0.0, t * 0.006));
            float dry = smoothstep(0.56, 0.84, fbm(q * vec2(40.0, 23.0) + float(i) * 2.3));
            float cunD = smoothstep(0.30, 0.78, cun);
            // pseudo-normal from the silhouette: light comes from the upper right
            float lit = clamp(0.55 + slope * 0.16, 0.0, 1.0);
            float cracks = ridgeNoise(vec2(q.x * 21.0 + float(i) * 3.3, q.y * 3.2 + float(i) * 1.7));
            float crackD = smoothstep(0.48, 0.72, cracks);
            float dens = strength[i] * mix(0.14, 1.0, smoothstep(0.02, 0.34, fade * 1.15)) * (0.38 + 0.62 * cunD) * (0.66 + 0.55 * blotch + 0.28 * crackD) * mix(0.72, 1.22, lit);
            dens += strength[i] * 0.30 * exp(-depth * 55.0);
            dens -= 0.28 * dry * (1.0 - smoothstep(0.0, 0.4, fade) * 0.55);
            dens *= uMountAmt;
            dens = clamp(dens, 0.0, 1.0);
            vec3 inkCol = mix(vec3(0.085, 0.088, 0.093), INK, smoothstep(0.20, 0.85, strength[i]));
            inkCol = mix(inkCol, INK_SOFT, 0.20 * blotch);
            float soak = 0.88 + 0.12 * vnoise(q * 110.0 + 31.0);
            // paper tooth: whites of the dry brush let the original paper show
            col = mix(col, inkCol * soak, dens * cov);
            // ink spatter around crest
            vec2 g = floor(q * vec2(150.0, 150.0));
            float sp = step(0.992, hash21(g + float(i) * 7.0 + 3.0)) * (1.0 - smoothstep(0.0, 0.055, below)) * smoothstep(-0.008, 0.0, below);
            col = mix(col, INK, sp * 0.80 * strength[i] * uMountAmt * cov);
        }

        // cranes in the middle distance
        if(i == 2){
            vec2 cp = base / mix(1.0, zoom, 0.52) + uPan * 0.52 + vec2(uCraneShift, uCraneY);
            col = drawCranes(col, cp, t, uCraneAmt);
        }

        // flowing mist in front of the layer
        if(i >= 2){
            float mistY = baseY[i] + 0.040 + (i == 2 ? 0.075 : 0.0);
            float wav = 0.050 * sin(q.x * 2.4 + float(i) * 1.7 + t * 0.07) + 0.030 * sin(q.x * 5.3 - t * 0.05 + float(i));
            float band = exp(-pow((q.y - mistY - wav) / (0.052 + 0.010 * float(i)), 2.0));
            vec2 mq = vec2(q.x * 2.2 + t * (0.045 + 0.012 * float(i)) + float(i) * 3.7, q.y * 5.8 + t * 0.015 + float(i) * 1.9);
            float n = wetNoise(mq + vec2(0.7 * fbm3(mq * 1.3 + t * 0.02), 0.0));
            float wisps = smoothstep(0.34, 0.80, n);
            float ma = band * wisps * ((0.34 + 0.055 * float(i)) * uMist);
            vec3 mc = MIST * (0.96 + 0.08 * n);
            // keep the mist luminous but let some ink show through the thin parts
            col = mix(col, mc, clamp(ma, 0.0, 0.90));
        }
    }

    // ground / valley mist, sparse and luminous
    {
        float band = 1.0 - smoothstep(-0.38, -0.06, base.y + 0.025 * sin(base.x * 4.0 + t * 0.05));
        float n = wetNoise(vec2(base.x * 2.4 - t * 0.045, base.y * 6.2 + 2.0));
        float a = band * smoothstep(0.32, 0.80, n) * 0.34 * uMist;
        col = mix(col, MIST * 1.02, clamp(a, 0.0, 0.86));
    }

    // paper grain overlay and gentle edge darkening
    col *= 0.99 + 0.012 * fbm(uv * vec2(14.0, 9.0) + 2.0);
    float vig = 1.0 - smoothstep(0.28, 0.98, length((uv - 0.5) * vec2(1.0, 1.1)));
    col *= mix(0.955, 1.0, vig);

    if(uGhost > 0.001){
        vec3 pcol = paperBase(uv * uRes, uRes, t);
        col = mix(col, pcol, uGhost * 0.55);
    }

    fragColor = vec4(col, 1.0);
}
