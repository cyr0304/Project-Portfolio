from pathlib import Path
import argparse
import json
import shutil

from PIL import Image, ImageDraw
from cursor_sources import load_ani, load_cursor, read_active
from dot_review import BERRY
from refine_dot_scheme import update_ani
from verify_dot_normal_size import SIZES, bounds
from verify_resize_arrows import AXES, MASCOT_NEW, MASCOT_OLD, check_resize_arrows, main_shape
from windows_dot_scheme import read_manifest

SAMPLING=32

def arrow_ink(role,size,hotspot,shaft):
    ux,uy=AXES[role]
    nx,ny=-uy,ux
    multiplier=size/32
    cx,cy=hotspot[0]+.5,hotspot[1]+.5
    diagonal=role in ('SizeNWSE','SizeNESW')
    span=(13.3 if diagonal else 10.8)*multiplier
    head_length=(5.1 if diagonal else 5.4)*multiplier
    head_half_width=(3.25 if diagonal else 3.15)*multiplier
    shoulder=span-head_length
    mask=Image.new('L',(size*SAMPLING,size*SAMPLING))
    d=ImageDraw.Draw(mask)

    def coord(along,across):
        return (round((cx+ux*along+nx*across)*SAMPLING-.5),
                round((cy+uy*along+ny*across)*SAMPLING-.5))

    def polygon(profile):
        d.polygon([coord(a,n) for a,n in profile],fill=255)

    # The shaft meets the base of each triangular head slightly inside the fill.
    shaft_end=shoulder+.25*multiplier
    polygon([(-shaft_end,-shaft/2),(shaft_end,-shaft/2),
             (shaft_end,shaft/2),(-shaft_end,shaft/2)])
    for sign in (-1,1):
        polygon([(sign*span,0),(sign*shoulder,-head_half_width),(sign*shoulder,head_half_width)])
    alpha=mask.resize((size,size),Image.Resampling.BOX)
    image=Image.new('RGBA',(size,size),(*BERRY,255))
    image.putalpha(alpha)
    return image

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('target',type=Path)
    args=parser.parse_args()
    active=read_active()
    manifest,_,previous=read_manifest(active['IBeam'].parent)
    assert active==previous and manifest['scheme']=='Dot 莓粉'
    target=args.target.resolve()
    target.mkdir(parents=True,exist_ok=False)
    paths={r:target/f for r,f in manifest['files'].items()}
    reference={}
    for size in SIZES:
        text,hotspot=load_ani(previous['IBeam'],size)[0]
        ink=main_shape(text,MASCOT_OLD)
        line=ink.crop((0,hotspot[1],size,hotspot[1]+1))
        reference[size]=(sum(line.get_flattened_data())/255,text.crop(bounds(size,*MASCOT_OLD,12)))

    def render(role,content,size):
        original,hot=load_cursor(content,size)
        width,reference_dot=reference[size]
        image=Image.new('RGBA',original.size)
        arrow=arrow_ink(role,size,hot,width)
        image.alpha_composite(arrow)
        new_dot=MASCOT_NEW.get(role,MASCOT_OLD)
        sprite=reference_dot if role in MASCOT_NEW else original.crop(bounds(size,*MASCOT_OLD,12))
        location=bounds(size,*new_dot,12)[:2]
        assert not any(m[3]>=8 and a[3]>1 for m,a in
                       zip(sprite.get_flattened_data(),arrow.crop(bounds(size,*new_dot,12)).get_flattened_data())), (role,size,'arrow touches Dot')
        image.alpha_composite(sprite,location)
        return image

    for role,path in previous.items():
        if role in AXES:
            update_ani(path,paths[role],lambda content,size,index:render(role,content,size))
        else:
            shutil.copy2(path,paths[role])
    manifest['previous']={r:str(path) for r,path in previous.items()}
    manifest['resize_arrows']='long-heads-text-stem'
    (target/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    check_resize_arrows(previous,paths)

if __name__=='__main__':
    main()
