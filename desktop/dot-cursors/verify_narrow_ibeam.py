from pathlib import Path
import argparse

from cursor_sources import load_cursor
from verify_dot_normal_size import SIZES, bounds, from_folder
from verify_dot_scheme import inspect

def body_alpha(image,size):
    copy=image.copy()
    copy.paste((0,0,0,0),bounds(size,18,17,12))
    return copy.getchannel('A')

def check_narrow_ibeam(previous, current):
    assert set(previous) == set(current) and len(current) == 17
    baseline_meta, baseline_frames = inspect(previous['IBeam'])
    meta, frames = inspect(current['IBeam'])
    assert len(baseline_frames)==len(frames)==1 and meta==baseline_meta
    assert frames[0][:54] == baseline_frames[0][:54]
    for size in SIZES:
        before,hotspot = load_cursor(baseline_frames[0],size)
        after,new_hotspot = load_cursor(frames[0],size)
        before_body,after_body = (body_alpha(im,size) for im in (before,after))
        box_before,box_after = (mask.point(lambda a: 255 if a>=100 else 0).getbbox()
                                for mask in (before_body,after_body))
        widths = [box[2]-box[0] for box in (box_before,box_after)]
        assert .61 <= widths[1]/widths[0] <= .84, (size,'I-beam did not narrow by the intended amount',widths)
        assert all(abs(box_before[i]-box_after[i])<=1 for i in (1,3)), (size,'I-beam became shorter')
        assert hotspot==new_hotspot and after.getpixel(hotspot)[3]>=150
        stem_row=(0,hotspot[1],size,hotspot[1]+1)
        stem_before,stem_after = (sum(mask.crop(stem_row).get_flattened_data()) for mask in (before_body,after_body))
        assert .60 <= stem_after/stem_before <= .89, (size,'vertical stroke thickness')
        mascot = bounds(size,18,17,12)
        assert before.crop(mascot).tobytes()==after.crop(mascot).tobytes()
        print(f'{size} px I-beam: {widths[0]} -> {widths[1]} px, stem ink {stem_after/stem_before:.0%}; Dot identical.')
    for key in set(current)-{'IBeam'}:
        assert previous[key].read_bytes()==current[key].read_bytes(), key
    print('All 16 other cursor assets are byte-for-byte identical.')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('before',type=Path)
    parser.add_argument('after',type=Path)
    args=parser.parse_args()
    check_narrow_ibeam(from_folder(args.before),from_folder(args.after))
