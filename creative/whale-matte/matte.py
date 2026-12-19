# -*- coding: utf-8 -*-
"""把动图的背景抠掉：rembg 逐帧出 alpha → 裁到内容外框 → 存成带透明通道的动态 WebP。"""
import io, os, sys, json
import numpy as np
from PIL import Image, ImageSequence
from rembg import remove, new_session

MODEL = os.environ.get("MATTE_MODEL", "u2net")
_session = None

def session():
    global _session
    if _session is None:
        _session = new_session(MODEL)
    return _session

def frames_of(path):
    im = Image.open(path)
    frames, durs = [], []
    for fr in ImageSequence.Iterator(im):
        frames.append(fr.convert("RGBA"))
        durs.append(int(fr.info.get("duration", 60) or 60))
    return frames, durs

def matte_frames(frames):
    out = []
    for fr in frames:
        rgb = fr.convert("RGB")
        cut = remove(rgb, session=session(), alpha_matting=False,
                     post_process_mask=False)
        out.append(cut.convert("RGBA"))
    return out

def union_bbox(frames, thr=8):
    box = None
    for fr in frames:
        a = np.array(fr.split()[-1])
        ys, xs = np.nonzero(a > thr)
        if len(xs) == 0:
            continue
        b = (xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)
        box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]),
                                     max(box[2], b[2]), max(box[3], b[3]))
    return box

def main(src, dst, crop=True):
    frames, durs = frames_of(src)
    cut = matte_frames(frames)
    if crop:
        box = union_bbox(cut)
        if box:
            w, h = box[2] - box[0], box[3] - box[1]
            pad_x, pad_y = int(w * 0.02), int(h * 0.02)
            side = max(w + 2 * pad_x, h + 2 * pad_y)
            cx, cy = (box[0] + box[2]) // 2, (box[1] + box[3]) // 2
            left = max(0, cx - side // 2); top = max(0, cy - side // 2)
            left = min(left, frames[0].width - side) if side <= frames[0].width else 0
            top = min(top, frames[0].height - side) if side <= frames[0].height else 0
            cut = [fr.crop((left, top, left + side, top + side)) for fr in cut]
    cut[0].save(dst, "WEBP", save_all=True, append_images=cut[1:],
                duration=durs, loop=0, quality=88, method=6, allow_mixed=True)
    cover = np.mean([np.array(f.split()[-1]).astype(np.float32).mean() / 255 for f in cut[:4]])
    print(json.dumps({"src": os.path.basename(src), "dst": os.path.basename(dst),
                      "frames": len(cut), "size": os.path.getsize(dst),
                      "alpha_mean": round(float(cover), 3), "model": MODEL}))

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], crop=(len(sys.argv) < 4 or sys.argv[3] != "nocrop"))
