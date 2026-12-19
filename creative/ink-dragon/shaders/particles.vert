#version 330 core
in vec4 in_seed;
uniform int uMode;
uniform float uAnimT;
uniform vec2 uRes;
uniform vec2 uAnchor;      // aspect-corrected screen space (x in +-0.889, y in +-0.5)
uniform vec2 uRingCenter;
uniform float uSpread;
uniform float uAmt;
uniform float uRingR;
uniform float uPointScale;
uniform float uSize;
uniform float uSwirl;
out float vAlpha;
out float vSeed;

mat2 rot2(float a){ float c = cos(a), s = sin(a); return mat2(c, -s, s, c); }

void main(){
    float a = in_seed.x * 6.2831853;
    vec2 dir = vec2(cos(a), sin(a));
    vec2 p = vec2(0.0);
    float alpha = uAmt;
    float tw = 0.55 + 0.45 * sin(uAnimT * (1.2 + in_seed.w * 2.6) + in_seed.x * 37.0);
    if(uMode == 0){
        // ink dust bursting from the droplet and gathering into the landscape
        float e = clamp(uAnimT / 1.35, 0.0, 1.0);
        float r = (0.02 + 0.86 * pow(in_seed.y, 0.62)) * (0.10 + 0.95 * e);
        float sw = e * (0.55 + in_seed.z * 1.35) * uSwirl + in_seed.w * 0.8;
        p = uAnchor + rot2(sw) * dir * r * vec2(1.0, 0.72)
          + vec2(0.0, 0.11 * e * e + 0.030 * sin(uAnimT * 2.0 + in_seed.z * 9.0));
        p += vec2(0.035 * sin(uAnimT * 1.7 + in_seed.y * 17.0), 0.035 * cos(uAnimT * 1.9 + in_seed.x * 13.0)) * e;
        alpha *= smoothstep(0.0, 0.06, uAnimT) * (1.0 - smoothstep(0.95, 1.65, uAnimT));
        alpha *= 0.45 + 0.55 * smoothstep(0.1, 0.8, in_seed.z);
    } else if(uMode == 1){
        // embers and ink dust shed around the dragon
        float r = pow(in_seed.y, 0.62) * uSpread;
        float sw = uAnimT * (0.22 + in_seed.z * 0.65) + in_seed.w * 6.28;
        p = uAnchor + rot2(sw) * dir * r * vec2(1.0, 0.78)
          + vec2(0.055 * sin(uAnimT * 0.9 + in_seed.x * 13.0), -0.030 * uAnimT * in_seed.z + 0.045 * sin(uAnimT * 1.3 + in_seed.w * 9.0));
        alpha *= tw;
    } else if(uMode == 2){
        // radial shock burst
        float k = 1.0 - exp(-uAnimT * (3.0 + in_seed.z * 2.0));
        float r = k * (0.16 + 0.40 * pow(in_seed.y, 0.8)) * uSpread * 2.0;
        float sw = uAnimT * in_seed.w * uSwirl;
        p = uAnchor + rot2(sw) * dir * r * vec2(1.0, 0.74) + vec2(0.0, 0.05 * uAnimT * uAnimT * in_seed.y);
        alpha *= smoothstep(0.0, 0.035, uAnimT) * (1.0 - smoothstep(0.75, 1.75, uAnimT));
    } else if(uMode == 3){
        // dust adrift around the ink ring and calligraphy
        float ang = in_seed.x * 6.2831853 + uAnimT * (0.03 + 0.085 * in_seed.w) * (in_seed.z > 0.5 ? 1.0 : -1.0);
        float rr = uRingR + (in_seed.y - 0.5) * 0.26 + 0.012 * sin(uAnimT * 0.8 + in_seed.z * 10.0);
        p = uRingCenter + vec2(cos(ang), sin(ang)) * rr * vec2(1.0, 0.98)
          + vec2(0.0, 0.020 * sin(uAnimT * 0.5 + in_seed.x * 20.0));
        p += vec2(0.012 * sin(uAnimT * 0.7 + in_seed.y * 20.0), 0.010 * cos(uAnimT * 0.6 + in_seed.x * 15.0));
        alpha *= 0.30 + 0.70 * smoothstep(0.15, 0.75, in_seed.z);
    } else if(uMode == 4){
        // drifting motes in a soft elliptical region (smooth radial falloff, no visible bounds)
        vec2 q4 = (in_seed.xy - 0.5) * 2.0;
        float rr4 = length(q4);
        p = uAnchor + q4 * vec2(0.44, 0.27) * uSpread
          + vec2(sin(uAnimT * 0.35 + in_seed.z * 9.0) * 0.025, -fract(uAnimT * 0.012 * (0.3 + in_seed.w) + in_seed.y) * 0.07 + 0.035);
        alpha *= (0.25 + 0.45 * in_seed.z) * (1.0 - smoothstep(0.55, 1.0, rr4));
    } else if(uMode == 5){
        // strong streaming sparks (act 7 speed fly-by)
        p = uAnchor + vec2((in_seed.x - 0.5) * 1.9, (in_seed.y - 0.5) * 1.1);
        p.y += 0.03 * sin(uAnimT * 4.0 + in_seed.x * 7.0);
        alpha *= (0.5 + 0.5 * tw) * smoothstep(0.2, 0.9, in_seed.z);
    }
    vAlpha = clamp(alpha, 0.0, 1.0);
    vSeed = in_seed.w;
    gl_Position = vec4(p.x * 2.0 / 1.7777778, p.y * 2.0, 0.0, 1.0);
    gl_PointSize = (1.5 + 3.4 * in_seed.z) * uPointScale * uSize;
}
