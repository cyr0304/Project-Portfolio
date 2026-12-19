import os, sys, glob
sys.path.insert(0, r"examples/AppData\Local\whale-matte")
import matte
DIR = r"examples/.dsh\whale-press-gifs"
for src in sorted(glob.glob(os.path.join(DIR, "*.gif"))):
    dst = os.path.splitext(src)[0] + ".webp"
    if os.path.exists(dst) and os.path.getsize(dst) > 10000:
        print("skip", os.path.basename(dst)); continue
    try:
        matte.main(src, dst)
    except Exception as e:
        print("FAIL", os.path.basename(src), repr(e)[:200])
