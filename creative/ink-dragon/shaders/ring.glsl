#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform vec2 uRes;
uniform float uTime;
uniform vec2 uRingCenter;
uniform float uRingR;
uniform float uRingW;
uniform float uRingProg;   // 0..1 sweep angle (clockwise from start)
uniform float uRingAlpha;
uniform float uRingDots;

const float TAU = 6.28318530718;

void main(){
    vec2 q = (v_uv - 0.5) * vec2(ASPECT, 1.0);
    vec2 d = q - uRingCenter;
    float r = length(d) + 1e-5;
    float th = atan(d.y, d.x);

    // hand-drawn wobble and pressure variation
    float wob = 0.0048 * sin(th * 3.0 + 0.7) + 0.0026 * sin(th * 7.0 + 2.1) + 0.0014 * sin(th * 13.0 + 0.3)
              + 0.0009 * sin(th * 23.0 + 1.2);
    float R = uRingR + wob;
    float dr = r - R;
    float w = uRingW * (0.82 + 0.26 * sin(th * 2.0 + 1.1) + 0.14 * sin(th * 5.0 - 0.6) + 0.08 * sin(th * 11.0 + 2.0));

    float angStart = -PI * 0.5 - 0.30;
    float a = mod(angStart - th, TAU);       // clockwise distance along the ring
    float sweep = max(uRingProg, 0.0001) * (TAU + 0.55);
    if(a > sweep + 0.20){
        fragColor = vec4(0.0);
        return;
    }

    // arc envelope: brush touches down softly, lifts off with a tapering tail
    float arc = 1.0 - smoothstep(sweep - 0.035, sweep + 0.02, a);
    float headFade = smoothstep(0.0, 0.10, a);
    float tailFade = smoothstep(0.0, 0.62, sweep - a);
    // natural 收锋: the last part of the stroke thins and dries out
    float tailThin = mix(0.35, 1.0, smoothstep(0.0, 0.55, sweep - a));

    // ragged brush edge with flying-white streaks along the direction of travel
    float edgeN = fbm(vec2(a * R * 22.0 + 3.0, dr * R * 36.0 + 1.0));
    float edgeN2 = fbm(vec2(a * R * 55.0 + 9.0, dr * R * 90.0 + 5.0));
    float edge = abs(dr + 0.12 * w * sin(a * 11.0 + 0.5));
    float body = 1.0 - smoothstep(w * 0.72 * tailThin, w * 1.10 + 0.0015, edge + 0.38 * w * (edgeN - 0.5) * 0.7);
    // pooled ink near the lower edge, slight hollowing in the middle
    float pool = exp(-pow((dr - w * 0.42) / (w * 0.45), 2.0));
    float hollow = exp(-pow((dr + w * 0.18) / (w * 0.42), 2.0));

    // dryness grows towards the tail and in patches
    float region = smoothstep(0.30, 0.78, fbm(vec2(a * R * 7.0 + 1.3, dr * R * 11.0 + 2.2)));
    float dryness = clamp(0.22 + 0.62 * smoothstep(sweep * 0.45, sweep, a) + 0.38 * region, 0.0, 1.0);
    float streak = 0.65 * vnoise(vec2(a * R * 20.0 + 3.0, dr * R * 160.0 + 7.0))
                 + 0.45 * vnoise(vec2(a * R * 46.0 + 1.0, dr * R * 240.0 + 2.0));
    float dry = smoothstep(0.46, 0.74, streak + 0.18 * dryness - 0.10);
    dry *= dryness;
    float crumble = smoothstep(0.58, 0.82, edgeN2 + 0.25 * dryness) * smoothstep(w * 0.15, w * 0.95, edge);

    // dark ink body
    float inkA = body * (0.92 + 0.10 * pool - 0.08 * hollow);
    inkA *= 1.0 - 0.86 * dry;
    inkA *= 1.0 - 0.55 * crumble;
    inkA *= arc * headFade * tailFade;
    inkA *= 0.90 + 0.10 * smoothstep(0.2, 0.8, pool);
    // soft wet halo outside the stroke
    float halo = exp(-max(abs(dr) - w, 0.0) / (w * 0.85)) * 0.16 * (1.0 - smoothstep(sweep - 0.15, sweep, a));
    halo *= (0.55 + 0.45 * fbm(q * 38.0 + 2.0));
    halo *= arc * headFade;

    // ink spatter around the ring
    float dots = 0.0;
    if(uRingDots > 0.001){
        vec2 pg = q * 92.0 + vec2(3.7, 9.1);
        vec2 gi = floor(pg);
        vec2 gf = fract(pg) - 0.5;
        float h = hash21(gi + 17.3);
        vec2 off = (hash22(gi + 31.7) - 0.5) * 0.72;
        float pd = length(gf - off);
        float rad = 0.022 + 0.075 * hash11(h * 91.7);
        float dotm = 1.0 - smoothstep(rad * 0.55, rad, pd);
        vec2 dp = (gi + 0.5 + off) / 92.0;
        float pr = abs(length(dp) - (uRingR + 0.012));
        float dc = step(0.905, h) * smoothstep(0.115, 0.0, pr) * dotm;
        dots = dc * uRingDots;
    }

    float alpha = clamp(max(inkA, halo) + dots, 0.0, 1.0) * uRingAlpha;
    vec3 col = INK * (0.9 + 0.2 * pool) + vec3(0.025, 0.024, 0.022) * dots;
    if(alpha < 0.001){
        fragColor = vec4(0.0);
        return;
    }
    fragColor = vec4(col, alpha);
}
