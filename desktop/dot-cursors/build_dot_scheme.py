from collections import Counter
from pathlib import Path
from PIL import Image
import argparse
import json
import struct

from cursor_sources import ROLES, load_cursor, load_dot, read_active, riff_chunks
from dot_review import create_pair, hand_outline, ink_to_berry, small_mascot_template
from dot_signature_review import mark
from verify_dot_scheme import check, inspect

SCHEME = 'Dot 莓粉 · 贝雷帽'
SIZES = (32,48,64)
NATIVE = 32
CLEAR = (0,0,0,0)

def chunk(tag, body):
    return struct.pack('<4sI',tag,len(body)) + body + b'\0'*(len(body)%2)

def replace_planes(icon, images):
    out = bytearray(icon)
    count, = struct.unpack_from('<H',icon,4)
    assert count == len(SIZES)
    for i in range(count):
        w,h,x,y,length,offset = struct.unpack_from('<BB2xHHII',icon,6+16*i)
        dib_size,width,doubled_height,planes,bits,compression = struct.unpack_from('<IiiHHI',icon,offset)
        assert (dib_size,width,doubled_height,planes,bits,compression)==(40,w,h*2,1,32,0)
        start = offset + dib_size
        at_mask = start + w*h*4
        assert (w,h) == images[w].size
        out[start:at_mask] = images[w].tobytes('raw','BGRA',0,-1)
        stride = ((w+31)//32)*4
        assert length == dib_size + w*h*4 + stride*h
        mask = bytearray(stride*h)
        opacity = images[w].getchannel('A').load()
        for py in range(h):
            row = (h-1-py)*stride
            for px in range(w):
                if opacity[px,py] == 0:
                    mask[row+px//8] |= 128 >> (px % 8)
        out[at_mask:at_mask+len(mask)] = mask
    return bytes(out)

def mini_at_size(originals,size):
    if size == NATIVE:
        return small_mascot_template(originals)
    samples = [originals[k].load() for k in ('IBeam','No','SizeNS','SizeWE','Pin','Person')]
    shot = Image.new('RGBA',(size,size))
    scale = size / NATIVE
    for y in range(round(14.5*scale),size):
        for x in range(round(15.5*scale),size):
            winner,n = Counter(pix[x,y] for pix in samples).most_common(1)[0]
            if n >= 3:
                shot.putpixel((x,y),winner)
    return shot

def extract_mini_role(original, template, diagonal=False):
    size = original.width
    scale = size/NATIVE
    body = original.copy()
    ink = body.load()
    reference = template.load()
    for y in range(round(14.5*scale),size):
        for x in range(round(15.5*scale),size):
            mr,mg,mb,ma = reference[x,y]
            if diagonal and y >= round(15*scale) and x >= round(16*scale):
                point = (round(22*scale)-x,round(22*scale)-y)
                ink[x,y] = original.getpixel(point) if min(point)>=0 else CLEAR
                continue
            if not ma:
                continue
            r,g,b,a = ink[x,y]
            if abs(a-ma) < 8 or ma >= 253:
                ink[x,y] = CLEAR
                continue
            opacity = max(0,round(255*(a-ma)/(255-ma)))
            if opacity < 9:
                ink[x,y] = CLEAR
            else:
                keep = [max(0,min(255,round((c*a-m*ma)/opacity))) for c,m in zip((r,g,b),(mr,mg,mb))]
                ink[x,y] = (*keep,opacity)
    return body

def extract_arrow(original):
    size = original.width
    scale = size / NATIVE
    body = original.copy()
    body.paste(CLEAR,(round(14.0*scale),round(14.0*scale),size,size))
    body.paste(CLEAR,(0,round(20*scale),size,size))
    return body

def extract_hand(original,guide):
    size = original.width
    scale = size/NATIVE
    if size == NATIVE:
        return guide
    body = original.copy()
    sampled = guide.resize((size,size),Image.Resampling.LANCZOS)
    start_y = round(12.25*scale)
    start_x = round(12.8*scale)
    body.paste(CLEAR,(0,round(20*scale),size,size))
    for y in range(start_y,round(20*scale)):
        for x in range(start_x,size):
            u,v = (x+.5)/scale,(y+.5)/scale
            limit = 18.2 if v < 14.5 else 17.1-(v-14.5)*.82
            if u < limit-.72:
                continue
            patch = sampled.getpixel((x,y))
            if u >= limit+.22:
                body.putpixel((x,y),patch if patch[3]>=8 else CLEAR)
                continue
            existing = original.getpixel((x,y))
            factor = (u-(limit-.72))/.94
            body.putpixel((x,y),tuple(round(a+(b-a)*factor) for a,b in zip(existing,patch)))
    return body

def blink_avatar(open_eyes):
    closed = open_eyes.copy()
    for x0,x1,left,right in ((153,207,151,208),(310,361,308,363)):
        for y in range(242,290):
            for x in range(x0,x1):
                pixel = open_eyes.getpixel((x,y))
                shade = max(0,min(1,(115-pixel[0])/55))
                lower_lid = max(0,min(1,(y-246)/5))
                amount = shade*lower_lid
                if not amount:
                    continue
                left_color = open_eyes.getpixel((left,y))
                right_color = open_eyes.getpixel((right,y))
                blend = (x-x0)/(x1-x0)
                texture = tuple(a+(b-a)*blend for a,b in zip(left_color,right_color))
                closed.putpixel((x,y),tuple(round(a+(b-a)*amount) for a,b in zip(pixel,texture)))
    return closed

def add_beret(arrow, white, design):
    pixels = design.load()
    region = (round(3*arrow.width/NATIVE),round(6*arrow.width/NATIVE),
              round(12*arrow.width/NATIVE),round(16*arrow.width/NATIVE))
    layer = Image.new('RGBA',arrow.size)
    for y in range(region[1],region[3]):
        for x in range(region[0],region[2]):
            if pixels[x,y][3]>=8 and white.getpixel((x,y)) == (255,255,255,255):
                layer.putpixel((x,y),pixels[x,y])
    return Image.alpha_composite(arrow,layer)

def assemble(body, role, face, beret, shift=0):
    size = body.width
    scale = size / NATIVE
    box = {'Arrow':(16,14,14), 'Hand':(15,14,13)}.get(role,(12,18,17))
    width,left,top = box
    rgba = Image.new('RGBA',(size,size))
    face = face.resize((round(width*scale),round(width*scale)),Image.Resampling.LANCZOS)
    rgba.alpha_composite(face,(round(left*scale),round((top+shift)*scale)))
    ink = body.copy()
    ink.putdata([ink_to_berry(pixel) for pixel in body.get_flattened_data()])
    rgba.alpha_composite(ink)
    if role == 'Arrow':
        rgba = add_beret(rgba,body,beret)
    return rgba

def render_roles(sources, target):
    first = {key:inspect(file)[1][0] for key,file in sources.items()}
    original = {size:{r:load_cursor(f,size)[0] for r,f in first.items()} for size in SIZES}
    mini = {size:mini_at_size(original[size],size) for size in SIZES}
    hand_guide = hand_outline(original[32]['Hand'])
    reference_body = {role:create_pair(role,image, load_dot()['Dot-Avatar'],mini[32])[1]
                      for role,image in original[32].items() if role not in ('Wait','AppStarting')}
    avatar = load_dot()['Dot-Avatar']
    crop = avatar.getbbox()
    closed = blink_avatar(avatar)
    faces = {strength:Image.blend(avatar,closed,strength).crop(crop) for strength in (0,.55,1)}
    berets = {size:mark(1).resize((size,size),Image.Resampling.LANCZOS) for size in SIZES}

    target.mkdir(parents=True,exist_ok=False)
    filenames = {}
    for role,_ in ROLES:
        source = sources[role]
        payload = source.read_bytes()
        sections = []
        cache = {}
        for tag,body in riff_chunks(payload[12:]):
            if tag != b'LIST' or body[:4] != b'fram':
                sections.append(chunk(tag,body))
                continue
            frames = []
            for n,(frame_tag,icon) in enumerate(riff_chunks(body[4:])):
                assert frame_tag == b'icon'
                shift = -.5 if role=='Hand' and 13<=n<=29 else 0
                strength = 0
                if role=='Arrow':
                    strength = 1 if 41<=n<=43 else .55 if n in (40,44) else 0
                elif role=='Hand':
                    strength = 1 if n in (2,3) else .55 if n in (1,4) else 0
                if role in ('Arrow','Hand'):
                    key = (role,shift,strength)
                else:
                    key = (role,n)
                if key not in cache:
                    output = {}
                    for size in SIZES:
                        if size==32 and role in reference_body:
                            shape = reference_body[role]
                        elif role=='Arrow':
                            shape = extract_arrow(original[size][role])
                        elif role=='Hand':
                            shape = extract_hand(original[size][role],hand_guide)
                        else:
                            picture = load_cursor(icon,size)[0]
                            if size==32:
                                shape = create_pair(role,picture,avatar,mini[size])[1]
                            else:
                                shape = extract_mini_role(picture,mini[size],role=='SizeNWSE')
                        output[size] = assemble(shape,role,faces[strength],berets[size],shift)
                    cache[key] = output
                frames.append(chunk(frame_tag,replace_planes(icon,cache[key])))
            sections.append(chunk(tag,b'fram'+b''.join(frames)))
        filenames[role] = role.lower()+'.ani'
        (target/filenames[role]).write_bytes(chunk(b'RIFF',b'ACON'+b''.join(sections)))
    manifest = {
        'scheme':SCHEME,
        'files':filenames,
        'sources':{r:str(f) for r,f in sources.items()},
        'normal':'B · 斜戴贝雷帽',
    }
    (target/'manifest.json').write_text(json.dumps(manifest,indent=2,ensure_ascii=False),encoding='utf-8')
    check(sources,{role:target/name for role,name in filenames.items()})

def main():
    p = argparse.ArgumentParser()
    p.add_argument('target',type=Path)
    args = p.parse_args()
    sources = read_active()
    render_roles(sources,args.target.resolve())

if __name__ == '__main__':
    main()
