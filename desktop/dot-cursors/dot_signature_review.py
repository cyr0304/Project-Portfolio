from PIL import Image, ImageDraw, ImageFont
from cursor_sources import ROOT, load_ani, load_dot, read_active
from dot_review import BERRY, DARK, FONT, BOLD, LINE, MUTED, TEXT, create_pair, small_mascot_template

INK = '#963659'
ROSE = '#E77AA4'
CROWN = '#DF6797'
DUST = '#BC4B77'
DETAIL_SCALE = 32
TITLE = '#2C1E29'
FILL = '#F5EBF1'
CONCEPTS = [
    ('A', '垂链单片镜', '镜圈留白，垂线顺着箭头斜向收尾。'),
    ('B', '斜戴贝雷帽', '用帽顶小揪和斜帽檐画出 Dot 的侧影。'),
    ('C', '半眯眼', '左边压低眼皮，右边留一圈单片镜。'),
]

def point(x,y):
    return int(round(x*DETAIL_SCALE)), int(round(y*DETAIL_SCALE))

def trace(start, curves):
    samples = [start]
    x0,y0 = start
    for x1,y1,x2,y2,x3,y3 in curves:
        for step in range(1,15):
            t = step / 14
            u = 1-t
            x = u**3*x0 + 3*u*u*t*x1 + 3*u*t*t*x2 + t**3*x3
            y = u**3*y0 + 3*u*u*t*y1 + 3*u*t*t*y2 + t**3*y3
            samples.append((x,y))
        x0,y0 = x3,y3
    return samples

def ellipse(draw, x0,y0,x1,y1,fill=None,outline=None,width=1):
    draw.ellipse((*point(x0,y0),*point(x1,y1)),fill,outline,round(width*DETAIL_SCALE))

def stroke(draw, points, color, width):
    draw.line([point(*p) for p in points],fill=color,width=round(width*DETAIL_SCALE),joint='curve')
    r = width/2
    for x,y in (points[0],points[-1]):
        ellipse(draw,x-r,y-r,x+r,y+r,fill=color)

def paint(draw, start, curves, color):
    draw.polygon([point(*p) for p in trace(start,curves)],fill=color)

def mark(index):
    detail = Image.new('RGBA',(32*DETAIL_SCALE,32*DETAIL_SCALE))
    draw = ImageDraw.Draw(detail)
    if index == 0:
        stroke(draw, trace((8.23,10.72),[(8.41,12.02,8.82,13.11,9.72,13.34)]),INK,.84)
        ellipse(draw,4.77,8.25,8.87,12.22,outline=INK,width=.88)
        stroke(draw, trace((5.67,9.48),[(5.88,9.14,6.09,9.03,6.48,8.96)]),ROSE,.45)
    elif index == 1:
        paint(draw,(4.52,11.10),[
            (4.35,10.27,5.46,9.04,6.85,8.47),
            (8.05,8.00,9.27,8.35,9.78,9.32),
            (10.04,9.85,10.03,10.27,9.66,10.54),
            (9.18,10.84,8.08,10.64,7.27,10.92),
            (6.26,11.24,5.92,12.18,5.15,12.03),
            (4.84,11.96,4.61,11.56,4.52,11.10),
        ],CROWN)
        paint(draw,(4.62,11.02),[
            (5.18,11.55,6.07,10.80,6.96,10.49),
            (8.06,10.11,9.14,10.44,9.79,9.99),
            (9.84,10.36,9.68,10.63,9.30,10.76),
            (8.72,10.92,7.98,10.86,7.32,11.08),
            (6.31,11.42,5.86,12.13,5.17,12.08),
            (4.83,12.02,4.58,11.46,4.62,11.02),
        ],INK)
        stroke(draw, trace((5.22,10.45),[(5.82,9.74,6.42,9.32,7.35,9.01)]),ROSE,.50)
        stroke(draw, [(7.68,8.52),(7.93,7.92)],DUST,.68)
    else:
        ellipse(draw,7.10,8.97,10.66,12.70,outline=DUST,width=.73)
        stroke(draw, trace((7.81,10.44),[(8.21,10.22,8.82,10.24,9.88,10.40)]),INK,.68)
        stroke(draw, trace((8.92,10.69),[(8.87,11.22,8.82,11.47,8.68,11.61)]),INK,.67)
        stroke(draw, trace((4.77,10.49),[(5.18,10.20,5.69,10.13,6.42,10.30)]),INK,.83)
        stroke(draw, trace((5.66,10.59),[(5.62,10.98,5.65,11.28,5.52,11.49)]),INK,.70)
    return detail

def create_version(base, white, design):
    mark_native = design.resize(base.size,Image.Resampling.LANCZOS)
    for y in range(32):
        for x in range(32):
            if white.getpixel((x,y)) != (255,255,255,255) or mark_native.getpixel((x,y))[3]<8:
                mark_native.putpixel((x,y),(0,0,0,0))
    combined = Image.alpha_composite(base,mark_native)
    changed = mark_native.getbbox()
    assert changed and 4 <= changed[0] < changed[2] <= 12 and 7 <= changed[1] < changed[3] <= 15
    for y in range(32):
        for x in range(32):
            if combined.getpixel((x,y)) != base.getpixel((x,y)):
                assert white.getpixel((x,y)) == (255,255,255,255)
    return combined

def make_board(avatar, entries):
    board = Image.new('RGBA',(1180,694),'#FCF8FA')
    d = ImageDraw.Draw(board)

    def txt(x,y,label,size,color=TITLE,bold=False,anchor='lt'):
        d.text((x,y),label,fill=color,font=ImageFont.truetype(str(BOLD if bold else FONT),size),anchor=anchor)

    def box(coords, color, radius=14, outline=None):
        d.rounded_rectangle(coords,radius,fill=color,outline=outline,width=1)

    txt(37,36,'Dot 的三个小签名',43,bold=True)
    txt(39,99,'从头像里提炼三个特征，放在普通箭头的白色区域中央。',20,MUTED)
    box((897,37,1144,127),'#FFFFFF',18,LINE)
    board.alpha_composite(avatar.resize((66,66),Image.Resampling.LANCZOS),(913,49))
    txt(993,58,'Dot 头像原图',20,bold=True)
    txt(993,91,'贝雷帽 · 单片镜',16,MUTED)

    for idx,((code,name,caption),(cursor,large_mark)) in enumerate(zip(CONCEPTS,entries)):
        x = 35+idx*375
        box((x,151,x+360,610),'#FFFFFF',18,LINE)
        txt(x+15,170,code,18,INK,True)
        txt(x+44,166,name,27,bold=True)
        txt(x+16,211,caption,17,MUTED)

        box((x+14,251,x+346,460),FILL,14)
        full = cursor.resize((192,192),Image.Resampling.NEAREST)
        board.alpha_composite(full,(x+9,260))
        d.line((x+207,271,x+207,441),fill='#E6D7E1')
        box((x+227,288,x+327,391),'#FCF8FA',14)
        crop = large_mark.crop(large_mark.getbbox())
        crop.thumbnail((68,68),Image.Resampling.LANCZOS)
        board.alpha_composite(crop,(x+277-crop.width//2,339-crop.height//2))
        txt(x+277,415,'图案细节',15,MUTED,anchor='mt')

        box((x+14,479,x+174,560),FILL,12)
        box((x+186,479,x+346,560),DARK,12)
        board.alpha_composite(cursor,(x+78,503))
        board.alpha_composite(cursor,(x+250,503))
        txt(x+180,577,'32 px 原尺寸',15,MUTED,anchor='mt')
    txt(36,636,'大图为 6 倍放大，下面两格是浅色和深色背景下的原尺寸。',17,MUTED)
    out = ROOT/'outputs'/'Dot光标_三个小签名.png'
    board.convert('RGB').save(out,optimize=True)
    with Image.open(out) as image:
        assert image.size == board.size
        image.verify()

def main():
    originals = {key:load_ani(path)[0][0] for key,path in read_active().items()}
    avatar = load_dot()['Dot-Avatar']
    avatar = avatar.crop(avatar.getbbox())
    base, white = create_pair('Arrow',originals['Arrow'],avatar,small_mascot_template(originals))
    entries = []
    for idx in range(len(CONCEPTS)):
        large = mark(idx)
        version = create_version(base,white,large)
        changed_count = sum(a != b for a,b in zip(version.get_flattened_data(),base.get_flattened_data()))
        assert changed_count > 10
        print(CONCEPTS[idx][1],changed_count)
        entries.append((version,large))
    make_board(avatar,entries)

if __name__ == '__main__':
    main()
