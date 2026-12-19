from math import sqrt
from pathlib import Path
import argparse

from cursor_sources import load_cursor
from verify_dot_normal_size import SIZES,bounds,from_folder
from verify_dot_scheme import inspect

SQ=.5**.5
AXES={'SizeNS':(0,1),'SizeWE':(1,0),'SizeNWSE':(SQ,SQ),'SizeNESW':(SQ,-SQ)}
MASCOT_OLD=(18,17)
MASCOT_NEW={'SizeNWSE':(20,19)}

def main_shape(image,dot):
    im=image.copy()
    im.paste((0,0,0,0),bounds(im.width,*dot,12))
    return im.getchannel('A')

def check_resize_arrows(previous,current):
    assert set(previous)==set(current) and len(current)==17
    _,text=inspect(current['IBeam'])
    for role,(ux,uy) in AXES.items():
        oldmeta,oldframes=inspect(previous[role])
        meta,frames=inspect(current[role])
        assert meta==oldmeta and len(frames)==len(oldframes)==1
        assert frames[0][:54]==oldframes[0][:54]
        for size in SIZES:
            scale=size/32
            new_dot=MASCOT_NEW.get(role,MASCOT_OLD)
            before,hot=load_cursor(oldframes[0],size)
            after,new_hot=load_cursor(frames[0],size)
            ibeam,ihot=load_cursor(text[0],size)
            assert new_hot==hot and after.getpixel(hot)[3] >= 165
            alpha=main_shape(after,new_dot)
            reference=main_shape(ibeam,MASCOT_OLD)
            expected=sum(reference.crop((0,ihot[1],size,ihot[1]+1)).get_flattened_data())/255
            heads=[[0,0],[0,0]]
            center_ink=0
            for x in range(size):
                for y in range(size):
                    dx,dy=(x-hot[0])/scale,(y-hot[1])/scale
                    along=ux*dx+uy*dy
                    across=ux*dy-uy*dx
                    a=alpha.getpixel((x,y))/255
                    if abs(along)<=4.05:
                        center_ink+=a
                    lo,hi=(5.4,9.5) if role in ('SizeNS','SizeWE') else (8.2,11.8)
                    if lo<=abs(along)<=hi and 1.15<=abs(across)<=3.3:
                        heads[int(along>0)][int(across>0)]+=a/(scale*scale)
            assert min(n for head in heads for n in head)>=1.2, (role,size,'arrowhead wings unclear',heads)
            if role in ('SizeNS','SizeWE'):
                measured=sum(alpha.getpixel((x,hot[1]) if role=='SizeNS' else (hot[0],x)) for x in range(size))/255
            else:
                measured=center_ink / ((2*int(4.05*scale*sqrt(2))+1)/sqrt(2))
            assert abs(measured/expected-1)<=.17, (role,size,'middle width unlike text',expected,measured)
            old_tile=before.crop(bounds(size,*MASCOT_OLD,12))
            new_tile=after.crop(bounds(size,*new_dot,12))
            if role=='SizeNWSE':
                ref_tile=ibeam.crop(bounds(size,*MASCOT_OLD,12))
                assert all(a==b for a,b in zip(ref_tile.get_flattened_data(),new_tile.get_flattened_data()) if a[3]>=8), (role,size)
            else:
                assert new_tile.tobytes()==old_tile.tobytes(), (role,size,'Dot changed')
            print(f'{role} {size}px: both arrowheads visible, center {measured:.2f}px vs text {expected:.2f}px.')
    for role in set(current)-set(AXES):
        assert current[role].read_bytes()==previous[role].read_bytes(), role
    print('The other 13 cursor files are unchanged.')

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('before',type=Path)
    parser.add_argument('after',type=Path)
    args=parser.parse_args()
    check_resize_arrows(from_folder(args.before),from_folder(args.after))
