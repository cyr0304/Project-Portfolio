from pathlib import Path
from io import BytesIO
from zipfile import ZipFile
from PIL import Image, ImageDraw, ImageFont
import os
import struct
import winreg
from collections import Counter, deque

ROOT = Path(__file__).resolve().parents[1]
ROLES = [
    ('Arrow', '普通箭头'), ('Hand', '链接手势'), ('IBeam', '文本选择'), ('Crosshair', '精确选择'),
    ('AppStarting', '后台运行'), ('Wait', '忙碌'), ('Help', '帮助选择'), ('NWPen', '手写'),
    ('No', '不可用'), ('SizeNS', '上下调整'), ('SizeWE', '左右调整'), ('SizeNWSE', '斜向调整 ↘'),
    ('SizeNESW', '斜向调整 ↗'), ('SizeAll', '移动'), ('UpArrow', '候选选择'), ('Pin', '位置选择'),
    ('Person', '联系人'),
]

def riff_chunks(data):
    pos = 0
    while pos + 8 <= len(data):
        tag, length = struct.unpack_from('<4sI', data, pos)
        body = data[pos+8:pos+8+length]
        yield tag, body
        pos += 8 + length + length % 2

def load_cursor(data, target=32):
    count, = struct.unpack_from('<H',data,4)
    for idx in range(count):
        w,h,x,y,length,offset = struct.unpack_from('<BB2xHHII',data,6+16*idx)
        if w == target and h == target:
            bmp = data[offset:offset+length]
            header, width, height, planes, bits = struct.unpack_from('<IiiHH',bmp)
            assert (width,height,planes,bits) == (w,h*2,1,32)
            img = Image.frombytes('RGBA',(w,h),bmp[header:header+w*h*4],'raw','BGRA',0,-1)
            return img, (x,y)
    raise ValueError(f'No {target}x{target} cursor')

def load_ani(path, target=32):
    data = path.read_bytes()
    assert data[:4] == b'RIFF' and data[8:12] == b'ACON'
    for tag, body in riff_chunks(data[12:]):
        if tag == b'LIST' and body[:4] == b'fram':
            return [load_cursor(c,target) for t,c in riff_chunks(body[4:]) if t == b'icon']
    raise ValueError('No animation frames')

def read_active():
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r'Control Panel\Cursors') as reg:
        return {key:Path(os.path.expandvars(winreg.QueryValueEx(reg,key)[0])) for key,_ in ROLES}

def load_dot():
    with ZipFile(Path.home()/'Downloads'/'Dot-Windows-Cursors.zip') as z:
        return {Path(n).stem:Image.open(BytesIO(z.read(n))).convert('RGBA') for n in z.namelist() if '/PNG/' in n and n.endswith('.png')}

def opaque_components(image):
    w,h=image.size
    pix=image.load()
    remaining={(x,y) for x in range(w) for y in range(h) if pix[x,y][3] > 12}
    out=[]
    while remaining:
        q=deque([remaining.pop()])
        comp=set(q)
        while q:
            x,y=q.popleft()
            for dx,dy in ((-1,0),(1,0),(0,-1),(0,1),(1,1),(1,-1),(-1,1),(-1,-1)):
                p=(x+dx,y+dy)
                if p in remaining:
                    remaining.remove(p)
                    q.append(p)
                    comp.add(p)
        out.append(comp)
    return sorted(out,key=len,reverse=True)

def bbox(points):
    return min(x for x,y in points),min(y for x,y in points),1+max(x for x,y in points),1+max(y for x,y in points)

def explore():
    active=read_active()
    dot=load_dot()
    font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',16)
    sheet=Image.new('RGBA',(1020,740),'#F0EEF2')
    draw=ImageDraw.Draw(sheet)
    for i,(key,name) in enumerate(ROLES):
        anim=load_ani(active[key])
        original,hotspot=anim[0]
        x,y=12+(i%8)*126,190+i//8*139
        sheet.alpha_composite(original.resize((96,96),Image.Resampling.NEAREST),(x,y))
        draw.text((x,y+98),name,fill='#201425',font=font)
        draw.text((x,y+117),key,fill='#65485E',font=font)
        print(key,len(anim),hotspot,original.getbbox(),[(len(c),bbox(c)) for c in opaque_components(original)][:7],Counter(p for p in original.get_flattened_data() if p[3]>230).most_common(6))
    for i,(key,asset) in enumerate(dot.items()):
        asset.thumbnail((146,145),Image.Resampling.LANCZOS)
        sheet.alpha_composite(asset,(12+i*180,8))
        draw.text((12+i*180,154),key,font=font,fill='#201425')
    for i,frame in enumerate(range(0,48,5)):
        original=load_ani(active['Arrow'])[frame][0]
        x=12+i*99
        sheet.alpha_composite(original.resize((96,96),Image.Resampling.NEAREST),(x,615))
        draw.text((x,712),f'Arrow {frame}',font=font,fill='#201425')
    sheet.convert('RGB').save(ROOT/'work/assets-sheet.png')

if __name__ == '__main__':
    explore()
