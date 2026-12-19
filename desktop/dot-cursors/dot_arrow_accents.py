from PIL import Image, ImageChops, ImageDraw, ImageFont
from dot_review import BERRY, DARK, FONT, BOLD, LINE, MUTED, TEXT, create_pair, small_mascot_template
from cursor_sources import ROOT, load_ani, load_dot, read_active

SCALE = 32
VARIANTS = [
    ('原样', '纯白内填'),
    ('A  莓粉单点', '一颗小圆点'),
    ('B  错落双点', '一大一小，沿对角线'),
    ('C  四芒微光', '小星芒，尖端更淡'),
    ('D  斜向短线', '细圆头，顺着箭身'),
]

def overlay_for(option):
    high = Image.new('L',(32*SCALE,32*SCALE))
    draw = ImageDraw.Draw(high)
    def point(xy):
        return tuple(round(coord*SCALE) for coord in xy)
    def circle(x,y,r,alpha):
        draw.ellipse(point((x-r,y-r,x+r,y+r)),fill=alpha)
    if option == 1:
        circle(7.1,10.15,1.02,220)
    elif option == 2:
        circle(6.2,9.35,.9,216)
        circle(8.25,11.15,.64,154)
    elif option == 3:
        points = [
            (7.13,7.98),(7.55,9.72),(8.98,10.16),(7.56,10.59),
            (7.13,12.32),(6.7,10.59),(5.27,10.16),(6.7,9.72),
        ]
        draw.polygon([point(xy) for xy in points],fill=218)
    elif option == 4:
        ends = ((6.12,9.22),(8.28,11.12))
        draw.line(tuple(point(p) for p in ends),fill=191,width=round(.78*SCALE))
        for x,y in ends:
            circle(x,y,.39,191)
    return high.resize((32,32),Image.Resampling.LANCZOS)

def main():
    originals = {key:load_ani(path)[0][0] for key,path in read_active().items()}
    avatar = load_dot()['Dot-Avatar']
    base, body = create_pair('Arrow',originals['Arrow'],avatar.crop(avatar.getbbox()),small_mascot_template(originals))
    variants = []
    for option in range(len(VARIANTS)):
        mask = overlay_for(option)
        for y in range(32):
            for x in range(32):
                if body.getpixel((x,y)) != (255,255,255,255) or mask.getpixel((x,y)) < 6:
                    mask.putpixel((x,y),0)
        detail = Image.new('RGBA',(32,32),(*BERRY,255))
        detail.putalpha(mask)
        version = Image.alpha_composite(base,detail)
        changed = {xy for xy in ((x,y) for y in range(32) for x in range(32))
                   if base.getpixel(xy) != version.getpixel(xy)}
        assert (not changed) if option == 0 else 1 < len(changed) <= 16
        assert all(body.getpixel(xy)==(255,255,255,255) for xy in changed)
        print(f'{VARIANTS[option][0]}: {len(changed)} white-fill pixels changed')
        variants.append(version)

    card_w = 216
    board = Image.new('RGBA',(1180,647),'#FCF8FA')
    d = ImageDraw.Draw(board)

    def txt(x,y,label,sz,color=TEXT,bold=False,align='lt'):
        d.text((x,y),label,fill=color,font=ImageFont.truetype(str(BOLD if bold else FONT),sz),anchor=align)

    txt(34,37,'普通箭头的微点缀',43,bold=True)
    txt(36,98,'在白色内填中央加一点莓粉，保持箭头轮廓与 Dot 形象。',20,MUTED)
    txt(1142,103,'点缀色  #BD4878',16,MUTED,align='rt')

    for idx,((name,sub),cursor) in enumerate(zip(VARIANTS,variants)):
        x = 34+idx*224
        d.rounded_rectangle((x,155,x+card_w,550),19,fill='#FFFFFF',outline=LINE)
        txt(x+15,178,name,22,bold=True)
        txt(x+15,213,sub,16,MUTED)
        d.rounded_rectangle((x+12,255,x+card_w-12,440),13,fill='#F4EFF3')
        enlarged = cursor.resize((160,160),Image.Resampling.NEAREST)
        board.alpha_composite(enlarged,(x+28,269))
        d.rounded_rectangle((x+12,459,x+105,527),10,fill='#F4EFF3')
        d.rounded_rectangle((x+111,459,x+card_w-12,527),10,fill=DARK)
        board.alpha_composite(cursor,(x+42,477))
        board.alpha_composite(cursor,(x+142,477))

    txt(36,576,'上方为 5 倍放大图，下方为浅底和深底的 32 像素原尺寸。',18,MUTED)
    path = ROOT/'outputs'/'Dot光标_箭头微点缀对照.png'
    board.convert('RGB').save(path,optimize=True)
    with Image.open(path) as result:
        assert result.size == (1180,647)
        result.verify()

if __name__ == '__main__':
    main()
