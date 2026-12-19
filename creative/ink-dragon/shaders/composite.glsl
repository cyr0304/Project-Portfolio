#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D uBG;
uniform sampler2D uFG;
uniform sampler2D uFG2;
uniform vec2 uRes;
uniform float uFGMix;
uniform float uFG2Mix;
uniform float uAtmos;
uniform vec3 uAtmosColor;
uniform float uAtmos2;
uniform vec3 uAtmos2Color;
uniform float uInkHalo;
uniform float uEdgeGlow;
uniform vec3 uGlowColor;
uniform float uGlowHalo;

void main(){
    vec3 base = texture(uBG, v_uv).rgb;
    vec4 fg = texture(uFG, v_uv);
    vec4 fg2 = texture(uFG2, v_uv);

    // soft ink-bleed / warm glow halo around the first layer's silhouette
    if((uInkHalo > 0.001 || uEdgeGlow > 0.001 || uGlowHalo > 0.001) && uFGMix > 0.001){
        float halo = 0.0;
        float haloW = 0.0;
        float rs = uRes.y;
        // sample eight directions at two radii (in pixels, scaled with resolution)
        for(int i = 0; i < 8; i++){
            float a = float(i) * 0.785398 + 0.3927;
            vec2 d = vec2(cos(a), sin(a));
            float a1 = texture(uFG, v_uv + d * vec2(1.0 / uRes.x, 1.0 / uRes.y) * 9.0 * rs / 1080.0).a;
            float a2 = texture(uFG, v_uv + d * vec2(1.0 / uRes.x, 1.0 / uRes.y) * 26.0 * rs / 1080.0).a;
            halo += a1 * 0.65 + a2 * 0.35;
            haloW += a1 * 0.85;
        }
        halo = clamp(halo / 8.0, 0.0, 1.0) * (1.0 - fg.a);
        haloW = clamp(haloW / 8.0, 0.0, 1.0) * (1.0 - fg.a);
        base = mix(base, base * vec3(0.46, 0.47, 0.51), halo * uInkHalo * 0.85);
        base += uGlowColor * haloW * uEdgeGlow * 0.22;
        base += uGlowColor * halo * uGlowHalo * 0.10;
    }

    vec3 c1 = mix(fg.rgb, uAtmosColor, uAtmos);
    vec3 c2 = mix(fg2.rgb, uAtmos2Color, uAtmos2);
    float a1 = clamp(fg.a * uFGMix, 0.0, 1.0);
    float a2 = clamp(fg2.a * uFG2Mix, 0.0, 1.0);

    vec3 outc = base;
    outc = mix(outc, c1, a1);
    outc = mix(outc, c2, a2);
    fragColor = vec4(outc, 1.0);
}
