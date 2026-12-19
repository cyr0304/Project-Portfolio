import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import GLEngine, ROOT

W = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
H = int(sys.argv[2]) if len(sys.argv) > 2 else 720
prog = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0

g = GLEngine()
g.load_pass("landscape", "landscape.glsl")
g.load_pass("ring", "ring.glsl")
g.load_pass("composite", "composite.glsl")
g.load_pass("final", "final.glsl")
bg = g.target("bg", W, H, 4, "f2")
ring = g.target("ring", W, H, 4, "f2")
comp = g.target("comp", W, H, 4, "f2")
final = g.target("final", W, H, 4, "f1")

g.draw("landscape", bg, dict(
    uRes=(W, H), uTime=19.0, uZoom=1.0, uPan=(0.0, 0.0), uSunPos=(0.56, 0.285), uSunAmt=0.1, uCraneShift=0.0,
    uCraneT=4.0, uCraneY=0.0, uCraneAmt=0.0, uMist=1.0, uMountAmt=0.16, uGhost=0.55, uSunScale=1.0))
g.draw("ring", ring, dict(uRes=(W, H), uTime=19.0, uRingCenter=(0.0, -0.005), uRingR=0.292, uRingW=0.026,
                          uRingProg=prog, uRingAlpha=1.0, uRingDots=1.0))
g.draw("composite", comp, dict(uRes=(W, H), uFGMix=1.0, uFG2Mix=0.0, uAtmos=0.0, uAtmosColor=(0.9, 0.86, 0.78),
                               uAtmosTint=(1, 1, 1), uInkHalo=0.0, uEdgeGlow=0.0),
       {"uBG": bg.tex, "uFG": ring.tex, "uFG2": bg.tex})
g.draw("final", final, dict(uRes=(W, H), uTime=19.0, uExposure=1.03, uBloomAmt=0.0, uGrain=0.028, uVignette=0.35,
                            uSaturation=1.02, uOverlayAmt=0.0, uTonemap=0.0, uTint=(1, 1, 1), uFlash=0.0),
       {"uScene": comp.tex, "uBloom": comp.tex, "uOverlay": comp.tex})
out = os.path.join(ROOT, "preview", "ring_test.png")
g.save_png(final, out)
print("saved", out)
