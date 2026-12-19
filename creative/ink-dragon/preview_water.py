import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from engine import GLEngine, ROOT
from PIL import Image

W = int(sys.argv[1]) if len(sys.argv) > 1 else 1280
H = int(sys.argv[2]) if len(sys.argv) > 2 else 720
times = [float(x) for x in sys.argv[3:]] or [0.5, 1.08, 1.35, 2.0, 2.6]

g = GLEngine()
g.load_pass("water", "water.glsl")
g.load_pass("final", "final.glsl")
scene = g.target("scene", W, H, 4, "f2")
final = g.target("final", W, H, 4, "f1")
imgs = []
for t in times:
    pull = max(0.0, min(1.0, (t - 1.25) / 1.70))
    pull = pull * pull * (3 - 2 * pull)
    g.draw("water", scene, dict(uRes=(W, H), uTime=t, uPull=pull, uImpact=1.02))
    g.draw("final", final, dict(uRes=(W, H), uTime=t, uExposure=1.03, uBloomAmt=0.0, uGrain=0.028, uVignette=0.35,
                                 uSaturation=1.02, uOverlayAmt=0.0, uTonemap=0.0, uTint=(1, 1, 1), uFlash=0.0),
           {"uScene": scene.tex, "uBloom": scene.tex, "uOverlay": scene.tex})
    path = os.path.join(ROOT, "preview", f"water_{t:.2f}.png")
    im = g.save_png(final, path)
    imgs.append(im)
    print("saved", path)

# contact sheet
cols = min(3, len(imgs))
rows = (len(imgs) + cols - 1) // cols
tw, th = 640, 360
sheet = Image.new("RGB", (cols * tw, rows * th), (30, 30, 30))
for i, im in enumerate(imgs):
    sheet.paste(im.resize((tw, th), Image.LANCZOS), ((i % cols) * tw, (i // cols) * th))
sheet.save(os.path.join(ROOT, "preview", "water_sheet.png"))
print("sheet done")
