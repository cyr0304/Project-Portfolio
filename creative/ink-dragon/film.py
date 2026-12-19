"""《墨龙》 main film renderer. All visuals are procedural (GLSL + procedural textures)."""
import os, sys, math, time
import numpy as np
import moderngl
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import GLEngine, ROOT, smooth, lerp, ease

PI = math.pi
TAU = 2 * PI
DUR = 20.0
FPS = 60

T_IMPACT = 1.02
T_ACT3 = 3.0
T_ACT4 = 4.8
T_ACT5 = 7.7
T_ACT6 = 9.2
T_ACT7 = 12.3
T_ACT8 = 13.8
T_ACT9 = 16.9
T_FREEZE = 18.50

CIRCLE_R = 30.0 / TAU
RING_CENTER = (0.0, -0.005)
RING_R = 0.312
RING_W = 0.031
TITLE_TOP_START = 17.05
TITLE_TOP_END = 18.28


def clamp(x, a=0.0, b=1.0):
    return max(a, min(b, x))


def ss(a, b, x):
    return smooth(a, b, x)


def lerp3(a, b, u):
    return tuple(a[i] + (b[i] - a[i]) * u for i in range(len(a)))


def keyed(t, keys, smoother=True):
    """Piecewise smooth interpolation of tuple keyframes [(t, tuple), ...]."""
    if t <= keys[0][0]:
        return np.array(keys[0][1], dtype=float)
    for (t0, v0), (t1, v1) in zip(keys, keys[1:]):
        if t <= t1:
            u = (t - t0) / (t1 - t0)
            if smoother:
                u = u * u * (3 - 2 * u)
            return np.array(v0, dtype=float) * (1 - u) + np.array(v1, dtype=float) * u
    return np.array(keys[-1][1], dtype=float)


def body_center(s, t, amp=1.0, circle=0.0, Rc=CIRCLE_R):
    w = ss(0.15, 7.0, s)
    a = 0.55 * amp * (0.50 + 0.50 * math.exp(-s * 0.018))
    y = a * math.sin(s * 0.56 - t * 2.15) * w
    z = 0.42 * amp * math.sin(s * 0.37 - t * 1.45 + 0.9) * w
    y += 0.20 * amp * math.sin(s * 0.21 + 0.4) * w
    z += 0.10 * amp * math.sin(s * 0.19 - t * 0.7) * w
    pn = np.array([-s, y + 0.03, z])
    phi = s / Rc
    pc = np.array([Rc * math.sin(phi), -Rc + Rc * math.cos(phi), 0.10 * math.sin(phi * 3.0 - t * 1.8) * circle])
    return pn * (1 - circle) + pc * circle


def body_radius(s):
    neck = 0.35 + 0.17 * ss(0.0, 3.0, s)
    thick = 0.53 + 0.10 * ss(2.0, 9.0, s)
    r = neck + (thick - neck) * ss(0.8, 4.0, s)
    r *= 1.0 - 0.93 * ss(10.0, 29.0, s)
    r += 0.035 * ss(25.0, 30.0, s)
    return r


def body_up(s, t):
    T = body_center(s + 0.2, t) - body_center(s - 0.2, t)
    T = T / np.linalg.norm(T)
    U = np.array([0.0, 1.0, 0.0]) - T * T[1]
    return U / np.linalg.norm(U)


def norm(v):
    v = np.array(v, dtype=float)
    return v / (np.linalg.norm(v) + 1e-9)


def wipe_state(t):
    """Brush wipe transition around the end of act seven."""
    if t < 13.56 or t > 14.26:
        return -10.0, 0.0
    if t < 13.80:
        u = ss(13.58, 13.80, t)
        front = lerp(-0.55, 1.28, u)
    else:
        u = ss(13.80, 14.24, t)
        front = lerp(1.28, 4.1, u)
    width = 2.45
    amt = 1.0
    if front > 3.9:
        amt = 0.0
    return front, amt


class Film:
    def __init__(self, W, H, log=True):
        self.W, self.H = W, H
        self.g = GLEngine()
        self.log = log
        t0 = time.time()
        g = self.g
        for name, f in [("landscape", "landscape.glsl"), ("water", "water.glsl"), ("clouds", "clouds.glsl"),
                        ("dragon", "dragon.glsl"), ("ring", "ring.glsl"), ("composite", "composite.glsl"),
                        ("blend", "blend.glsl"), ("brushwipe", "brushwipe.glsl"), ("overlay2d", "overlay2d.glsl"),
                        ("bright", "bright.glsl"), ("blur", "blur.glsl"), ("final", "final.glsl"),
                        ("radial_blur", "radial_blur.glsl"), ("glints", "glints.glsl")]:
            g.load_pass(name, f)
        g.load_particle_pass("ink", 150000, seed=11)
        g.load_particle_pass("gold", 100000, seed=22)
        g.load_particle_pass("dust", 70000, seed=33)

        # textures
        g.texture_from_file("title_ink", os.path.join(ROOT, "assets", "title_ink.png"))
        g.texture_from_file("title_reveal", os.path.join(ROOT, "assets", "title_reveal.png"))
        g.texture_from_file("seal", os.path.join(ROOT, "assets", "seal.png"))

        full = (W, H)
        self.water = g.target("water", W, H, 4, "f2")
        self.land = g.target("land", W, H, 4, "f2")
        self.land2 = g.target("land2", W, H, 4, "f2")
        self.bg = g.target("bg", W, H, 4, "f2")
        self.fg = g.target("fg", W, H, 4, "f2")
        self.cloud = g.target("cloud", W, H, 4, "f2")
        self.cloud2 = g.target("cloud2", W, H, 4, "f2")
        self.comp = g.target("comp", W, H, 4, "f2")
        self.comp2 = g.target("comp2", W, H, 4, "f2")
        self.scene = g.target("scene", W, H, 4, "f2")
        self.ring = g.target("ring", W, H, 4, "f2")
        self.overlay = g.target("overlay", W, H, 4, "f2")
        self.wipe = g.target("wipe", W, H, 4, "f2")
        self.radial = g.target("radial", W, H, 4, "f2")
        qw, qh = max(W // 4, 8), max(H // 4, 8)
        self.bloomA = g.target("bloomA", qw, qh, 4, "f2")
        self.bloomB = g.target("bloomB", qw, qh, 4, "f2")
        self.final = g.target("final", W, H, 4, "f1")
        if log:
            print(f"[film] init {W}x{H} in {time.time() - t0:.1f}s", flush=True)

    # ------------------------------------------------------------------ helpers
    def draw_landscape(self, target, t, zoom=1.0, pan=(0.0, 0.0), sunpos=(0.56, 0.285), sunamt=1.0,
                       cranet=4.0, craney=0.0, craneamt=0.0, mist=1.0, mount=1.0, ghost=0.0, sunscale=1.0):
        self.g.draw("landscape", target, dict(
            uRes=(self.W, self.H), uTime=t, uZoom=zoom, uPan=pan, uSunPos=sunpos, uSunAmt=sunamt,
            uCraneShift=0.0, uCraneT=cranet, uCraneY=craney, uCraneAmt=craneamt, uMist=mist,
            uMountAmt=mount, uGhost=ghost, uSunScale=sunscale))

    def draw_water(self, target, t):
        pull = ss(1.25, 2.95, t)
        self.g.draw("water", target, dict(uRes=(self.W, self.H), uTime=t, uPull=pull, uImpact=T_IMPACT))

    def draw_cloud(self, target, t, density=1.0, coverage=0.35, soft=0.24, scale=2.2, speed=1.5, dr=(-1.0, 0.15),
                   seed=0.0, env=(0.0, 0.0), warm=0.6, contrast=0.5, shadow=(0.56, 0.57, 0.60),
                   light=(1.02, 0.985, 0.90), burst=0.0, burst_center=(0.0, 0.0), burst_radius=0.3, streak=0.0):
        self.g.draw("clouds", target, dict(
            uRes=(self.W, self.H), uTime=t, uDensity=density, uCoverage=coverage, uSoft=soft, uScale=scale,
            uSpeed=speed, uDir=dr, uSeed=seed, uEnv=env, uWarm=warm, uContrast=contrast,
            uShadow=shadow, uLight=light, uBurst=burst, uBurstCenter=burst_center, uBurstRadius=burst_radius,
            uStreak=streak))

    def composite(self, target, bg, fg, fg2=None, fg_mix=1.0, fg2_mix=1.0, atmos=0.0, atmos_color=(0.9, 0.86, 0.78),
                  atmos2=0.0, atmos2_color=(0.9, 0.86, 0.78), halo=0.0, glow=0.0, glow_color=(0.6, 0.36, 0.09), glow_halo=0.0):
        if fg2 is None:
            fg2 = fg
            fg2_mix = 0.0
        self.g.draw("composite", target, dict(
            uRes=(self.W, self.H), uFGMix=fg_mix, uFG2Mix=fg2_mix, uAtmos=atmos, uAtmosColor=atmos_color,
            uAtmos2=atmos2, uAtmos2Color=atmos2_color, uInkHalo=halo, uEdgeGlow=glow,
            uGlowColor=glow_color, uGlowHalo=glow_halo),
            {"uBG": bg.tex, "uFG": fg.tex, "uFG2": fg2.tex})

    def dragon_uniforms(self, t, cam, **kw):
        pos, tgt, fov = cam[0:3], cam[3:6], cam[6]
        d = dict(
            uRes=(self.W, self.H), uTime=t, uCamPos=tuple(pos), uCamTarget=tuple(tgt), uCamUp=(0.0, 1.0, 0.0),
            uFov=math.radians(fov), uJaw=0.0, uEyes=0.8, uEmerge=1.0, uRoar=0.0, uShimmer=1.0,
            uGoldAmt=1.0, uWhiskerAmt=1.0, uBodyAmp=1.0, uGap=0.0, uExposureD=1.0,
            uModelPivot=(0.0, 0.0, 0.0), uModelPos=(0.0, 0.0, 0.0), uModelRotZ=0.0, uCircle=0.0, uCircleR=CIRCLE_R,
        )
        d.update(kw)
        return d

    def draw_dragon(self, t, cam, **kw):
        u = self.dragon_uniforms(t, cam, **kw)
        self.g.draw("dragon", self.fg, u)
        return self.fg

    def particles(self, target, t, mode, animt, anchor=(0.0, 0.0), spread=0.8, amt=1.0, swirl=1.0, kind="gold",
                  add=True, size=1.0, opacity=0.8, colors=None, ringc=RING_CENTER, ringr=RING_R, count="default"):
        px = self.H / 1080.0
        if kind == "ink":
            ca, cb = colors if colors else ((0.025, 0.025, 0.03), (0.09, 0.09, 0.10))
            add = False
        elif kind == "gold":
            ca, cb = colors if colors else ((0.85, 0.50, 0.14), (1.0, 0.78, 0.36))
            add = True
        else:  # broken / white ink dust
            ca, cb = colors if colors else ((0.35, 0.34, 0.32), (0.75, 0.72, 0.66))
            add = False
        u = dict(uMode=int(mode), uAnimT=float(animt), uRes=(self.W, self.H), uAnchor=(float(anchor[0]), float(anchor[1])),
                 uRingCenter=(float(ringc[0]), float(ringc[1])), uSpread=float(spread), uAmt=float(amt),
                 uRingR=float(ringr), uPointScale=float(px), uSize=float(size), uSwirl=float(swirl),
                 uColorA=ca, uColorB=cb, uOpacity=float(opacity), uAdditive=1.0 if add else 0.0)
        self.g.draw_particles("ink" if kind == "ink" else ("dust" if kind == "dust" else "gold"), target, u, additive=add)

    # ------------------------------------------------------------------ shared scene pieces
    def act3_params(self, t):
        zoom = lerp(1.0, 1.075, ss(3.0, 4.8, t))
        pan = (lerp(0.0, -0.012, ss(3.0, 4.8, t)), lerp(0.0, 0.004, ss(3.0, 4.8, t)))
        craneamt = ss(2.92, 3.04, t) * (1.0 - ss(4.65, 5.08, t))
        return dict(zoom=zoom, pan=pan, sunpos=(0.56, 0.285), sunamt=1.0, cranet=t, craneamt=craneamt,
                    mist=1.0, mount=1.0, ghost=0.0)

    def render_intro(self, t):
        g = self.g
        self.draw_water(self.water, t)
        # landscape pre-roll for the wet dissolve into act three
        if t >= 2.20:
            lp = self.act3_params(t)
            self.draw_landscape(self.land, t, **lp)
            mix = ss(2.28, 3.04, t)
            # ease the transition mask
            g.draw("blend", self.bg, dict(uRes=(self.W, self.H), uMix=mix, uCenter=(0.0, -0.04), uFeather=0.16,
                                          uNoise=0.32, uTime=t),
                   {"uA": self.water.tex, "uB": self.land.tex})
        else:
            g.ctx.copy_framebuffer(self.bg.fbo, self.water.fbo) if False else None
            # simple copy pass through blend with mix=0
            g.draw("blend", self.bg, dict(uRes=(self.W, self.H), uMix=0.0, uCenter=(0.0, -0.04), uFeather=0.16,
                                          uNoise=0.32, uTime=t),
                   {"uA": self.water.tex, "uB": self.water.tex})
        # ink dust particles burst from the drop
        if t > T_IMPACT:
            dt = t - T_IMPACT
            if dt < 1.70:
                self.particles(self.bg, t, 0, dt, anchor=(0.0, -0.075), spread=0.9, amt=0.55, swirl=1.1,
                               kind="ink", size=0.9, opacity=0.45)
                self.particles(self.bg, t, 0, dt, anchor=(0.0, -0.075), spread=0.95, amt=0.30, swirl=1.35,
                               kind="gold", size=0.8, opacity=0.5)
        # soft ink halo / wash around the transitioning mountains
        if 2.25 < t < 3.2:
            self.particles(self.bg, t, 4, t, anchor=(0.0, 0.0), spread=1.2, amt=0.16, kind="ink", size=0.7, opacity=0.25)
        return self.bg, 1.0, None

    def render_act3(self, t):
        lp = self.act3_params(t)
        self.draw_landscape(self.bg, t, **lp)
        # a few slow drifting ink/gold motes for depth
        if 3.0 < t < 4.8:
            self.particles(self.bg, t, 4, t, anchor=(0.0, 0.05), spread=1.25, amt=0.16, kind="gold", size=0.65, opacity=0.35)
        return self.bg, 1.0, None

    # ------------------------------------------------------------------ act four
    def dragon4(self, t):
        cam = keyed(t, [
            (4.80, (4.9, -1.9, 9.8, -0.3, 1.2, 0.0, 36.0)),
            (5.55, (4.2, 0.5, 16.2, -2.6, 0.9, 0.0, 35.0)),
            (6.55, (2.0, 2.4, 24.6, -5.4, 0.4, 0.0, 34.0)),
            (7.70, (0.0, 2.8, 30.2, -8.8, 0.2, 0.0, 33.0)),
        ])
        yoff = -3.0 * (1.0 - ss(4.80, 5.65, t))
        xoff = lerp(0.6, 0.0, ss(4.80, 5.65, t))
        emerge = 0.03 + 0.97 * ss(4.85, 7.25, t)
        jaw = 0.18 * ss(5.15, 5.6, t) * (1.0 - ss(5.9, 6.3, t)) + 0.05
        eyes = 0.70 + 0.30 * ss(4.9, 5.8, t)
        roar = 0.25 * ss(5.2, 5.6, t) * (1.0 - ss(5.9, 6.4, t))
        return self.draw_dragon(t, cam, uJaw=jaw, uEyes=eyes, uEmerge=emerge, uRoar=roar, uShimmer=1.2,
                                uGoldAmt=1.05, uWhiskerAmt=1.0, uBodyAmp=1.0,
                                uModelPos=(xoff, yoff, 0.0), uModelPivot=(0.0, 0.0, 0.0), uModelRotZ=0.0,
                                uCircle=0.0)

    def act4_cloud_params(self, t):
        den = 0.95 * ss(4.80, 5.05, t) * (1.0 - ss(5.55, 6.55, t))
        return dict(density=den, coverage=0.33, soft=0.26, scale=2.0, speed=0.9, dr=(1.0, 0.06), seed=1.7,
                    env=(-0.42, 0.26), warm=0.5, contrast=0.45, shadow=(0.56, 0.57, 0.62),
                    light=(1.02, 0.985, 0.90))

    def render_act4(self, t):
        g = self.g
        zoom = lerp(1.075, 1.02, ss(4.8, 7.7, t))
        pan = (lerp(-0.012, -0.015, ss(4.8, 7.7, t)), lerp(0.004, 0.012, ss(4.8, 7.7, t)))
        craneamt = 1.0 - ss(4.65, 5.08, t)
        self.draw_landscape(self.bg, t, zoom=zoom, pan=pan, sunpos=(0.56, 0.285), sunamt=0.95, cranet=t,
                            craneamt=craneamt, mist=1.0, mount=1.0, ghost=0.0)
        self.dragon4(t)
        cp = self.act4_cloud_params(t)
        self.draw_cloud(self.cloud, t, **cp)
        self.composite(self.comp, self.bg, self.fg, self.cloud, fg_mix=1.0, fg2_mix=1.0, halo=0.55, glow=0.35,
                       glow_color=(0.55, 0.33, 0.08))
        # wandering embers and ink dust
        dt = t - 4.8
        amt = ss(5.0, 5.8, t)
        self.particles(self.comp, t, 1, t, anchor=(0.12, 0.02), spread=1.05, amt=0.55 * amt, swirl=1.0,
                       kind="gold", size=0.85, opacity=0.7)
        self.particles(self.comp, t, 1, t, anchor=(0.02, 0.0), spread=1.15, amt=0.35 * amt, swirl=0.7,
                       kind="ink", size=1.0, opacity=0.5)
        return self.comp, 1.0, None

    # ------------------------------------------------------------------ act six base (also used by act five)
    def act6_base(self, t):
        """Background + dragon for the frontal approach, raw (no atmospheric overlays)."""
        g = self.g
        cam = keyed(t, [
            (8.20, (24.0, 2.30, 6.3, 0.80, 0.70, 0.0, 34.0)),
            (9.20, (22.3, 2.05, 5.7, 0.80, 0.68, 0.0, 34.0)),
            (10.20, (14.8, 1.40, 4.05, 0.82, 0.56, 0.0, 35.0)),
            (11.00, (9.9, 0.66, 2.85, 0.88, 0.40, 0.0, 36.0)),
            (11.50, (6.9, 0.34, 1.80, 0.94, 0.31, 0.0, 36.0)),
            (12.00, (5.35, 0.27, 1.33, 1.00, 0.29, 0.0, 35.0)),
            (12.30, (4.55, 0.25, 1.08, 1.06, 0.27, 0.0, 35.0)),
        ])
        zoom = lerp(1.10, 1.17, ss(9.2, 12.3, t))
        pan = (0.0, 0.045)
        self.draw_landscape(self.land, t, zoom=zoom, pan=pan, sunpos=(0.25, 0.185), sunamt=1.0, cranet=t,
                            craneamt=0.0, mist=0.75, mount=0.92, ghost=0.0)
        jaw = ss(10.85, 11.45, t) * (1.0 - 0.15 * ss(12.1, 12.3, t))
        eyes = 0.22 + 0.78 * ss(9.25, 11.15, t)
        roar = ss(11.25, 11.55, t)
        bob = 0.05 * math.sin((t - 9.2) * 0.9)
        tilt = 0.10 * ss(10.85, 11.45, t) - 0.025 * ss(11.9, 12.3, t)
        self.draw_dragon(t, cam, uJaw=jaw, uEyes=eyes, uEmerge=1.0, uRoar=roar, uShimmer=1.35,
                         uGoldAmt=1.08, uBodyAmp=1.0, uModelPos=(0.0, bob, 0.0), uModelRotZ=tilt, uCircle=0.0)
        return cam, jaw, eyes, roar

    def act6_cloud_params(self, t):
        # wispy cloud veil that clears as the dragon approaches; re-forms behind the roar
        den = 0.86 * (1.0 - ss(9.35, 10.55, t)) + 0.0
        cov = lerp(0.36, 0.47, ss(9.3, 10.8, t))
        burst = ss(11.35, 11.55, t) * (1.0 - ss(11.9, 12.25, t))
        brad = 0.10 + 0.55 * ss(11.35, 12.25, t)
        return dict(density=den, coverage=cov, soft=0.26, scale=2.15, speed=0.9, dr=(-1.0, 0.10), seed=4.2,
                    warm=0.6, contrast=0.45, shadow=(0.55, 0.56, 0.60), light=(1.02, 0.985, 0.90),
                    burst=burst, burst_center=(0.0, 0.0), burst_radius=brad, streak=0.0)

    def render_act5(self, t):
        g = self.g
        if t < 8.02:
            # continue act four, clouds roll in from the front and swallow the frame
            zoom = lerp(1.02, 1.06, ss(7.7, 8.2, t))
            pan = (-0.015, 0.012)
            self.draw_landscape(self.bg, t, zoom=zoom, pan=pan, sunpos=(0.56, 0.285), sunamt=0.9, cranet=t,
                                craneamt=0.0, mist=1.0, mount=1.0, ghost=0.0)
            cam = keyed(t, [
                (7.70, (0.0, 2.8, 30.2, -8.8, 0.2, 0.0, 33.0)),
                (8.25, (1.0, 2.6, 28.0, -8.0, 0.5, 0.0, 33.0)),
            ])
            self.draw_dragon(t, cam, uJaw=0.05, uEyes=1.0, uEmerge=1.0, uRoar=0.0, uShimmer=1.3, uGoldAmt=1.05)
            # foreground cloud layer A (front of dragon)
            cp = self.act4_cloud_params(t)
            cp["density"] = 0.95 * (1.0 - ss(5.55, 6.55, t)) * 0.0
            cp["density"] = 0.0
            # sweeping whiteout layer B
            denB = ss(7.72, 8.00, t) * 1.0
            self.draw_cloud(self.cloud2, t, density=denB, coverage=0.075, soft=0.30, scale=2.6, speed=2.2,
                            dr=(-1.0, 0.10), seed=7.1, warm=0.5, contrast=0.35, shadow=(0.58, 0.585, 0.62),
                            light=(1.02, 0.99, 0.925), streak=0.30)
            self.composite(self.comp, self.bg, self.fg, self.cloud2, fg_mix=1.0, fg2_mix=1.0, halo=0.4, glow=0.25,
                           glow_color=(0.55, 0.33, 0.08))
            self.particles(self.comp, t, 1, t, anchor=(0.05, 0.05), spread=1.1, amt=0.4, kind="gold", size=0.85, opacity=0.6)
            return self.comp, 1.0, None

        # inside the cloud: the frontal approach scene lies beneath, plus a thinning whiteout
        self.act6_base(t)
        cp = self.act6_cloud_params(t)
        self.draw_cloud(self.cloud, t, **cp)
        self.composite(self.comp, self.land, self.fg, self.cloud, fg_mix=1.0, fg2_mix=1.0, halo=0.55, glow=0.30,
                       glow_color=(0.55, 0.33, 0.08))
        # whiteout layer
        denB = 1.0 - ss(8.55, 9.28, t)
        cov = lerp(0.075, 0.43, ss(8.02, 9.28, t))
        sc2 = lerp(2.6, 2.3, ss(8.02, 8.70, t))
        sp2 = lerp(2.2, 1.5, ss(8.02, 8.60, t))
        self.draw_cloud(self.cloud2, t, density=denB, coverage=cov, soft=0.30, scale=sc2, speed=sp2,
                        dr=(-1.0, 0.16), seed=7.1, warm=0.5, contrast=0.35, shadow=(0.58, 0.585, 0.62),
                        light=(1.025, 0.995, 0.93), streak=0.30 * (1.0 - ss(8.40, 8.85, t)))
        self.composite(self.comp2, self.comp, self.cloud2, None, fg_mix=1.0, fg2_mix=0.0)
        # golden eyes glimmering in the fog
        gpos = (0.0, 0.045)
        amt = ss(8.55, 9.15, t)
        self.particles(self.comp2, t, 4, t, anchor=(0.0, 0.08), spread=0.7, amt=0.4 * amt, kind="ink", size=0.8, opacity=0.35)
        # two golden eye-glints glimmering through the fog before the dragon resolves
        gamt = ss(8.48, 8.72, t) * (1.0 - ss(8.98, 9.20, t))
        if gamt > 0.001:
            g.draw("glints", self.comp2, dict(
                uRes=(self.W, self.H), uTime=t, uPos1=(-0.0296, -0.0335), uPos2=(0.0299, -0.0323),
                uSize1=0.0090, uSize2=0.0090, uAmt=float(gamt), uColor=(1.0, 0.56, 0.13)),
                blend=(moderngl.ONE, moderngl.ONE))
        return self.comp2, 1.0, None

    # ------------------------------------------------------------------ act six
    def render_act6(self, t):
        self.act6_base(t)
        cp = self.act6_cloud_params(t)
        self.draw_cloud(self.cloud, t, **cp)
        self.composite(self.comp, self.land, self.fg, self.cloud, fg_mix=1.0, fg2_mix=1.0, halo=0.60, glow=0.38,
                       glow_color=(0.58, 0.35, 0.085))
        # embers + roar shock burst
        self.particles(self.comp, t, 1, t, anchor=(0.0, 0.05), spread=0.95, amt=0.5 * ss(9.6, 11.0, t), swirl=1.2,
                       kind="gold", size=0.8, opacity=0.75)
        self.particles(self.comp, t, 1, t, anchor=(0.0, 0.02), spread=1.1, amt=0.25 * ss(9.8, 11.2, t), swirl=0.8,
                       kind="ink", size=0.95, opacity=0.45)
        roar_age = t - 11.50
        if 0.0 <= roar_age < 1.8:
            self.particles(self.comp, t, 2, roar_age, anchor=(0.0, 0.0), spread=1.0, amt=1.0, swirl=1.3,
                           kind="ink", size=1.05, opacity=0.65)
            self.particles(self.comp, t, 2, roar_age, anchor=(0.0, 0.0), spread=1.15, amt=1.0, swirl=1.7,
                           kind="gold", size=0.85, opacity=0.85)
        # radial zoom blur growing into the climax and the collision
        rb = 0.012 * ss(11.15, 11.55, t) * (1.0 - ss(11.70, 12.10, t)) + 0.070 * ss(12.0, 12.3, t)
        return self.comp, 1.0, ("radial", rb, (0.5, 0.5))

    # ------------------------------------------------------------------ act seven
    def cam7(self, t):
        """Camera for act seven: a fast dodge around the head, then a ride along the body."""
        manual_keys = [
            (12.30, (4.55, 0.25, 1.08, 1.06, 0.27, 0.0, 35.0)),
            (12.40, (3.25, 0.72, 2.15, 0.85, 0.42, 0.25, 41.0)),
            (12.50, (2.10, 1.00, 2.85, 0.55, 0.50, 0.35, 46.0)),
        ]
        if t <= 12.50:
            return keyed(t, manual_keys, smoother=False)
        manual = np.array(manual_keys[-1][1], dtype=float)   # hold the last dodge pose, then blend away from it
        # ride along the neck and body, hugging the scales
        s = lerp(1.35, 12.4, ss(12.50, 13.58, t))
        if t > 13.58:
            s = lerp(12.4, 14.2, ss(13.58, 13.86, t))
        side = lerp(1.55, 1.78, ss(12.5, 13.58, t))
        up = lerp(0.62, 0.42, ss(12.5, 13.58, t))
        fov = lerp(56.0, 48.0, ss(12.5, 13.58, t))
        rad = body_radius(s)
        c = body_center(s, t)
        T = norm(body_center(s + 0.3, t) - body_center(s - 0.3, t))
        U = body_up(s, t)
        R = norm(np.cross(T, U))
        pos = c + R * side * rad + U * up * rad
        tgt = body_center(s + 2.2, t) + R * 0.10 + U * up * 0.55 * body_radius(s + 2.2)
        ride = np.array([pos[0], pos[1], pos[2], tgt[0], tgt[1], tgt[2], fov])
        w = ss(12.50, 12.84, t)
        return manual * (1 - w) + ride * w

    def render_act7(self, t):
        g = self.g
        cam = self.cam7(t)
        # fast-moving painted world behind
        u = clamp((t - 12.3) / 1.5)
        zoom = 1.17 + 0.40 * u * u
        panx = -0.08 * u
        pany = 0.045 - 0.10 * u
        self.draw_landscape(self.bg, t, zoom=zoom, pan=(panx, pany), sunpos=(0.25, 0.185), sunamt=1.0, cranet=t,
                            craneamt=0.0, mist=1.0, mount=1.0, ghost=0.0)
        wobble = ss(12.3, 12.8, t)
        bobbing = 0.05 * math.sin((t - 9.2) * 0.9)
        tilt = 0.075 * (1.0 - ss(12.3, 12.75, t))
        self.draw_dragon(t, cam, uJaw=lerp(0.85, 1.0, ss(12.3, 12.6, t)), uEyes=1.0, uEmerge=1.0,
                         uRoar=1.0, uShimmer=lerp(1.35, 1.9, wobble), uGoldAmt=lerp(1.08, 1.20, wobble),
                         uModelPos=(0.0, bobbing, 0.0), uModelRotZ=tilt)
        # wind / cloud streaks for speed
        cden = 0.72 * ss(12.3, 12.62, t)
        self.draw_cloud(self.cloud, t, density=cden, coverage=0.44, soft=0.26, scale=2.9, speed=7.0,
                        dr=(-1.0, 0.06), seed=9.3, warm=0.45, contrast=0.4, shadow=(0.60, 0.61, 0.65),
                        light=(1.03, 1.0, 0.94), streak=1.0)
        self.composite(self.comp, self.bg, self.fg, self.cloud, fg_mix=1.0, fg2_mix=1.0, halo=0.35, glow=0.30,
                       glow_color=(0.60, 0.36, 0.09))
        # sparks streaming past
        self.particles(self.comp, t, 5, t, anchor=(0.0, 0.0), spread=1.0, amt=0.85, kind="gold", size=0.9, opacity=0.85)
        self.particles(self.comp, t, 5, t * 1.3, anchor=(0.02, 0.01), spread=1.0, amt=0.45, kind="ink", size=0.9, opacity=0.5)
        rb = 0.028 + 0.010 * math.sin(u * 3.0) + 0.055 * (1.0 - ss(12.30, 12.58, t))
        return self.comp, 1.0, ("radial", rb, (0.5, 0.5))

    # ------------------------------------------------------------------ act eight
    def act8_state(self, t):
        rp = clamp((t - 13.82) / (16.35 - 13.82))
        rp_e = rp  # steady clockwise draw
        Rc = CIRCLE_R
        theta = 2.8416 - TAU * rp_e
        cw = keyed(t, [
            (13.80, (-1.45, -2.35, 0.0)),
            (14.35, (-0.75, -1.10, 0.0)),
            (14.95, (0.0, 0.0, 0.0)),
            (16.90, (0.0, 0.0, 0.0)),
        ])
        D = keyed(t, [
            (13.80, (15.2,)),
            (14.20, (18.3,)),
            (14.75, (23.0,)),
            (15.15, (24.29,)),
            (16.90, (24.29,)),
        ])[0]
        return rp, theta, cw, D

    def ring_params(self, t):
        if t < 13.80:
            return dict(prog=0.0, alpha=0.0)
        if t < T_ACT9:
            # ring begins a little after the act starts and completes by 16.35
            rp2 = clamp((t - 14.95) / (16.35 - 14.95))
            return dict(prog=rp2, alpha=ss(14.95, 15.18, t))
        return dict(prog=1.0, alpha=1.0)

    def render_act8(self, t):
        g = self.g
        rp, theta, cw, D = self.act8_state(t)
        Rc = CIRCLE_R
        u = clamp((t - T_ACT8) / (T_ACT9 - T_ACT8))
        zoom = lerp(1.12, 1.0, ss(13.8, 15.2, t))
        self.draw_landscape(self.bg, t, zoom=zoom, pan=(0.0, 0.035), sunpos=(0.56, 0.285), sunamt=0.95,
                            cranet=t, craneamt=0.0, mist=1.0, mount=1.0, ghost=0.0)
        # dragon curled into the great ring, racing clockwise
        ty = 0.003153 * D
        cam = np.array([cw[0], cw[1] + ty, cw[2] + D, cw[0], cw[1] + ty, cw[2], 35.0])
        fade = 1.0 - ss(15.45, 16.40, t)
        self.draw_dragon(t, cam, uJaw=0.25, uEyes=0.95, uEmerge=1.0, uRoar=0.25, uShimmer=1.6,
                         uGoldAmt=1.10, uBodyAmp=1.0, uModelPivot=(0.0, -Rc, 0.0), uModelPos=tuple(cw),
                         uModelRotZ=theta, uCircle=1.0)
        # the ink ring is laid down *under* the dragon: the dragon is seen circling,
        # and as its body fades the brush ring underneath is revealed
        rpar = self.ring_params(t)
        if rpar["alpha"] > 0.001:
            g.draw("ring", self.ring, dict(
                uRes=(self.W, self.H), uTime=t, uRingCenter=RING_CENTER, uRingR=RING_R, uRingW=RING_W,
                uRingProg=float(rpar["prog"]), uRingAlpha=float(rpar["alpha"]), uRingDots=1.0))
        else:
            self.ring.fbo.use()
            g.ctx.viewport = (0, 0, self.W, self.H)
            self.ring.fbo.clear(0.0, 0.0, 0.0, 0.0)
        self.composite(self.comp, self.bg, self.ring, None, fg_mix=1.0, fg2_mix=0.0, halo=0.0)
        self.composite(self.comp2, self.comp, self.fg, None, fg_mix=fade, fg2_mix=0.0, halo=0.55, glow=0.35,
                       glow_color=(0.58, 0.35, 0.085))
        # dust shed from the dissolving body
        dAmt = ss(14.2, 15.0, t) * (0.28 + 0.72 * ss(15.0, 16.3, t))
        self.particles(self.comp2, t, 3, t, anchor=(0, 0), spread=0.3, amt=0.7 * dAmt, kind="ink", size=0.9,
                       opacity=0.55, ringc=RING_CENTER, ringr=RING_R)
        self.particles(self.comp2, t, 3, t, anchor=(0, 0), spread=0.3, amt=0.55 * dAmt, kind="gold", size=0.8,
                       opacity=0.7, ringc=RING_CENTER, ringr=RING_R)
        # ring overlay is layered in post
        ov = dict(ring_prog=rpar["prog"], ring_alpha=rpar["alpha"], ring_on_top=False,
                  title_prog=0.0, title_amt=0.0, seal_t=0.0)
        # gently clearing sky mist near the end
        return self.comp2, 1.0, ("overlay", ov)

    # ------------------------------------------------------------------ act nine
    def render_act9(self, t):
        g = self.g
        u = clamp((t - T_ACT9) / (T_FREEZE - T_ACT9))
        zoom = lerp(1.0, 1.045, ss(T_ACT9, T_FREEZE, t))
        mount = lerp(1.0, 0.20, ss(16.95, 18.15, t))
        ghost = lerp(0.0, 0.52, ss(16.95, 18.2, t))
        sunamt = 0.95 * (1.0 - ss(16.95, 18.05, t))
        mist = lerp(1.0, 0.65, ss(16.95, 18.1, t))
        self.draw_landscape(self.bg, t, zoom=zoom, pan=(0.0, 0.035), sunpos=(0.56, 0.285), sunamt=sunamt,
                            cranet=t, craneamt=0.0, mist=mist, mount=mount, ghost=ghost)
        # ring & calligraphy overlay
        title_prog = clamp((t - TITLE_TOP_START) / (TITLE_TOP_END - TITLE_TOP_START))
        title_prog = title_prog * title_prog * (3 - 2 * title_prog) if False else title_prog
        seal_t = clamp((t - 18.36) / 0.14)
        ov = dict(ring_prog=1.0, ring_alpha=1.0, title_prog=title_prog, title_amt=1.0, seal_t=seal_t)
        # slow dust motes around ring and title
        dust_amt = 0.55 * ss(16.95, 18.0, t) + 0.25
        self.particles(self.bg, t, 3, t, anchor=(0, 0), spread=0.3, amt=0.30 * dust_amt, kind="ink", size=0.85,
                       opacity=0.5, ringc=RING_CENTER, ringr=RING_R)
        self.particles(self.bg, t, 3, t, anchor=(0, 0), spread=0.3, amt=0.25 * dust_amt, kind="gold", size=0.7,
                       opacity=0.6, ringc=RING_CENTER, ringr=RING_R)
        self.particles(self.bg, t, 4, t, anchor=(0.0, 0.0), spread=1.15, amt=0.16 * ss(17.0, 18.2, t), kind="dust",
                       size=0.8, opacity=0.45)
        # copy bg to comp for the final post chain
        g.draw("blend", self.comp, dict(uRes=(self.W, self.H), uMix=1.0, uCenter=(0, 0), uFeather=0.1, uNoise=0.0, uTime=t),
               {"uA": self.bg.tex, "uB": self.bg.tex})
        return self.comp, 1.0, ("overlay", ov)

    # ------------------------------------------------------------------ ring / overlay / post
    def render_ring_and_overlay(self, t, ov):
        g = self.g
        # ink ring layer
        if ov.get("ring_alpha", 0.0) > 0.001:
            g.draw("ring", self.ring, dict(
                uRes=(self.W, self.H), uTime=t, uRingCenter=RING_CENTER, uRingR=RING_R, uRingW=RING_W,
                uRingProg=float(ov["ring_prog"]), uRingAlpha=float(ov["ring_alpha"]), uRingDots=1.0))
        else:
            # transparent ring target
            self.ring.fbo.use()
            g.ctx.viewport = (0, 0, self.W, self.H)
            self.ring.fbo.clear(0.0, 0.0, 0.0, 0.0)
        # brush wipe
        front, wamt = wipe_state(t)
        if wamt > 0.0:
            g.draw("brushwipe", self.wipe, dict(uRes=(self.W, self.H), uTime=t, uWipeFront=float(front),
                                                uWipeWidth=2.45, uWipeAngle=-0.30, uWipeAmt=float(wamt)))
        else:
            self.wipe.fbo.use()
            g.ctx.viewport = (0, 0, self.W, self.H)
            self.wipe.fbo.clear(0.0, 0.0, 0.0, 0.0)
        seal_center_uv = ((2235 + 140) / 3840.0, 1.0 - (1450 + 140) / 2160.0)
        ring_top = 1.0 if ov.get("ring_on_top", True) else 0.0
        uo = dict(uRes=(self.W, self.H), uTime=t, uRingMix=ring_top, uTitleProg=float(ov.get("title_prog", 0.0)),
                  uTitleAmt=float(ov.get("title_amt", 0.0)), uSealT=float(ov.get("seal_t", 0.0)),
                  uSealCenter=seal_center_uv, uSealSize=280.0 / 2160.0, uSealAngle=-0.035,
                  uPaperWarm=1.0, uWipeMix=1.0 if wamt > 0.0 else 0.0)
        g.draw("overlay2d", self.overlay, uo, {"uRing": self.ring.tex, "uTitleInk": g.textures["title_ink"],
                                              "uTitleReveal": g.textures["title_reveal"], "uSeal": g.textures["seal"],
                                              "uWipe": self.wipe.tex})

    def post(self, t, src=None, radial=None, overlay=True, exposure=1.03, bloom_amt=0.55, grain=0.024, sat=1.03,
             bloom_thresh=0.82, radial_center=(0.5, 0.5), frame=0.0):
        g = self.g
        src = src or self.comp
        scene = src
        if radial is not None and radial[1] > 0.001:
            g.draw("radial_blur", self.radial, dict(uRes=(self.W, self.H), uCenter=radial[2], uAmount=float(radial[1]),
                                                    uTaps=10.0), {"uScene": src.tex})
            scene = self.radial
        # bloom chain
        g.draw("bright", self.bloomA, dict(uRes=(self.bloomA.w, self.bloomA.h), uThreshold=bloom_thresh, uKnee=0.35,
                                           uGain=1.0), {"uScene": scene.tex})
        self.bloom_pass(self.bloomA, self.bloomB)
        self.bloom_pass(self.bloomB, self.bloomA)
        # final combine
        uf = dict(uRes=(self.W, self.H), uTime=t, uExposure=exposure, uBloomAmt=bloom_amt, uGrain=grain,
                  uVignette=0.32, uSaturation=sat, uOverlayAmt=1.0 if overlay else 0.0, uTonemap=0.0,
                  uTint=(1.0, 1.0, 1.0), uFlash=0.0)
        g.draw("final", self.final, uf, {"uScene": scene.tex, "uBloom": self.bloomA.tex,
                                         "uOverlay": self.overlay.tex})
        return self.final

    def bloom_pass(self, src, dst):
        g = self.g
        g.draw("blur", self.bloomB if dst is self.bloomA else self.bloomA, dict(
            uTexel=(1.0 / src.w, 1.0 / src.h), uDir=(1.0, 0.0)), {"uTex": src.tex}) if False else None
        # horizontal src -> tmp(dst), then vertical -> other; do explicit calls in caller

    # ------------------------------------------------------------------ frame
    def render_frame(self, t, frame_idx=0):
        g = self.g
        tf = min(t, T_FREEZE)  # freeze the final image for the last ~1.5 s
        overlay_spec = None
        radial = None
        if tf < 3.0:
            src, fm, overlay_spec = self.render_intro(tf)
        elif tf < 4.8:
            src, fm, overlay_spec = self.render_act3(tf)
        elif tf < 7.7:
            src, fm, overlay_spec = self.render_act4(tf)
        elif tf < 9.2:
            src, fm, overlay_spec = self.render_act5(tf)
        elif tf < 12.3:
            src, fm, overlay_spec = self.render_act6(tf)
            if overlay_spec and overlay_spec[0] == "radial":
                radial = overlay_spec
                overlay_spec = None
        elif tf < 13.8:
            src, fm, overlay_spec = self.render_act7(tf)
            if overlay_spec and overlay_spec[0] == "radial":
                radial = overlay_spec
                overlay_spec = None
        elif tf < 16.9:
            src, fm, overlay_spec = self.render_act8(tf)
        else:
            src, fm, overlay_spec = self.render_act9(tf)
        # leave-one-out: if wipe is active around act7/8 it must draw even on acts with no overlay spec
        front, wamt = wipe_state(tf)
        if overlay_spec is None:
            overlay_spec = dict(ring_prog=0.0, ring_alpha=0.0, title_prog=0.0, title_amt=0.0, seal_t=0.0)
        elif overlay_spec[0] == "overlay":
            overlay_spec = overlay_spec[1]
        self.render_ring_and_overlay(tf, overlay_spec)
        # particles drawn on bg for act9 are already there; ring/title overlay is final
        # bloom: bright -> quarter -> H/V blur
        final_target = self._post_finish(tf, src, radial)
        return final_target

    def _post_finish(self, t, src, radial):
        g = self.g
        scene = src
        if radial is not None and radial[1] > 0.001:
            g.draw("radial_blur", self.radial, dict(uRes=(self.W, self.H), uCenter=radial[2], uAmount=float(radial[1]),
                                                    uTaps=10.0), {"uScene": src.tex})
            scene = self.radial
        # bloom chain at quarter resolution
        g.draw("bright", self.bloomA, dict(uRes=(self.bloomA.w, self.bloomA.h), uThreshold=0.84, uKnee=0.35, uGain=1.0),
               {"uScene": scene.tex})
        # H then V, twice with growing radius
        g.draw("blur", self.bloomB, dict(uTexel=(1.0 / self.bloomA.w, 1.0 / self.bloomA.h), uDir=(1.0, 0.0)),
               {"uTex": self.bloomA.tex})
        g.draw("blur", self.bloomA, dict(uTexel=(1.0 / self.bloomA.w, 1.0 / self.bloomA.h), uDir=(0.0, 1.0)),
               {"uTex": self.bloomB.tex})
        g.draw("blur", self.bloomB, dict(uTexel=(1.0 / self.bloomA.w, 1.0 / self.bloomA.h), uDir=(2.0, 0.0)),
               {"uTex": self.bloomA.tex})
        g.draw("blur", self.bloomA, dict(uTexel=(1.0 / self.bloomA.w, 1.0 / self.bloomA.h), uDir=(0.0, 2.0)),
               {"uTex": self.bloomB.tex})
        grain = 0.024
        uf = dict(uRes=(self.W, self.H), uTime=t, uExposure=1.03, uBloomAmt=0.50, uGrain=grain, uVignette=0.32,
                  uSaturation=1.03, uOverlayAmt=1.0, uTonemap=0.0, uTint=(1.0, 1.0, 1.0), uFlash=0.0)
        g.draw("final", self.final, uf, {"uScene": scene.tex, "uBloom": self.bloomA.tex, "uOverlay": self.overlay.tex})
        return self.final

    def save_frame(self, t, path, frame_idx=0, scale_to=None):
        tgt = self.render_frame(t, frame_idx)
        return self.g.save_png(tgt, path, scale_to=scale_to)
