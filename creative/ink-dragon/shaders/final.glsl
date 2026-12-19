#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform sampler2D uOverlay;
uniform vec2 uRes;
uniform float uExposure;
uniform float uBloomAmt;
uniform float uGrain;
uniform float uVignette;
uniform float uSaturation;
uniform float uTime;
uniform float uOverlayAmt;
uniform float uTonemap;   // 0 = soft linear->srgb, 1 = ACES filmic
uniform vec3 uTint;
uniform float uFlash;

float hash(vec2 p){
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
}
vec3 linearToSrgb(vec3 c){
    return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
vec3 aces(vec3 x){
    return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
void main(){
    vec2 uv = v_uv;
    vec3 col = texture(uScene, uv).rgb;
    if(uBloomAmt > 0.0001){
        col += texture(uBloom, uv).rgb * uBloomAmt;
    }
    if(uOverlayAmt > 0.0001){
        vec4 ov = texture(uOverlay, uv);
        col = mix(col, ov.rgb, ov.a * uOverlayAmt);
    }
    col *= uExposure;
    col *= uTint;
    if(uTonemap > 0.5){
        col = aces(col);
        col = linearToSrgb(col);
    } else {
        col = linearToSrgb(max(col, vec3(0.0)));
    }
    // colour grade: saturation
    float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(vec3(l), col, uSaturation);
    // warm highlights / cool shadows, subtle
    col += vec3(0.012, 0.006, -0.004) * smoothstep(0.55, 1.0, l);
    col += vec3(-0.006, 0.0, 0.008) * (1.0 - smoothstep(0.0, 0.25, l));
    // vignette
    float d = length((uv - 0.5) * vec2(1.0, 1.15));
    col *= mix(1.0, 1.0 - smoothstep(0.28, 0.92, d), uVignette);
    // film grain (animated), stronger in midtones/shadows
    vec2 gp = uv * uRes;
    float g = hash(gp + vec2(uTime * 61.7, uTime * 37.3)) - 0.5;
    float g2 = hash(floor(gp * 0.5) + vec2(uTime * 17.1, 3.3)) - 0.5;
    float grainMask = mix(0.55, 1.0, 1.0 - smoothstep(0.75, 1.0, l));
    col += (g * 0.65 + g2 * 0.35) * uGrain * grainMask;
    col += uFlash * vec3(1.0, 0.92, 0.78);
    col = clamp(col, 0.0, 1.0);
    fragColor = vec4(col, 1.0);
}
