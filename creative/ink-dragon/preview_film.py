import sys, os, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from film import Film, ROOT
from PIL import Image

W = int(sys.argv[1]) if len(sys.argv) > 1 else 960
H = int(sys.argv[2]) if len(sys.argv) > 2 else 540
times = [float(x) for x in sys.argv[3:]]
if not times:
    times = [0.5, 1.15, 1.5, 2.2, 2.7, 3.1, 4.0, 4.7]
tag = os.environ.get("TAG", "sheet")
film = Film(W, H)
imgs = []
t0 = time.time()
for t in times:
    t1 = time.time()
    tgt = film.render_frame(t, int(round(t * 60)))
    path = os.path.join(ROOT, "preview", f"f_{t:.2f}.png")
    im = film.g.save_png(tgt, path)
    imgs.append((t, im))
    print(f"t={t:.2f} {time.time() - t1:.2f}s", flush=True)
cols = min(3, len(imgs))
rows = (len(imgs) + cols - 1) // cols
tw, th = 640, 360
sheet = Image.new("RGB", (cols * tw, rows * th), (20, 20, 20))
for i, (t, im) in enumerate(imgs):
    sheet.paste(im.resize((tw, th), Image.LANCZOS), ((i % cols) * tw, (i // cols) * th))
out = os.path.join(ROOT, "preview", f"{tag}.png")
sheet.save(out)
print("total", round(time.time() - t0, 1), "s ->", out)
