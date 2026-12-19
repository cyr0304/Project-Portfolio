import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import GLEngine, ROOT
from PIL import Image

W, H = 1280, 720
if len(sys.argv) > 2:
    W, H = int(sys.argv[1]), int(sys.argv[2])

g = GLEngine()
g.load_pass("landscape", "landscape.glsl")
g.load_pass("final", "final.glsl")
scene = g.target("scene", W, H, 4, "f2")
final = g.target("final", W, H, 4, "f1")

t0 = time.time()
params = dict(
    uRes=(W, H), uTime=4.0, uZoom=1.0, uPan=(0.0, 0.0),
    uSunPos=(0.56, 0.285), uSunAmt=1.0, uCraneShift=0.0, uCraneT=4.05, uCraneY=0.0, uCraneAmt=1.0,
    uMist=1.0, uMountAmt=1.0, uGhost=0.0, uSunScale=1.0,
)
g.draw("landscape", scene, params)
g.draw("final", final, dict(
    uRes=(W, H), uTime=4.0, uExposure=1.03, uBloomAmt=0.0, uGrain=0.028, uVignette=0.35,
    uSaturation=1.02, uOverlayAmt=0.0, uTonemap=0.0, uTint=(1.0, 1.0, 1.0), uFlash=0.0,
), {"uScene": scene.tex, "uBloom": scene.tex, "uOverlay": scene.tex})
out = os.path.join(ROOT, "preview", "landscape_test.png")
g.save_png(final, out)
print("done", round(time.time() - t0, 2), "s ->", out)
