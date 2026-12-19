"""Metric, z-up indexed mesh builder for the Song capital project. No external dependencies."""
import math,struct,random,os,sys,json
from array import array
from functools import lru_cache
from math import sin,cos,sqrt,pi
mattypes='other wood stone tile cloth plaster metal ground leaf glow basket ceramic mud bark soil moss straw glass water'.split()
motions=['static','boat','flag','branch','smoke','water']
class Group:
    def __init__(self,name,motion='static',pivot=(0,0,0),phase=0.):
        self.name=name
        self.motion=motions.index(motion) if motion else 0
        self.pivot=pivot
        self.phase=float(phase)
        self.v=array('f')
        self.f=array('I')
        self.lookup={}
    def point(self,a):
        p=tuple(a)
        i=self.lookup.get(p)
        if i is None:
            i=len(self.v)//3
            self.lookup[p]=i
            self.v.extend(p)
        return i
    def addf(self,a,b,c,m):
        if a!=b and b!=c and a!=c:
            self.f.extend((a,b,c,m))
groups=[]
def group(name='Unassigned',motion='static',pivot=(0,0,0),phase=0.):
    global G
    if groups:groups[-1].lookup.clear()
    G=Group(name,motion,pivot,phase)
    groups.append(G)
    return G
group()
@lru_cache(maxsize=32000)
def code(mat):
    if type(mat) is int:return mat
    typ,h=mat if not isinstance(mat,str) else ('other',mat)
    if type(h) is str:
        s=h.lstrip('#'); s=''.join(c+c for c in s) if len(s)==3 else s
        col=int(s,16)
    else:
        rgb=[max(0,min(255,int(c*255 if type(c)==float and c<=1 else c))) for c in h]
        col=rgb[0]*65536+rgb[1]*256+rgb[2]
    return col+((mattypes.index(typ) if typ in mattypes else 0)<<24)
def tri(a,b,c,mat):
    G.addf(G.point(a),G.point(b),G.point(c),code(mat))
def quad(a,b,c,d,mat):
    ia,ib,ic,id=map(G.point,(a,b,c,d));m=code(mat)
    G.addf(ia,ib,ic,m);G.addf(ia,ic,id,m)
def poly(points,mat):
    ids=list(map(G.point,points));m=code(mat)
    for i in range(1,len(ids)-1):G.addf(ids[0],ids[i],ids[i+1],m)
def add(a,b):return (a[0]+b[0],a[1]+b[1],a[2]+b[2])
def sub(a,b):return (a[0]-b[0],a[1]-b[1],a[2]-b[2])
def mul(a,x):return a[0]*x,a[1]*x,a[2]*x
def cross(a,b):return a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]
def norm(v):return mul(v,1/max(1e-9,sqrt(sum(x*x for x in v))))
def frame(a,b):
    z=norm(sub(b,a))
    x=norm((-z[1],z[0],0)) if abs(z[2])<0.999999 else (1,0,0)
    return x,cross(z,x),z
def solid(points,mat):
    m=code(mat);v=list(map(G.point,points))
    for a,b,c,d in [(0,3,2,1),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]:
        G.addf(v[a],v[b],v[c],m);G.addf(v[a],v[c],v[d],m)
def box(center,size,mat,rot=0.):
    x,y,z=center;dx,dy,dz=[s*.5 for s in size];c,s=cos(rot),sin(rot)
    solid([(x+u*c-v*s,y+u*s+v*c,z+w) for w in (-dz,dz) for u,v in ((-dx,-dy),(dx,-dy),(dx,dy),(-dx,dy))],mat)
def beam(a,b,width,height,mat):
    X,Y,_=frame(a,b);x=mul(X,width*.5);y=mul(Y,height*.5)
    off=[sub(mul(x,-1),y),sub(x,y),add(x,y),sub(y,x)]
    solid([add(c,o) for c in [a,b] for o in off],mat)
@lru_cache(None)
def circle(n):return [(cos(i*2*pi/n),sin(i*2*pi/n)) for i in range(n)]
def cyl(a,b,radius,mat,n=8,r2=None):
    n=max(3,int(n));X,Y,_=frame(a,b);r=radius if r2 is None else r2
    offs=[add(mul(X,u),mul(Y,v)) for u,v in circle(n)];m=code(mat)
    aa=[G.point(add(a,mul(o,radius))) for o in offs];bb=[G.point(add(b,mul(o,r))) for o in offs]
    for i in range(n):
        G.addf(aa[i-1],aa[i],bb[i],m);G.addf(aa[i-1],bb[i],bb[i-1],m)
    for i in range(1,n-1):
        G.addf(aa[0],aa[i+1],aa[i],m);G.addf(bb[0],bb[i],bb[i+1],m)
def save(path):
    gs=[g for g in groups if g.f]
    print('groups',len(gs),'verts',sum(len(g.v)//3 for g in gs),'triangles',sum(len(g.f)//4 for g in gs))
    with open(path+'.tmp','wb') as f:
        f.write(struct.pack('<I',len(gs)))
        for g in gs:
            name=g.name.encode('utf-8')
            f.write(struct.pack('<4I4f',len(g.v)//3,len(g.f)//4,len(name),g.motion,*g.pivot,g.phase))
            f.write(name);g.v.tofile(f);g.f.tofile(f)
    os.replace(path+'.tmp',path)
