"""Small OpenGL offline rendering engine for 《墨龙》."""
import os, time, math
import numpy as np
import moderngl
from PIL import Image

ROOT = os.path.dirname(os.path.abspath(__file__))
SHADER_DIR = os.path.join(ROOT, "shaders")
ASSET_DIR = os.path.join(ROOT, "assets")

VS_QUAD = """#version 330 core
in vec2 in_pos;
out vec2 v_uv;
void main(){
    v_uv = in_pos * 0.5 + 0.5;
    gl_Position = vec4(in_pos, 0.0, 1.0);
}
"""

VS_DUMMY = """#version 330 core
in vec2 in_pos;
void main(){ gl_Position = vec4(in_pos, 0.0, 1.0); }
"""


def read_text(path):
    with open(path, "r", encoding="utf-8") as f:
        return f.read()


class Pass:
    def __init__(self, ctx, vbo, name, fragment, vertex=VS_QUAD):
        self.name = name
        self.ctx = ctx
        self.prog = ctx.program(vertex_shader=vertex, fragment_shader=fragment)
        self.vao = ctx.simple_vertex_array(self.prog, vbo, "in_pos")


class Target:
    def __init__(self, ctx, name, w, h, comps=4, dtype="f2", depth=False, filter_=moderngl.LINEAR):
        self.name = name
        self.ctx = ctx
        self.w, self.h = w, h
        self.dtype = dtype
        self.comps = comps
        self.tex = ctx.texture((w, h), comps, dtype=dtype)
        self.tex.filter = (filter_, filter_)
        self.tex.repeat_x = False
        self.tex.repeat_y = False
        attach = [self.tex]
        self.depth_rb = None
        self.depth_tex = None
        if depth:
            self.depth_rb = ctx.depth_renderbuffer((w, h))
            attach.append(self.depth_rb)
        self.fbo = ctx.framebuffer(color_attachments=attach, depth_attachment=self.depth_rb)
        self.fbo.use()


class GLEngine:
    def __init__(self):
        self.ctx = moderngl.create_standalone_context(require=330)
        self.ctx.enable(moderngl.NOTHING)
        self.ctx.disable(moderngl.BLEND)
        verts = np.array([-1, -1, 1, -1, -1, 1, 1, 1], dtype="f4")
        self.vbo = self.ctx.buffer(verts.tobytes())
        self.passes = {}
        self.particle_passes = {}
        self.targets = {}
        self.textures = {}
        self.common = read_text(os.path.join(SHADER_DIR, "common.glsl"))

    # ---------- shaders ----------
    def load_pass(self, name, fs_file, vertex=VS_QUAD, with_common=True, fs_text=None):
        if fs_text is None:
            fs_text = read_text(os.path.join(SHADER_DIR, fs_file))
        if with_common:
            # insert common after the #version line
            lines = fs_text.split("\n")
            idx = 0
            for i, l in enumerate(lines):
                if l.strip().startswith("#version"):
                    idx = i + 1
                    break
            fs_text = "\n".join(lines[:idx]) + "\n" + self.common + "\n" + "\n".join(lines[idx:])
        p = Pass(self.ctx, self.vbo, name, fs_text, vertex)
        self.passes[name] = p
        return p

    # ---------- particles ----------
    def load_particle_pass(self, name, n, seed=1234, vert_file="particles.vert", frag_file="particles.frag"):
        rng = np.random.default_rng(seed)
        seeds = rng.random((n, 4), dtype=np.float32)
        vbo = self.ctx.buffer(seeds.tobytes())
        vs = read_text(os.path.join(SHADER_DIR, vert_file))
        fs = read_text(os.path.join(SHADER_DIR, frag_file))
        lines = fs.split("\n")
        idx = 0
        for i, l in enumerate(lines):
            if l.strip().startswith("#version"):
                idx = i + 1
                break
        fs = "\n".join(lines[:idx]) + "\n" + self.common + "\n" + "\n".join(lines[idx:])
        prog = self.ctx.program(vertex_shader=vs, fragment_shader=fs)
        vao = self.ctx.vertex_array(prog, [(vbo, "4f", "in_seed")])
        self.particle_passes[name] = (prog, vao, n)
        return self.particle_passes[name]

    def draw_particles(self, name, target, uniforms, additive=False):
        prog, vao, n = self.particle_passes[name]
        target.fbo.use()
        self.ctx.viewport = (0, 0, target.w, target.h)
        self.ctx.disable(moderngl.DEPTH_TEST)
        self.ctx.disable(moderngl.CULL_FACE)
        self.ctx.enable(moderngl.BLEND)
        self.ctx.blend_func = (moderngl.ONE, moderngl.ONE) if additive else (moderngl.SRC_ALPHA, moderngl.ONE_MINUS_SRC_ALPHA)
        for k, v in (uniforms or {}).items():
            try:
                u = prog[k]
            except KeyError:
                continue
            if isinstance(v, (tuple, list, np.ndarray)):
                u.value = tuple(v) if not isinstance(v, np.ndarray) else v
            elif isinstance(v, bool):
                u.value = int(v)
            else:
                u.value = v
        vao.render(moderngl.POINTS)
        self.ctx.disable(moderngl.BLEND)

    # ---------- targets ----------
    def target(self, name, w, h, comps=4, dtype="f2", depth=False):
        if name in self.targets:
            return self.targets[name]
        t = Target(self.ctx, name, w, h, comps, dtype, depth)
        self.targets[name] = t
        return t

    # ---------- textures ----------
    def texture_from_pil(self, name, img, mipmap=False, repeat=False):
        img = img.convert("RGBA")
        data = np.asarray(img, dtype=np.uint8)
        tex = self.ctx.texture(img.size, 4, data.tobytes())
        tex.filter = (moderngl.LINEAR_MIPMAP_LINEAR, moderngl.LINEAR) if mipmap else (moderngl.LINEAR, moderngl.LINEAR)
        tex.repeat_x = repeat
        tex.repeat_y = repeat
        if mipmap:
            tex.build_mipmaps()
        self.textures[name] = tex
        return tex

    def texture_from_file(self, name, path, mipmap=False, repeat=False):
        return self.texture_from_pil(name, Image.open(path), mipmap=mipmap, repeat=repeat)

    def texture_from_array(self, name, arr):
        h, w = arr.shape[:2]
        comps = 1 if arr.ndim == 2 else arr.shape[2]
        data = np.ascontiguousarray(arr.astype("f4"))
        tex = self.ctx.texture((w, h), comps, data.tobytes(), dtype="f4")
        tex.filter = (moderngl.LINEAR, moderngl.LINEAR)
        tex.repeat_x = False
        tex.repeat_y = False
        self.textures[name] = tex
        return tex

    # ---------- draw ----------
    def draw(self, pass_name, target=None, uniforms=None, textures=None, blend=None, viewport=None):
        p = self.passes[pass_name]
        if target is not None:
            target.fbo.use()
            w, h = target.w, target.h
        else:
            w, h = (viewport if viewport else (self.ctx.viewport[2], self.ctx.viewport[3]))
            self.ctx.viewport = (0, 0, w, h)
        if viewport:
            self.ctx.viewport = (0, 0, viewport[0], viewport[1])
        else:
            self.ctx.viewport = (0, 0, w, h)
        self.ctx.disable(moderngl.DEPTH_TEST)
        self.ctx.disable(moderngl.CULL_FACE)
        if blend is None:
            self.ctx.disable(moderngl.BLEND)
        else:
            self.ctx.enable(moderngl.BLEND)
            self.ctx.blend_func = blend
        if uniforms:
            for k, v in uniforms.items():
                try:
                    u = p.prog[k]
                except KeyError:
                    continue
                if isinstance(v, (tuple, list, np.ndarray)):
                    u.value = tuple(v) if not isinstance(v, np.ndarray) else v
                else:
                    u.value = v
        if textures:
            unit = 0
            for k, tex in textures.items():
                if tex is None:
                    continue
                try:
                    u = p.prog[k]
                except KeyError:
                    continue
                tex.use(location=unit)
                u.value = unit
                unit += 1
        p.vao.render(moderngl.TRIANGLE_STRIP)
        if blend is not None:
            self.ctx.disable(moderngl.BLEND)

    def read(self, target, dtype="f1", comps=3):
        raw = target.fbo.read(components=comps, dtype=dtype)
        arr = np.frombuffer(raw, dtype=np.uint8 if dtype == "f1" else np.float16)
        arr = arr.reshape(target.h, target.w, comps)[::-1]
        return arr

    def save_png(self, target, path, scale_to=None):
        arr = self.read(target, "f1", 3)
        img = Image.fromarray(arr)
        if scale_to is not None:
            img = img.resize(scale_to, Image.LANCZOS)
        img.save(path)
        return img


def ease(t):
    t = min(max(t, 0.0), 1.0)
    return t * t * (3 - 2 * t)


def smooth(a, b, x):
    if b == a:
        return 0.0 if x < a else 1.0
    t = min(max((x - a) / (b - a), 0.0), 1.0)
    return t * t * (3 - 2 * t)


def lerp(a, b, t):
    return a + (b - a) * t
