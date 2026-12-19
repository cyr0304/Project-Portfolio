"""Generate calligraphy title and seal textures (all procedural, no AI generation)."""
import os, math
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
from scipy import ndimage

ROOT = os.path.dirname(os.path.abspath(__file__))
FONTS = os.path.join(ROOT, "fonts")
ASSETS = os.path.join(ROOT, "assets")
os.makedirs(ASSETS, exist_ok=True)
W, H = 3840, 2160
rng = np.random.default_rng(20261214)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a + 1e-9), 0, 1)
    return t * t * (3 - 2 * t)


def noise_field(shape, sigma, seed, angle=0.0):
    r = np.random.default_rng(seed).standard_normal(shape).astype(np.float32)
    if angle != 0.0:
        # rotate around center by padding
        pad = int(max(shape) * 0.8)
        r = np.pad(r, ((pad, pad), (pad, pad)), mode="reflect")
        r = ndimage.rotate(r, angle, reshape=False, order=1, mode="reflect")
        sy, sx = int(shape[0] * 0.0), int(shape[1] * 0.0)
        cy, cx = r.shape[0] // 2, r.shape[1] // 2
        r = r[cy - shape[0] // 2: cy - shape[0] // 2 + shape[0], cx - shape[1] // 2: cx - shape[1] // 2 + shape[1]]
    if isinstance(sigma, tuple):
        g = ndimage.gaussian_filter(r, sigma=sigma, mode="reflect")
    else:
        g = ndimage.gaussian_filter(r, sigma=sigma, mode="reflect")
    g = (g - g.mean()) / (g.std() + 1e-9)
    return g


def fbm_field(shape, sigmas, seed, weights=None, angles=None):
    weights = weights or [1.0] * len(sigmas)
    angles = angles or [0.0] * len(sigmas)
    out = np.zeros(shape, np.float32)
    for i, (s, w, a) in enumerate(zip(sigmas, weights, angles)):
        out += w * noise_field(shape, s, seed + i * 101, a)
    out = (out - out.mean()) / (out.std() + 1e-9)
    return out


def norm01(z):
    return np.clip(z * 0.22 + 0.5, 0, 1)


# ---------------------------------------------------------------------------
# Glyph rendering and ink finishing
# ---------------------------------------------------------------------------
def glyph_mask(ch, font_path, font_size):
    font = ImageFont.truetype(font_path, font_size)
    # generous canvas then crop to ink bbox
    tmp = Image.new("L", (font_size * 3, font_size * 3), 0)
    d = ImageDraw.Draw(tmp)
    d.text((font_size, font_size), ch, font=font, fill=255)
    bbox = tmp.getbbox()
    return tmp.crop(bbox)


def make_ink_layer(mask_img, seed, dry_strength=1.0):
    """Return (alpha, ink_rgb) arrays for an ink-brushed glyph mask."""
    m = np.asarray(mask_img.convert("L"), np.float32) / 255.0
    h, w = m.shape
    inside = ndimage.distance_transform_edt(m > 0.35)
    outside = ndimage.distance_transform_edt(m <= 0.35)

    # rough, fibrous edges
    edge_n = fbm_field((h, w), [1.1, 2.6, 6.0], seed + 1, [0.55, 0.3, 0.15])
    edge_n2 = fbm_field((h, w), [1.4, 3.5], seed + 2)
    cov = np.clip((inside - 0.6 + edge_n * 1.6) / 2.2, 0, 1)
    cov = np.where(inside > 0, cov, 0.0)
    # halo of ink bleeding into the paper
    halo = np.exp(-outside / 5.5) * np.clip(0.55 + 0.45 * edge_n2, 0, 1.2) * (outside < 26)
    halo = halo * 0.34

    # flying-white (dry brush) streaks running across the strokes
    streak_a = noise_field((h, w), (2.0, 26.0), seed + 10, angle=-28)
    streak_b = noise_field((h, w), (2.8, 44.0), seed + 11, angle=22)
    streak_c = noise_field((h, w), (1.2, 60.0), seed + 12, angle=74)
    streaks = 0.55 * streak_a + 0.45 * streak_b + 0.30 * streak_c
    region = norm01(fbm_field((h, w), [38.0, 70.0], seed + 13))
    dry = smoothstep(1.22, 2.40, streaks + (region - 0.5) * 1.2 + 0.20)
    dry = dry * dry_strength
    # torn edges: a little extra crumbling where the brush ran dry
    crumbs = smoothstep(1.05, 1.9, fbm_field((h, w), [2.2, 5.0, 11.0], seed + 14)) * smoothstep(0.0, 5.0, inside) * (inside < 6)
    cov = cov * (1.0 - 0.90 * dry) * (1.0 - 0.55 * crumbs)
    halo = halo * (1.0 - 0.55 * dry) + outside * 0 + 0.0

    # ink density / wash variation
    wash = norm01(fbm_field((h, w), [16.0, 34.0, 80.0], seed + 20))
    pool = np.exp(-inside / 5.0)                          # pooled dark ink at the edges
    density = np.clip(0.93 + 0.10 * wash + 0.08 * pool + 0.04 * (1.0 - dry), 0, 1)
    density *= np.where(inside > 0, 1.0 - 0.06 * (1 - pool), 1.0)

    alpha = np.clip(cov * density + halo * (1.0 - cov) * 0.9, 0, 1)
    alpha = ndimage.gaussian_filter(alpha, 0.55)

    # ink colour: slightly warm lamp-black, lighter where the ink is thin
    base = np.array([0.0060, 0.0056, 0.0052], np.float32)
    tone = np.stack([base[0] * (0.8 + 0.5 * wash), base[1] * (0.8 + 0.45 * wash), base[2] * (0.8 + 0.4 * wash)], -1)
    rgb = tone
    return np.clip(alpha, 0, 1), rgb


def reveal_field(h, w, seed, mask_img=None):
    """Reveal order: glyph components (strokes) appear one after another, top to bottom;
    each large component is itself revealed along a wobbly top-left to bottom-right front."""
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    ty = yy / max(h - 1, 1)
    tx = xx / max(w - 1, 1)
    n = fbm_field((h, w), [26.0, 9.0], seed, [0.65, 0.35])
    if mask_img is None:
        order = 0.78 * ty + 0.16 * tx + 0.06 * n
        return ((order - order.min()) / (order.max() - order.min() + 1e-9)).astype(np.float32)
    m = np.asarray(mask_img.convert("L"), np.float32) / 255.0
    lab, nl = ndimage.label(m > 0.35)
    comps = []
    for i in range(1, nl + 1):
        ys, xs = np.where(lab == i)
        if len(ys) < 40:
            continue
        comps.append(dict(id=i, top=float(ys.min()), left=float(xs.min()), area=len(ys),
                          ys=ys, xs=xs, rmin=float(ys.min()), rmax=float(ys.max()),
                          cmin=float(xs.min()), cmax=float(xs.max())))
    comps.sort(key=lambda c: (c["top"], c["left"]))
    weights = np.array([math.sqrt(c["area"]) + 12.0 for c in comps], np.float32)
    weights = weights / weights.sum()
    order = np.zeros((h, w), np.float32)
    labeled = np.zeros((h, w), bool)
    cur = 0.0
    for wgt, c in zip(weights, comps):
        span = max(wgt * 0.97, 1e-3)
        a, b = cur, cur + span
        cur += wgt
        ry = (c["ys"] - c["rmin"]) / max(c["rmax"] - c["rmin"], 1.0)
        rx = (c["xs"] - c["cmin"]) / max(c["cmax"] - c["cmin"], 1.0)
        nn = n[c["ys"], c["xs"]]
        local = 0.70 * ry + 0.22 * rx + 0.06 * nn
        local = (local - local.min()) / (local.max() - local.min() + 1e-9)
        order[c["ys"], c["xs"]] = a + (b - a) * (0.08 + 0.90 * local)
        labeled[c["ys"], c["xs"]] = True
    # pixels not in a major component (fringe anti-aliasing, tiny flecks) inherit the nearest order
    if not labeled.all():
        idx = ndimage.distance_transform_edt(~labeled, return_distances=False, return_indices=True)
        order = order[idx[0], idx[1]]
    return np.clip(order, 0.0, 1.0).astype(np.float32)


def place_centered(canvas, img, cx, cy):
    canvas.paste(img, (int(cx - img.width / 2), int(cy - img.height / 2)))


def build_title():
    font_path = os.path.join(FONTS, "MaShanZheng-Regular.ttf")
    ink = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    rev = Image.new("L", (W, H), 0)
    # vertical composition framed by the ink ring; tile the glyphs from a fixed top
    specs = [
        ("墨", 700, 1895, 0.0, 101),
        ("龙", 700, 1895, 1.0, 202),
    ]
    glyphs = []
    for ch, size, cx, tilt, seed in specs:
        gm = glyph_mask(ch, font_path, size)
        glyphs.append((ch, cx, tilt, seed, gm))
    total_h = sum(g[4].height for g in glyphs) + 66
    top = (H - total_h) // 2 + 20
    y = top
    for gi, (ch, cx, tilt, seed, gm) in enumerate(glyphs):
        cy = y + gm.height // 2
        y += gm.height + 66
        # limit large dimensions
        alpha, rgb = make_ink_layer(gm, seed, dry_strength=1.0)
        h, w = alpha.shape
        rgba = np.zeros((h, w, 4), np.float32)
        # convert linear ink to 8-bit in a way that keeps alpha; RGB is linear
        rgba[..., :3] = np.clip(rgb, 0, 1) * 255.0
        rgba[..., 3] = np.clip(alpha, 0, 1) * 255.0
        gimg = Image.fromarray(np.clip(rgba, 0, 255).astype(np.uint8), "RGBA")
        if tilt != 0.0:
            gimg = gimg.rotate(-2.2, resample=Image.BICUBIC, expand=True, center=(w // 2, h // 2))
        place_centered(ink, gimg, cx, cy)
        rf_base = reveal_field(h, w, seed + 5, gm)
        off = 0.0 if gi == 0 else 0.52
        rf = (off + (0.44 if gi == 0 else 0.46) * rf_base) * 255.0
        rimg = Image.fromarray(rf.astype(np.uint8), "L")
        if tilt != 0.0:
            rimg = rimg.rotate(-2.2, resample=Image.BICUBIC, expand=True, center=(w // 2, h // 2))
        rlayer = Image.new("L", (W, H), 0)
        place_centered(rlayer, rimg, cx, cy)
        rev = Image.fromarray(np.maximum(np.asarray(rev), np.asarray(rlayer)).astype(np.uint8), "L")
    ink.save(os.path.join(ASSETS, "title_ink.png"))
    rev.save(os.path.join(ASSETS, "title_reveal.png"))
    print("title glyphs", ink.size, rev.size)


# ---------------------------------------------------------------------------
# Seal
# ---------------------------------------------------------------------------
def build_seal():
    S = 720
    # red field with slightly irregular boundary
    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    cx = cy = S / 2
    d = np.maximum(np.abs(xx - cx), np.abs(yy - cy))
    n = fbm_field((S, S), [18.0, 6.0, 1.8], 70, [0.6, 0.3, 0.1])
    edge = S / 2 - 26
    mask = np.clip((edge + n * 5.0 - d) / 3.0, 0, 1)

    # carved characters in paper colour (white-on-red intaglio seal)
    font_path = os.path.join(FONTS, "MaShanZheng-Regular.ttf")
    char_img = Image.new("L", (S, S), 0)
    fsize = 340
    for ch, ycen in (("墨", 222), ("龙", 500)):
        gm = glyph_mask(ch, font_path, fsize)
        # fit inside slot
        maxw = 470
        if gm.width > maxw:
            gm = gm.resize((maxw, int(gm.height * maxw / gm.width)), Image.LANCZOS)
        # thicken slightly like carved stone
        gm = gm.filter(ImageFilter.MaxFilter(5))
        char_img.paste(gm, (int(S / 2 - gm.width / 2), int(ycen - gm.height / 2)), gm)
    cm = np.asarray(char_img, np.float32) / 255.0
    # rough carved edges
    cn = fbm_field((S, S), [1.5, 4.0, 9.0], 71, [0.45, 0.35, 0.2])
    cm = np.clip((cm + cn * 0.10), 0, 1)
    carve = smoothstep(0.38, 0.56, ndimage.gaussian_filter(cm, 0.7))
    # thin carved border line
    border = np.clip(1.0 - np.abs(d - (edge - 22)) / 7.0, 0, 1)
    border *= np.clip(0.8 + n * 0.35, 0, 1)
    border = 1.0 - smoothstep(0.2, 0.6, 1.0 - border)

    # cinnabar paste texture and chip damage
    paste = norm01(fbm_field((S, S), [5.0, 14.0, 40.0], 72, [0.35, 0.35, 0.3]))
    chips = smoothstep(1.0, 1.75, fbm_field((S, S), [2.0, 5.0, 14.0], 73, [0.5, 0.3, 0.2]))
    chips *= 0.85
    carve_mask = np.clip(np.maximum(carve, border * 0.95), 0, 1)
    red_alpha = mask * (1.0 - carve_mask) * (1.0 - chips)
    red_alpha *= np.clip(0.80 + 0.28 * paste, 0, 1)
    # paper-coloured (carved) part stays visible only inside the seal silhouette
    white_alpha = mask * carve_mask * (1.0 - chips * 0.5)
    white_alpha *= np.clip(0.86 + 0.2 * paste, 0, 1)

    red = np.array([0.520, 0.021, 0.010], np.float32) * (0.80 + 0.35 * paste[..., None])
    red = red * np.array([1.0, 1.0, 1.0], np.float32)
    paper = np.array([0.865, 0.795, 0.660], np.float32) * (0.90 + 0.12 * paste[..., None])
    # compose straight alpha: paper carved parts over red field
    a_w = white_alpha
    a_r = red_alpha
    a_out = a_w + a_r * (1 - a_w)
    rgb = (paper * a_w[..., None] + red * (a_r * (1 - a_w))[..., None]) / np.maximum(a_out[..., None], 1e-6)
    rgba = np.concatenate([np.clip(rgb, 0, 1), np.clip(a_out, 0, 1)[..., None]], -1)
    img = Image.fromarray((rgba * 255 + 0.5).astype(np.uint8), "RGBA")
    # save at 2x for quality
    img.resize((S, S), Image.LANCZOS).save(os.path.join(ASSETS, "seal.png"))
    # carved-only alpha mask for stamp effects
    Image.fromarray((np.clip(carve_mask * mask, 0, 1) * 255).astype(np.uint8), "L").save(os.path.join(ASSETS, "seal_mask.png"))
    print("seal saved")


if __name__ == "__main__":
    build_title()
    build_seal()
    print("assets done")
