import numpy as np
from PIL import Image, ImageSequence
DIR = r"examples/.dsh\whale-press-gifs"
OUT = r"examples/AppData\Local\whale-matte\sheet.png"
names = ["01-暴怒冒火","02-比心示爱","03-开心欢呼","04-委屈大哭","05-震惊傻眼"]
CELL = 300
sheet = Image.new("RGB", (CELL*5, CELL), (26, 28, 34))
for i, n in enumerate(names):
    im = Image.open(DIR + "\\" + n + ".webp")
    fr = [f.convert("RGBA") for f in ImageSequence.Iterator(im)]
    mid = fr[len(fr)//2].resize((CELL, CELL), Image.LANCZOS)
    a = np.array(mid.split()[-1]).astype(np.float32)/255.0
    bg = np.zeros((CELL, CELL, 3), np.float32) + np.array([26,28,34], np.float32)
    arr = np.array(mid.convert("RGB")).astype(np.float32)*a[...,None] + bg*(1-a[...,None])
    sheet.paste(Image.fromarray(arr.clip(0,255).astype(np.uint8)), (i*CELL, 0))
sheet.save(OUT)
print(OUT)
