#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D uScene;
uniform vec2 uCenter;
uniform float uAmount;
uniform float uTaps;

void main(){
    if(uAmount <= 0.0001){
        fragColor = vec4(texture(uScene, v_uv).rgb, 1.0);
        return;
    }
    vec2 dir = v_uv - uCenter;
    vec3 acc = vec3(0.0);
    float wsum = 0.0;
    const int N = 10;
    for(int i = 0; i < N; i++){
        float f = float(i) / float(N - 1);
        float w = 1.0 - 0.55 * f;
        vec2 uv = v_uv - dir * uAmount * f;
        acc += texture(uScene, uv).rgb * w;
        wsum += w;
    }
    fragColor = vec4(acc / wsum, 1.0);
}
