import sys, os, time, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import GLEngine, ROOT

W = int(sys.argv[1]) if len(sys.argv) > 1 else 960
H = int(sys.argv[2]) if len(sys.argv) > 2 else 540
view = sys.argv[3] if len(sys.argv) > 3 else "side"
name = sys.argv[4] if len(sys.argv) > 4 else view

g = GLEngine()
t0 = time.time()
g.load_pass("landscape", "landscape.glsl")
g.load_pass("dragon", "dragon.glsl")
g.load_pass("composite", "composite.glsl")
g.load_pass("final", "final.glsl")
print("loaded", round(time.time() - t0, 1), "s")
scene = g.target("scene", W, H, 4, "f2")
drag = g.target("drag", W, H, 4, "f2")
comp = g.target("comp", W, H, 4, "f2")
final = g.target("final", W, H, 4, "f1")

views = {
    "side": dict(pos=(5.5, 3.2, 27.0), tgt=(-7.0, 0.3, 0.0), fov=34.0),
    "head": dict(pos=(5.6, 1.3, 4.1), tgt=(0.85, 0.45, 0.0), fov=34.0),
    "front": dict(pos=(7.2, 1.8, 1.2), tgt=(0.6, 0.4, 0.0), fov=36.0),
    "body": dict(pos=(-8.5, 1.8, 4.5), tgt=(-12.0, 0.4, 0.0), fov=36.0),
    "back": dict(pos=(-4.0, 3.5, 12.0), tgt=(-9.0, 0.3, 0.0), fov=38.0),
    "roar": dict(pos=(6.4, 1.5, 1.5), tgt=(0.9, 0.35, 0.0), fov=36.0, jaw=1.0, roar=1.0, eyes=1.0),
    "roar_close": dict(pos=(5.2, 1.2, 1.0), tgt=(1.2, 0.35, 0.0), fov=34.0, jaw=1.0, roar=1.0, eyes=1.0),
    "head_open": dict(pos=(5.6, 1.3, 4.1), tgt=(0.85, 0.45, 0.0), fov=34.0, jaw=1.0, roar=1.0, eyes=1.0),
    "roar_low": dict(pos=(5.4, 0.15, 1.1), tgt=(1.0, 0.30, 0.0), fov=36.0, jaw=1.0, roar=1.0, eyes=1.0),
    "three_quarter": dict(pos=(5.6, 1.0, 3.2), tgt=(1.0, 0.32, 0.0), fov=35.0, jaw=1.0, roar=1.0, eyes=1.0),
}
v = views[view]
bgp = dict(
    uRes=(W, H), uTime=6.0, uZoom=1.0, uPan=(0.0, 0.05),
    uSunPos=(0.56, 0.285), uSunAmt=0.8, uCraneShift=0.0, uCraneT=4.05, uCraneY=0.0, uCraneAmt=0.0,
    uMist=1.0, uMountAmt=1.0, uGhost=0.0, uSunScale=1.0,
)
g.draw("landscape", scene, bgp)
dp = dict(
    uRes=(W, H), uTime=6.0, uCamPos=v["pos"], uCamTarget=v["tgt"], uCamUp=(0.0, 1.0, 0.0), uFov=math.radians(v["fov"]),
    uJaw=v.get("jaw", 0.0), uEyes=v.get("eyes", 0.8), uEmerge=v.get("emerge", 1.0), uRoar=v.get("roar", 0.0), uShimmer=1.0, uGoldAmt=1.0, uWhiskerAmt=1.0, uBodyAmp=1.0, uGap=0.0, uExposureD=1.0,
)
t1 = time.time()
g.draw("dragon", drag, dp)
g.ctx.finish()
print("dragon frame", round(time.time() - t1, 3), "s")

g.draw("composite", comp, dict(uRes=(W, H), uFGMix=1.0, uFG2Mix=0.0, uAtmos=0.0, uAtmosColor=(0.9, 0.86, 0.78), uAtmosTint=(1, 1, 1), uInkHalo=0.0, uEdgeGlow=0.0),
       {"uBG": scene.tex, "uFG": drag.tex, "uFG2": scene.tex})
g.draw("final", final, dict(uRes=(W, H), uTime=6.0, uExposure=1.03, uBloomAmt=0.0, uGrain=0.028, uVignette=0.35,
                            uSaturation=1.02, uOverlayAmt=0.0, uTonemap=0.0, uTint=(1, 1, 1), uFlash=0.0),
       {"uScene": comp.tex, "uBloom": comp.tex, "uOverlay": comp.tex})
out = os.path.join(ROOT, "preview", f"dragon_{name}.png")
g.save_png(final, out)
print("saved", out)
