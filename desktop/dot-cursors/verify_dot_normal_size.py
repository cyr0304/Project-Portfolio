from pathlib import Path
import argparse
import json
from cursor_sources import load_cursor
from verify_dot_scheme import inspect

SIZES = (32,48,64)

def bounds(size,x,y,side):
    scale = size/32
    left,top = round(x*scale),round(y*scale)
    width = round(side*scale)
    return (left,top,left+width,top+width)

def check_smaller_dot(previous,current):
    assert set(previous)==set(current) and len(current)==17
    before_meta,before_frames=inspect(previous['Arrow'])
    after_meta,after_frames=inspect(current['Arrow'])
    _,ibeam=inspect(current['IBeam'])
    assert before_meta==after_meta and len(before_frames)==len(after_frames)
    for size in SIZES:
        text, _ = load_cursor(ibeam[0],size)
        same_size = text.crop(bounds(size,18,17,12))
        for index,(before_frame,after_frame) in enumerate(zip(before_frames,after_frames)):
            before,old_hotspot=load_cursor(before_frame,size)
            after,hotspot=load_cursor(after_frame,size)
            assert before_frame[:54]==after_frame[:54] and old_hotspot==hotspot
            area=bounds(size,16,16,12)
            tile=after.crop(area)
            if index==0:
                assert tile.tobytes()==same_size.tobytes(), (size,'idle Dot differs from text select')
            old_area=bounds(size,14,14,16)
            cut=after.copy()
            cut.paste((0,0,0,0),area)
            assert cut.crop(old_area).getbbox() is None, (size,index,'mascot exceeds size of text select')
            cut=before.copy()
            cut.paste((0,0,0,0),old_area)
            compare=after.copy()
            compare.paste((0,0,0,0),old_area)
            assert cut.tobytes()==compare.tobytes(), (size,index,'pointer changed away from mascot')
        original_close,_=load_cursor(before_frames[42],size)
        close,_=load_cursor(after_frames[42],size)
        assert original_close.tobytes()!=close.tobytes()
        assert close.crop(area).tobytes()!=same_size.tobytes(), (size,'Dot blink disappeared')
        print(f'{size} px: arrow Dot and text Dot both {same_size.width}×{same_size.height}, pointer pixels and hotspots preserved.')
    for role in set(previous)-{'Arrow'}:
        assert previous[role].read_bytes()==current[role].read_bytes(), role
    print('All 16 other cursor files are byte-for-byte unchanged.')

def from_folder(path):
    manifest=json.loads((path/'manifest.json').read_text(encoding='utf-8'))
    return {role:path/name for role,name in manifest['files'].items()}

if __name__=='__main__':
    p=argparse.ArgumentParser()
    p.add_argument('before',type=Path)
    p.add_argument('after',type=Path)
    args=p.parse_args()
    check_smaller_dot(from_folder(args.before),from_folder(args.after))
