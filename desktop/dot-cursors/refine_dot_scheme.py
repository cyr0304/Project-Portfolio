from pathlib import Path
from math import floor, sqrt
import argparse
import json
import shutil

from cursor_sources import load_ani, load_cursor, load_dot, read_active, riff_chunks
from dot_review import create_pair
from build_dot_scheme import assemble, chunk, extract_arrow, extract_mini_role, mini_at_size, replace_planes
from verify_dot_refinement import ARROW, SIZES, THIN, approval_pixels, check_refinement
from windows_dot_scheme import read_manifest

STYLE = 'Dot 莓粉'
AXES = {
    'IBeam':((1,0),(0,1)),
    'SizeNS':((1,0),),
    'SizeWE':((0,1),),
    'SizeNWSE':((1/sqrt(2),-1/sqrt(2)),),
    'SizeNESW':((1/sqrt(2),1/sqrt(2)),),
}
INSET = {role:.34 for role in ('IBeam','SizeNS','SizeWE')}
INSET.update(SizeNWSE=.35,SizeNESW=.30)

def sample(alpha,size,x,y):
    l,t = floor(x),floor(y)
    u,v = x-l,y-t
    value = 0
    for px,wx in ((l,1-u),(l+1,u)):
        for py,wy in ((t,1-v),(t+1,v)):
            if 0<=px<size and 0<=py<size:
                value += alpha[px,py]*wx*wy
    return value

def narrow(body, role):
    size = body.width
    antialias = body.getchannel('A')
    old = antialias.load()
    result = body.copy()
    adjusted = result.load()
    distance = INSET[role] * size/32
    for y in range(size):
        for x in range(size):
            if not old[x,y]:
                continue
            a = old[x,y]
            for ux,uy in AXES[role]:
                dx,dy = ux*distance,uy*distance
                a = min(a,sample(old,size,x-dx,y-dy),sample(old,size,x+dx,y+dy))
            if a<1:
                adjusted[x,y]=(0,0,0,0)
            else:
                adjusted[x,y]=(*adjusted[x,y][:3],round(a))
    return result

def outline(role,size,original,template,avatar):
    if size==32:
        return create_pair(role,original,avatar,template)[1]
    if role==ARROW:
        return extract_arrow(original)
    return extract_mini_role(original,template,role=='SizeNWSE')

def erase_beret(image,base,approval):
    result = image.copy()
    box = approval.getbbox()
    for y in range(box[1],box[3]):
        for x in range(box[0],box[2]):
            if approval.getpixel((x,y))[3]>=8 and base.getpixel((x,y))==(255,255,255,255):
                result.putpixel((x,y),(255,255,255,255))
    return result

def update_ani(path,target,transform):
    payload = path.read_bytes()
    chunks = []
    for tag,data in riff_chunks(payload[12:]):
        if tag==b'LIST' and data[:4]==b'fram':
            frames = [chunk(k,replace_planes(content,{s:transform(content,s,index) for s in SIZES}))
                      for index,(k,content) in enumerate(riff_chunks(data[4:]))]
            chunks.append(chunk(tag,b'fram'+b''.join(frames)))
        else:
            chunks.append(chunk(tag,data))
    target.write_bytes(chunk(b'RIFF',b'ACON'+b''.join(chunks)))

def main():
    p = argparse.ArgumentParser()
    p.add_argument('target',type=Path)
    args = p.parse_args()
    active = read_active()
    previous_manifest,sources,previous = read_manifest(active[ARROW].parent)
    assert active == previous
    active_before = previous_manifest['normal']
    assert active_before == 'B · 斜戴贝雷帽', f'Unexpected previous arrow: {active_before}'
    original = {s:{r:load_ani(path,s)[0][0] for r,path in sources.items()} for s in SIZES}
    templates = {s:mini_at_size(original[s],s) for s in SIZES}
    approved = {s:approval_pixels(s) for s in SIZES}
    avatar = load_dot()['Dot-Avatar']
    avatar = avatar.crop(avatar.getbbox())
    target=args.target.resolve()
    target.mkdir(parents=True,exist_ok=False)
    before = {r:{s:outline(r,s,original[s][r],templates[s],avatar) for s in SIZES} for r in (*THIN,ARROW)}
    after = {r:{s:assemble(narrow(before[r][s],r),r,avatar,None) for s in SIZES} for r in THIN}
    filenames = previous_manifest['files']
    for role,f in previous.items():
        out = target/filenames[role]
        if role==ARROW:
            def arrow(content,size,index):
                return erase_beret(load_cursor(content,size)[0],before[ARROW][size],approved[size])
            update_ani(f,out,arrow)
        elif role in THIN:
            update_ani(f,out,lambda content,size,index:after[role][size])
        else:
            shutil.copy2(f,out)
    metadata = {
        'scheme':STYLE,
        'files':filenames,
        'sources':{r:str(p) for r,p in sources.items()},
        'previous':{r:str(p) for r,p in previous.items()},
        'normal':'纯白',
    }
    (target/'manifest.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2),encoding='utf-8')
    check_refinement(sources,previous,{r:target/f for r,f in filenames.items()})

if __name__ == '__main__':
    main()
