#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D uRing;
uniform sampler2D uTitleInk;
uniform sampler2D uTitleReveal;
uniform sampler2D uSeal;
uniform sampler2D uWipe;
uniform vec2 uRes;
uniform float uTime;
uniform float uRingMix;
uniform float uTitleProg;     // 0..1 stroke-by-stroke reveal
uniform float uTitleAmt;
uniform float uSealT;         // 0..1 stamp animation progress
uniform vec2 uSealCenter;     // uv
uniform float uSealSize;      // uv height
uniform float uSealAngle;
uniform float uPaperWarm;
uniform float uWipeMix;

vec4 over(vec4 top, vec4 bottom){
    float a = top.a + bottom.a * (1.0 - top.a);
    vec3 c = (top.rgb * top.a + bottom.rgb * bottom.a * (1.0 - top.a)) / max(a, 1e-5);
    return vec4(c, a);
}

void main(){
    vec4 outRGBA = vec4(0.0);

    // ---- ink ring ----
    vec4 ring = texture(uRing, v_uv);
    outRGBA = over(vec4(ring.rgb, ring.a * uRingMix), outRGBA);

    // ---- calligraphy ----
    if(uTitleAmt > 0.001 && uTitleProg > 0.0005){
        vec2 tuv = vec2(v_uv.x, 1.0 - v_uv.y);
        vec4 ti = texture(uTitleInk, tuv);
        float order = texture(uTitleReveal, tuv).r;
        float prog = uTitleProg;
        // revealed where order is below the advancing brush front
        float vis = 1.0 - smoothstep(prog - 0.02, prog + 0.045, order);
        // ink bleeding slightly ahead of the brush front
        float front = smoothstep(prog - 0.07, prog - 0.02, order) * (1.0 - smoothstep(prog - 0.02, prog + 0.045, order));
        float a = smoothstep(0.10, 0.55, ti.a * vis) * uTitleAmt;
        vec3 col = vec3(0.0058, 0.0054, 0.0050) * (0.85 + 0.30 * ti.a);
        // small extra wetness at the reveal front
        a = clamp(a + ti.a * front * 0.10 * uTitleAmt, 0.0, 1.0);
        outRGBA = over(vec4(col, a), outRGBA);
    }

    // ---- red seal ----
    if(uSealT > 0.001){
        // stamp impact: slightly enlarged and tilted at first, settling to rest
        float settle = smoothstep(0.0, 0.55, uSealT);
        float scale = 1.0 + 0.20 * (1.0 - settle);
        float ang = uSealAngle + 0.10 * (1.0 - settle);
        vec2 q = (v_uv - uSealCenter) * vec2(uRes.x / uRes.y, 1.0);
        q = rot2(ang) * q;
        vec2 cuv = q / vec2(uSealSize, uSealSize) / scale + 0.5;
        if(cuv.x > 0.001 && cuv.x < 0.999 && cuv.y > 0.001 && cuv.y < 0.999){
            vec4 s = texture(uSeal, vec2(cuv.x, 1.0 - cuv.y));
            float a = s.a * smoothstep(0.0, 0.28, uSealT) * uSealT * 1.6;
            a = clamp(a, 0.0, 1.0);
            // red ink pressed into paper: slightly darker, uneven contact at first
            float contact = 0.80 + 0.20 * settle + 0.08 * fbm(cuv * vec2(9.0, 9.0) + 2.0);
            vec3 scol = s.rgb * contact;
            outRGBA = over(vec4(scol, a), outRGBA);
        }
    }

    // ---- brush wipe transition (topmost) ----
    if(uWipeMix > 0.001){
        vec4 w = texture(uWipe, v_uv);
        outRGBA = over(vec4(w.rgb, w.a * uWipeMix), outRGBA);
    }

    fragColor = outRGBA;
}
