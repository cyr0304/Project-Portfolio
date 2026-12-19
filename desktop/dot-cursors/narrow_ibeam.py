from pathlib import Path
import argparse
import json
import shutil

from PIL import Image
from cursor_sources import load_cursor, read_active
from refine_dot_scheme import update_ani
from verify_dot_normal_size import bounds
from verify_narrow_ibeam import check_narrow_ibeam
from windows_dot_scheme import read_manifest

WIDTH_SCALE = .74

def narrow_ibeam(content,size,index):
    current,hotspot = load_cursor(content,size)
    mascot_box = bounds(size,18,17,12)
    mascot = current.crop(mascot_box)
    current.paste((0,0,0,0),mascot_box)

    anchor = hotspot[0] + .5
    narrow = current.transform(
        current.size,Image.Transform.AFFINE,
        (1/WIDTH_SCALE,0,anchor-anchor/WIDTH_SCALE,0,1,0),
        resample=Image.Resampling.BICUBIC,
    )
    narrow.paste(mascot,mascot_box[:2])
    return narrow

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
    for role,path in previous.items():
        if role=='IBeam':
            update_ani(path,paths[role],narrow_ibeam)
        else:
            shutil.copy2(path,paths[role])
    manifest['previous']={r:str(path) for r,path in previous.items()}
    manifest['ibeam_width']='three-quarters'
    (target/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf-8')
    check_narrow_ibeam(previous,paths)

if __name__=='__main__':
    main()
