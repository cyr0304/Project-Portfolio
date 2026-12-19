"""Numerical audit of the camera edit only. No assumptions about mesh visibility."""
import math
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent/"src"))
from cameras import SHOTS, camera
FPS = 24
def direction(p,q):
    n=math.dist(p,q)
    assert n>0
    return tuple((b-a)/n for a,b in zip(p,q))
def turn(a,b):
    return math.degrees(math.acos(min(1,max(-1,sum(x*y for x,y in zip(a,b))))))
cursor=1
print("Shot,Frames,Seconds,Lens_mm,MinEyeZ_m,MaxEyeZ_m,Path_m,Peak_m_s,Peak_deg_s,Check_frames")
for name,start,end,lens,*_ in SHOTS:
    assert start==cursor
    cursor=end+1
    track=[camera(f) for f in range(start,end+1)]
    assert all(v[2]==lens and all(math.isfinite(x) for x in (*v[0],*v[1],v[2])) for v in track)
    pos=[p for p,_,_ in track]
    zs=[p[2] for p in pos]
    assert min(zs)>=1.5 and max(zs)<=55
    angles=[direction(p,q) for p,q,_ in track]
    steps=[math.dist(a,b) for a,b in zip(pos,pos[1:])]
    rotation=[turn(a,b) for a,b in zip(angles,angles[1:])]
    print(f"{name},{start}-{end},{len(track)/FPS:.2f},{lens},{min(zs):.2f},{max(zs):.2f},{sum(steps):.2f},{FPS*max(steps):.2f},{max(rotation)*FPS:.2f},{start}/{(start+end)//2}/{end}")
assert cursor==1441
