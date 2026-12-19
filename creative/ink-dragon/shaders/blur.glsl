#version 330 core
in vec2 v_uv;
out vec4 fragColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform vec2 uDir;
void main(){
    // 9-tap gaussian (sigma ~ 2.6)
    const float w0 = 0.227027;
    const float w1 = 0.1945946;
    const float w2 = 0.1216216;
    const float w3 = 0.054054;
    const float w4 = 0.016216;
    vec2 d = uTexel * uDir;
    vec3 c = texture(uTex, v_uv).rgb * w0;
    c += (texture(uTex, v_uv + d).rgb + texture(uTex, v_uv - d).rgb) * w1;
    c += (texture(uTex, v_uv + d * 2.0).rgb + texture(uTex, v_uv - d * 2.0).rgb) * w2;
    c += (texture(uTex, v_uv + d * 3.0).rgb + texture(uTex, v_uv - d * 3.0).rgb) * w3;
    c += (texture(uTex, v_uv + d * 4.0).rgb + texture(uTex, v_uv - d * 4.0).rgb) * w4;
    fragColor = vec4(c, 1.0);
}
