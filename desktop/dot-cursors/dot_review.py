from pathlib import Path
from collections import Counter
from PIL import Image, ImageDraw, ImageFont
from cursor_sources import ROOT, ROLES, load_ani, load_dot, read_active

BERRY = (189, 72, 120)
LIGHT = '#FAF8FA'
DARK = '#29212B'
TEXT = '#2A2029'
MUTED = '#715C6A'
LINE = '#E8DCE4'
FONT = Path('C:/Windows/Fonts/msyh.ttc')
BOLD = Path('C:/Windows/Fonts/msyhbd.ttc')
NATIVE = 32

def ink_to_berry(pixel):
    r,g,b,a = pixel
    if a == 0:
        return (0,0,0,0)
    return tuple(base + round((255-base)*channel/255) for base,channel in zip(BERRY,(r,g,b))) + (a,)

def small_mascot_template(originals):
    samples = [originals[k] for k in ('IBeam','No','SizeNS','SizeWE','Pin','Person')]
    out = Image.new('RGBA',(NATIVE,NATIVE))
    for y in range(15,31):
        for x in range(16,32):
            common = Counter(sample.getpixel((x,y)) for sample in samples).most_common(1)[0][0]
            out.putpixel((x,y),common)
    return out

def remove_mini(original, mascot):
    result = original.copy()
    for y in range(15,31):
        for x in range(16,32):
            pixel = original.getpixel((x,y))
            mr,mg,mb,ma = mascot.getpixel((x,y))
            if ma == 0:
                continue
            if abs(pixel[3]-ma) < 8 or ma >= 253:
                result.putpixel((x,y),(0,0,0,0))
                continue
            a = max(0, round(255*(pixel[3]-ma)/(255-ma)))
            if a < 9:
                result.putpixel((x,y),(0,0,0,0))
            else:
                rgb = [max(0,min(255,round((c*pixel[3]-m*ma)/a))) for c,m in zip(pixel[:3],(mr,mg,mb))]
                result.putpixel((x,y),(*rgb,a))
    return result

def hand_outline(original):
    result = Image.new('RGBA',original.size)
    cut = {11:19,12:19,13:18,14:18,15:18,16:17,17:17,18:16,19:13,20:13}
    for y in range(21):
        for x in range(cut.get(y,20)+1):
            result.putpixel((x,y),original.getpixel((x,y)))
    # The existing black mascot merged with this edge in the source bitmap.
    fringe = {
        (18,14):48, (17,15):194, (18,15):30, (16,16):244, (17,16):70,
        (16,17):125, (17,17):12, (14,18):169, (15,18):115, (16,18):20,
    }
    for point,a in fringe.items():
        result.putpixel(point,(0,0,0,a))
    return result

def create_pair(key, original, avatar, mini):
    if key == 'Arrow':
        body = original.copy()
        for y in range(14,32):
            for x in range(14 if y < 20 else 0,32):
                body.putpixel((x,y),(0,0,0,0))
        size, pos = 16, (14,14)
    elif key == 'Hand':
        body = hand_outline(original)
        size, pos = 15, (14,13)
    else:
        body = remove_mini(original,mini)
        size, pos = 12, (18,17)
        if key == 'SizeNWSE':
            for y in range(15,32):
                for x in range(16,32):
                    point = (22-x,22-y)
                    pixel = original.getpixel(point) if min(point)>=0 else (0,0,0,0)
                    body.putpixel((x,y),pixel)
    recolored = body.copy()
    recolored.putdata([ink_to_berry(pixel) for pixel in body.get_flattened_data()])
    result = Image.new('RGBA',(NATIVE,NATIVE))
    avatar_scaled = avatar.resize((size,size),Image.Resampling.LANCZOS)
    result.alpha_composite(avatar_scaled,pos)
    result.alpha_composite(recolored)
    return result, body

def create_board(originals, pairs, avatar):
    image = Image.new('RGBA',(1200,1122),'#FCF8FA')
    d = ImageDraw.Draw(image)
    def label(x,y,string,sz=20,color=TEXT,bold=False,anchor='lt'):
        d.text((x,y),string,fill=color,font=ImageFont.truetype(str(BOLD if bold else FONT),sz),anchor=anchor)
    def rectangle(bounds, fill, radius=16, outline=None):
        d.rounded_rectangle(bounds,radius,fill,outline,width=1)
    def sprite(key,x,y,scale=1,new=True):
        asset = (pairs if new else originals)[key]
        if scale != 1:
            asset = asset.resize((NATIVE*scale,NATIVE*scale),Image.Resampling.NEAREST)
        image.alpha_composite(asset,(x,y))

    label(44,40,'Dot 光标预览',46,bold=True)
    label(46,104,'保留当前光标轮廓与白色内填，替换右下角形象和原黑色描边。',20,MUTED)
    rectangle((916,42,1156,132),'#FFFFFF',19,LINE)
    image.alpha_composite(avatar.resize((62,62),Image.Resampling.LANCZOS),(927,55))
    d.ellipse((1001,69,1019,87),BERRY)
    label(1028,64,'莓粉取自 Dot',16,bold=True)
    label(1028,91,'#BD4878',15,MUTED)

    label(46,161,'普通箭头 · 改前与改后',23,bold=True)
    label(1155,168,'放大 4 倍  ·  右侧为 32 像素',15,MUTED,anchor='rt')
    for x, bg, title, color, sub, edge in (
        (44,'#FFFFFF','浅色背景',TEXT,MUTED,LINE),
        (607,DARK,'深色背景','#FCF2F8','#D7BED0',None),
    ):
        rectangle((x,200,x+549,448),bg,20,edge)
        label(x+19,215,title,18,color,True)
        label(x+93,418,'原样',16,sub,anchor='mt')
        label(x+301,418,'换上 Dot',16,color,True,anchor='mt')
        label(x+464,418,'32 px',16,sub,anchor='mt')
        if bg == DARK:
            d.line((x+182,255,x+182,404),fill='#544553',width=1)
            d.line((x+389,255,x+389,404),fill='#544553',width=1)
        else:
            d.line((x+182,255,x+182,404),fill=LINE,width=1)
            d.line((x+389,255,x+389,404),fill=LINE,width=1)
        sprite('Arrow',x+29,266,4,False)
        sprite('Arrow',x+237,266,4)
        sprite('Arrow',x+448,313)

    label(46,472,'当前光标的 17 种状态',23,bold=True)
    label(1155,478,'左侧原样  ·  右侧预览',15,MUTED,anchor='rt')
    for i,(key,title) in enumerate(ROLES):
        x=44+(i%6)*187
        y=512+(i//6)*174
        rectangle((x,y,x+177,y+158),'#FFFFFF',16,LINE)
        label(x+13,y+12,title,17,bold=True)
        sprite(key,x+12,y+55,2,False)
        d.line((x+85,y+58,x+85,y+114),fill=LINE,width=1)
        sprite(key,x+99,y+55,2)
        sprite(key,x+116,y+122)
    label(46,1057,'静态审稿图 · 每格下方的小图为 32 像素。',17,MUTED)
    label(46,1083,'Dot 沿用原头像的贝雷帽、单片镜和本身的配色。',17,MUTED)
    image.convert('RGB').save(ROOT/'outputs'/'Dot光标_外观审核.png',optimize=True)

def main():
    sources = read_active()
    originals = {key:load_ani(filename)[0][0] for key,filename in sources.items()}
    avatar = load_dot()['Dot-Avatar']
    assert BERRY == avatar.getpixel((290,415))[:3]
    avatar = avatar.crop(avatar.getbbox())
    mini = small_mascot_template(originals)
    pairs = {}
    for key,_ in ROLES:
        pairs[key], body = create_pair(key,originals[key],avatar,mini)
        hotspot = load_ani(sources[key])[0][1]
        assert pairs[key].size == (NATIVE,NATIVE)
        assert body.getpixel(hotspot) == originals[key].getpixel(hotspot)
        assert any(p[:3]==BERRY and p[3]>125 for p in pairs[key].get_flattened_data())
        assert any(p[:3]==(255,255,255) and p[3]==255 for p in body.get_flattened_data()) == any(
            ink_to_berry(p)==(255,255,255,255) for p in body.get_flattened_data()
        )
    create_board(originals,pairs,avatar)
    print(f'{len(pairs)} roles validated at {NATIVE} px and rendered. Berry color is sampled from the supplied avatar.')

if __name__ == '__main__':
    main()
