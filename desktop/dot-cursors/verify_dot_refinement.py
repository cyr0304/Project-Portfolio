from pathlib import Path
from PIL import Image
import argparse
import json
from cursor_sources import load_cursor
from dot_signature_review import mark
from verify_dot_scheme import inspect

ARROW = 'Arrow'
THIN = {
    'IBeam':(6,2,17,19), 'SizeNS':(8,1,15,21), 'SizeWE':(1,8,21,15),
    'SizeNWSE':(3,3,17,17), 'SizeNESW':(3,4,19,19),
}
SIZES = (32,48,64)

def approval_pixels(size):
    return mark(1).resize((size,size),Image.Resampling.LANCZOS)

def count_alpha(image,roi):
    s = image.width/32
    gray = image.crop(tuple(round(x*s) for x in roi)).getchannel('A')
    return sum(gray.get_flattened_data())

def check_refinement(sources, previous, current):
    assert set(sources) == set(previous) == set(current) and len(current) == 17
    changed_roles = set(THIN) | {ARROW}
    for role in (ARROW,*THIN):
        meta,frames = inspect(current[role])
        previous_meta,previous_frames = inspect(previous[role])
        assert meta==previous_meta and len(frames)==len(previous_frames), role
        for old,new in zip(previous_frames,frames):
            assert old[:54]==new[:54], (role,'size or hotspot changed')
        if role == ARROW:
            _,source_frames = inspect(sources[role])
            for size in SIZES:
                approved = approval_pixels(size)
                reference,_ = load_cursor(source_frames[0],size)
                actual_white = (255,255,255,255)
                eligible = [(x,y) for y in range(size) for x in range(size)
                            if approved.getpixel((x,y))[3]>=8 and reference.getpixel((x,y))==actual_white]
                for old,new in zip(previous_frames,frames):
                    a,_ = load_cursor(old,size)
                    b,_ = load_cursor(new,size)
                    delta = {(x,y) for y in range(size) for x in range(size)
                             if a.getpixel((x,y)) != b.getpixel((x,y))}
                    assert delta, (role,size,'the approved beret is still present')
                    assert delta == {xy for xy in eligible if a.getpixel(xy)!=actual_white}, (role,size,'unexpected changed pixels')
                    assert all(b.getpixel(xy)==actual_white for xy in eligible), (role,size,'interior is not white')
        else:
            percentages = []
            for size in SIZES:
                before,hot = load_cursor(previous_frames[0],size)
                after,_ = load_cursor(frames[0],size)
                ratio = count_alpha(after,THIN[role])/count_alpha(before,THIN[role])
                assert .64 <= ratio <= .86, (role,size,f'{ratio:.1%} opacity-area ratio')
                companion_area = tuple(round(n*size/32) for n in (18,23,32,32))
                assert before.crop(companion_area).tobytes() == after.crop(companion_area).tobytes(), (role,size,'mascot changed')
                assert after.getpixel(hot)[3] >= 165, (role,size,'hotspot stroke became weak')
                percentages.append(f'{100*(1-ratio):.0f}%')
            print(f'{role}: reduced visual ink by {", ".join(percentages)} at 32/48/64 px')
    for role in set(current)-changed_roles:
        assert current[role].read_bytes()==previous[role].read_bytes(), (role,'unrequested change')
    print('Verified: white arrow at all frames, 5 thinner roles, all 11 other files identical.')

def parse(folder):
    manifest=json.loads((folder/'manifest.json').read_text(encoding='utf-8'))
    return ({k:Path(p) for k,p in manifest['sources'].items()},
            {k:folder/v for k,v in manifest['files'].items()})

def main():
    p=argparse.ArgumentParser()
    p.add_argument('before',type=Path)
    p.add_argument('after',type=Path)
    args=p.parse_args()
    src,previous=parse(args.before)
    _,current=parse(args.after)
    check_refinement(src,previous,current)

if __name__=='__main__':
    main()
