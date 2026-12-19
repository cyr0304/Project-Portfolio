#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform float uPull;       // 0..1 camera pull-back of act two
uniform float uImpact;     // 1.02 seconds

void main(){
    vec2 uv = v_uv;
    vec2 p = (uv - 0.5) * vec2(ASPECT, 1.0);
    float t = uTime;
    float ti = uImpact;
    float wy = -0.075;
    vec3 col = paperBase(uv * uRes, uRes, t);

    // ---------------- calm water plane ----------------
    float wm = 1.0 - smoothstep(wy - 0.012, wy + 0.018, p.y);
    col = mix(col, col * vec3(0.955, 0.962, 0.972), wm * 0.55);
    // far bank glimmer just under the horizon
    float bank = exp(-abs(p.y - wy + 0.010) * 70.0);
    col = mix(col, PAPER_HI * 1.01, bank * 0.20);
    // slow water shimmer lines
    {
        vec2 wq = vec2(p.x * 4.0 + t * 0.03, p.y * 100.0 + 0.25 * sin(p.x * 8.0 + t * 0.3));
        float hl = smoothstep(0.62, 0.94, vnoise(wq)) * wm;
        col = mix(col, PAPER_HI * 0.985, hl * 0.10);
        float hl2 = smoothstep(0.70, 0.95, vnoise(wq * vec2(2.1, 0.7) + 5.0)) * wm;
        col = mix(col, col * 0.94, hl2 * 0.25);
    }

    float tau = t - ti;

    // ---------------- ripples ring out from the impact ----------------
    if(tau > 0.0){
        vec2 q = p - vec2(0.0, wy);
        float r = length(vec2(q.x, q.y / 0.34));
        float fadeT = exp(-tau * 0.42);
        float ripples = 0.0;
        for(int k = 0; k < 5; k++){
            float fk = float(k);
            float rk = 0.52 * tau - fk * 0.115 + 0.012;
            if(rk > 0.005){
                float wdt = 0.010 + 0.022 * tau + fk * 0.004;
                float ring = exp(-pow((r - rk) / wdt, 2.0));
                float ang = atan(q.y / 0.34, q.x);
                float brk = smoothstep(0.25, 0.80, fbm(vec2(ang * 2.8 + fk * 1.3, r * 9.0 - tau * 0.6)));
                float amp = (0.60 - 0.06 * fk) * exp(-fk * 0.30);
                ripples += ring * (0.45 + 0.55 * brk) * amp;
            }
        }
        // only on the water side plus a faint reflection just above the waterline
        float side = (1.0 - smoothstep(wy - 0.010, wy + 0.012, p.y)) + 0.30 * exp(-max(p.y - wy, 0.0) * 26.0) * step(wy, p.y);
        ripples *= fadeT * side;
        col = mix(col, PAPER_HI * 1.02, clamp(ripples * 0.75, 0.0, 0.7));
        col = mix(col, vec3(0.06, 0.06, 0.065), clamp(ripples * 0.70, 0.0, 0.55));
    }

    // ---------------- ink diffusion (act two) ----------------
    float tInk = max(tau - 0.015, 0.0);
    if(tInk > 0.0){
        float sc = mix(1.0, 0.36, uPull);
        vec2 C = vec2(0.0, wy);
        vec2 q = (p - C) / sc;
        float r = length(q) + 1e-4;
        float sw = 1.15 * sin(tInk * 1.15 - r * 2.2) * exp(-r * 0.72) + 0.85 * tInk * exp(-r * 1.35);
        vec2 qr = rot2(sw) * q;
        vec2 nq = qr * vec2(3.7, 3.3) + vec2(0.0, -tInk * 0.20);
        vec2 warp = vec2(fbm(nq * 1.25 + 4.1 + tInk * 0.10), fbm(nq * 1.25 + 9.7 - tInk * 0.08));
        nq += warp * 1.55;
        float f = fbm(nq * 1.75 + vec2(3.0, 1.0));
        float rid = ridgeNoise(nq * 2.15 + warp * 1.0 + 7.0);
        float Rq = 0.045 + 0.42 * sqrt(tInk) + 0.26 * tInk;
        float edgeN = r + 0.24 * (f - 0.5) + 0.10 * (rid - 0.5) - 0.13 * sin(sw * 2.0);
        float inside = 1.0 - smoothstep(Rq - 0.22, Rq + 0.16, edgeN);
        // dense wet ink core, broken up by fluid turbulence
        float solid = smoothstep(0.47, 0.68, f + 0.24 * (rid - 0.5) + 0.20 * inside);
        float core = smoothstep(Rq * 1.05, Rq * 0.22, edgeN);
        float dens = inside * solid * (0.62 + 0.38 * core);
        // long filaments bleeding outwards into the water
        float fil = smoothstep(0.80, 0.93, rid + 0.25 * (f - 0.5));
        float filMask = smoothstep(Rq + 0.55, Rq - 0.10, edgeN) * (1.0 - smoothstep(Rq - 0.55, Rq - 0.18, edgeN) * inside);
        float tendrils = fil * filMask * 0.75;
        // very pale wash around the cloud
        float wash = smoothstep(Rq + 0.70, Rq - 0.15, edgeN) * (0.25 + 0.35 * f);
        col = mix(col, vec3(0.24, 0.245, 0.25), clamp(wash, 0.0, 0.55) * 0.35);
        col = mix(col, vec3(0.045, 0.045, 0.05), clamp(tendrils, 0.0, 0.75));
        float inkA = clamp(dens * 1.12, 0.0, 1.0);
        vec3 inkCol = mix(vec3(0.010, 0.010, 0.011), vec3(0.030, 0.031, 0.034), smoothstep(0.5, 0.9, f));
        col = mix(col, inkCol, inkA * 0.97);
        // wet inner highlights / dry holes
        float dry = smoothstep(0.66, 0.86, fbm(nq * 4.2 + 13.0)) * inside;
        col = mix(col, col * 0.72 + inkCol * 0.28, dry * 0.25 * inkA);

        // dispersed micro droplets around the blossom
        vec2 pg = q * 34.0;
        vec2 gi = floor(pg);
        float h = hash21(gi + 3.1);
        vec2 off = (hash22(gi + 9.2) - 0.5) * 0.7;
        float pd = length(fract(pg) - 0.5 - off);
        float dots = (1.0 - smoothstep(0.05, 0.17, pd)) * step(0.984, h);
        float dotMask = smoothstep(Rq + 0.80, Rq + 0.15, edgeN) * (1.0 - smoothstep(Rq - 0.12, Rq - 0.45, edgeN));
        col = mix(col, INK, clamp(dots * dotMask * 0.9, 0.0, 0.85));
    }

    // ---------------- falling ink drop ----------------
    if(t > 0.08 && tau < 0.0){
        float u = clamp((t - 0.10) / (ti - 0.10), 0.0, 1.0);
        float yy = mix(0.70, wy + 0.040, pow(u, 1.6));
        float rx = 0.058 / (0.86 + 0.24 * u);
        float ry = 0.058 * (0.88 + 1.20 * pow(u, 1.8));
        vec2 c = vec2(0.0, yy);
        // trailing neck (teardrop shape)
        float neck = length((p - vec2(0.0, yy + ry * 1.05)) / vec2(rx * 0.55, ry * 0.75));
        vec2 qd = (p - c) / vec2(rx, ry);
        float dd = min(length(qd), neck);
        float edge = 0.0;
        if(dd < 1.06){
            edge = 1.0 - smoothstep(0.93, 1.04, dd);
            vec3 dropCol = vec3(0.012, 0.012, 0.013);
            // paper-white soft highlight on the upper left
            float hl = 1.0 - smoothstep(0.0, 0.60, length((qd - vec2(-0.30, 0.36)) / vec2(0.26, 0.30)));
            // warm / golden reflection crescent on the lower right
            float gr = smoothstep(0.58, 0.86, dd) * (1.0 - smoothstep(0.90, 1.02, dd)) * smoothstep(0.15, -0.55, qd.y) * smoothstep(-0.2, 0.5, qd.x);
            dropCol += PAPER_HI * hl * 0.80 + GOLD * gr * 0.55;
            // faint ink bleed halo around the drop
            float halo = (1.0 - smoothstep(1.0, 1.32, dd)) * 0.10;
            col = mix(col, col * 0.70, halo);
            col = mix(col, dropCol, edge);
        }
    }

    // ---------------- crown splash & droplets ----------------
    if(tau > 0.0 && tau < 0.46){
        vec2 q = p - vec2(0.0, wy);
        float u = clamp(tau / 0.32, 0.0, 1.0);
        float env = sin(PI * u) * (1.0 - smoothstep(0.80, 1.0, u));

        // central rebound jet
            float jetH = 0.40 * sin(PI * clamp(tau / 0.30, 0.0, 1.0));
        if(jetH > 0.002){
            vec2 jc = vec2(0.0, wy + jetH * 0.55 + 0.02);
            float jd = length((p - jc) / vec2(0.022 + 0.016 * (1.0 - u), jetH * 0.62 + 0.006));
            float ja = (1.0 - smoothstep(0.72, 1.02, jd)) * (0.85 - 0.35 * u);
            float jj = jd < 1.05 ? 1.0 : 0.0;
            vec3 jcol = vec3(0.016, 0.016, 0.018) + GOLD * 0.25 * smoothstep(-0.2, 0.7, (p.y - jc.y) / max(jetH, 0.01)) * (1.0 - smoothstep(0.5, 0.95, jd));
            col = mix(col, jcol, ja * jj);
        }

        // crown wall: an expanding elliptical sheet with a ragged rim
        float rx = 0.055 + 0.62 * tau;
        float ry = 0.028 + 0.190 * tau;
        float ch = 0.12 * env + 0.01;
        vec2 cr = vec2(q.x / rx, (q.y - ry * 0.4 - 0.02) / ry);
        float er = length(cr);
        float rimBand = 1.0 - smoothstep(0.0, 0.20, abs(er - 1.0));
        float front = smoothstep(-1.1, -0.2, cr.y);   // front edge of the crown sheet is more visible
        float crownA = rimBand * front * (0.60 * (1.0 - u)) + 0.18 * (1.0 - u) * (1.0 - smoothstep(0.2, 0.95, er)) * smoothstep(0.5, 1.0, er);
        crownA *= smoothstep(0.0, 0.05, tau);
        col = mix(col, vec3(0.018, 0.018, 0.02) + GOLD * 0.30 * smoothstep(0.80, 1.0, er) * rimBand, clamp(crownA, 0.0, 0.9));

        // flying droplets
        for(int i = 0; i < 18; i++){
            float fi = float(i);
            float h1 = hash11(fi * 3.7 + 1.0);
            float h2 = hash11(fi * 7.1 + 2.0);
            float ang = (fi / 18.0) * 6.2831853 + h1 * 0.30;
            float sp = 1.0 + 1.4 * h2;
            float tt = max(tau - 0.015 * h1, 0.0);
            vec2 pos = vec2(0.0, wy + 0.015);
            pos.x += cos(ang) * sp * tt * (0.75 + 0.35 * h1);
            pos.y += (0.35 + 0.75 * abs(sin(ang)) + 0.25 * h2) * tt * 1.35 - 2.9 * tt * tt;
            float rad = (0.008 + 0.011 * h1) * (1.0 - 0.25 * clamp(tt / 0.35, 0.0, 1.0));
            float dd = length((p - pos) / vec2(rad, rad * 1.15));
            float dm = 1.0 - smoothstep(0.80, 1.05, dd);
            dm *= (0.95 - 0.4 * clamp(tt / 0.35, 0.0, 1.0));
            vec3 dcol = INK + PAPER_HI * 0.35 * (1.0 - smoothstep(0.0, 0.55, length((p - pos) / rad - vec2(-0.3, 0.35))));
            col = mix(col, dcol, dm);
        }
    }

    // paper grain and soft vignette consistent with the landscape act
    col *= 0.99 + 0.012 * fbm(uv * vec2(14.0, 9.0) + 2.0);
    float vig = 1.0 - smoothstep(0.28, 0.98, length((uv - 0.5) * vec2(1.0, 1.1)));
    col *= mix(0.955, 1.0, vig);

    fragColor = vec4(col, 1.0);
}
