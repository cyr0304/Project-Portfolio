from pathlib import Path
import argparse
import json
import shutil

from PIL import Image
from build_dot_scheme import blink_avatar
from cursor_sources import load_ani, load_cursor, load_dot, read_active
from refine_dot_scheme import update_ani
from verify_dot_normal_size import SIZES, bounds, check_smaller_dot
from windows_dot_scheme import read_manifest

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('target',type=Path)
    args=parser.parse_args()
    active=read_active()
    current,sources,previous=read_manifest(active['Arrow'].parent)
    assert active==previous and current['normal']=='纯白'
    folder=args.target.resolve()
    folder.mkdir(parents=True,exist_ok=False)
    files=current['files']
    for role,path in previous.items():
        if role!='Arrow':
            shutil.copy2(path,folder/files[role])

    idle = {size:load_ani(previous['IBeam'],size)[0][0].crop(bounds(size,18,17,12)) for size in SIZES}
    image=load_dot()['Dot-Avatar']
    blink=blink_avatar(image)
    crop=image.getbbox()
    faces={amount:Image.blend(image,blink,amount).crop(crop) for amount in (.55,1)}
    blinks={size:{amount:face.resize(idle[size].size,Image.Resampling.LANCZOS)
                  for amount,face in faces.items()} for size in SIZES}

    def normal_frame(frame,size,index):
        rendered=load_cursor(frame,size)[0]
        rendered.paste((0,0,0,0),bounds(size,14,14,16))
        dot=idle[size]
        if index in (40,44):
            dot=blinks[size][.55]
        elif 41<=index<=43:
            dot=blinks[size][1]
        rendered.paste(dot,bounds(size,16,16,12)[:2])
        return rendered

    update_ani(previous['Arrow'],folder/files['Arrow'],normal_frame)
    current['previous']={role:str(path) for role,path in previous.items()}
    current['normal_dot_size']='match-ibeam'
    (folder/'manifest.json').write_text(json.dumps(current,ensure_ascii=False,indent=2),encoding='utf-8')
    check_smaller_dot(previous,{role:folder/name for role,name in files.items()})

if __name__=='__main__':
    main()
