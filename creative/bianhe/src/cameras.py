"""Qingming / Six shots in the same set • 36 mm horizontal, 16:9, metres, 24 fps.
Use camera(frame) with -Z pointed to target, +Y local up, world +Z vertical.
For frame interpolation: NEVER interpolate across a cut; use a separate camera
per shot, or constant interpolation only for keys just before a cut.
"""
from math import sin, pi

# name, first, last inclusive, focal length, start / end eye, start / end aim, quadratic arc offset at midpoint
SHOTS = (
    ("01_The_bend",       1,  216, 38, (-4.2,-75.0,13.3), ( 1.8,-54.0,8.8),   ( 1.0,-25.0,2.8), ( 1.0,-14.0,3.4), (-0.45,0.0,0.45)),
    ("02_Moorings",     217,  432, 34, ( 3.8,-51.5, 2.15),( 3.4,-41.0,1.85),  (10.4,-40.5,2.2), (10.2,-33.0,2.5), ( 0.30,0.0,0.08)),
    ("03_The_arch",     433,  696, 30, (1.65,-42.6, 2.35),( 8.05,-26.1,2.43),  ( 0.5, -2.0,4.1), (-1.1, -3.0,4.7), (0.09,0.0,-0.29)),
    ("04_Bridge_market",697,  912, 39, (-6.0, -9.5,15.8), ( 6.0, -8.5,14.2),  ( 1.8,  0.0,7.8), (12.5,  0.0,6.1), ( 0.0,-0.5,0.12)),
    ("05_To_the_gate",  913, 1176, 34, (25.0, -0.9, 4.05),(38.0,  0.3,4.25),  (42.0,  2.2,4.6), (62.0,  0.0,5.9), ( 0.0,0.25,0.10)),
    ("06_One_river",   1177, 1440, 34, (-29.0,-48.0,27.5),(-53.0,-67.0,49.5), (12.0,  1.0,4.6), (19.5,  2.5,4.1), (1.2,-0.6,1.3)),
)
CUTS=tuple(s[1] for s in SHOTS[1:])
def _mix(a,b,t):
    return tuple(x+(y-x)*t for x,y in zip(a,b))

def camera(frame):
    f=min(1440.,max(1.,float(frame)))
    shot=next(s for s in reversed(SHOTS) if s[1]<=f)
    name,first,last,lens,p0,p1,q0,q1,bend=shot
    t=min(1.,(f-first)/(last-first))
    # Hold speed through most cuts; only gently brake to a stop at the film's end.
    if first==1177:
        u=t+t*t-t*t*t
    else:
        u=t-0.18*sin(2*pi*t)/(2*pi)
    eye=tuple(v+a*4*u*(1-u) for v,a in zip(_mix(p0,p1,u),bend))
    return eye,_mix(q0,q1,u),float(lens)
