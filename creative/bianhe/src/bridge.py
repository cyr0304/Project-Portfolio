"""Qingming | the Bian timber crossing. Geometry in metres, build() feeds geo.

The span and clearances fit the film's reconstructed banks, not a survey.
Tang Huancheng's interpretation: five through-beams + alternating 4/3-member
woven ribs, open sky above, no water piers. Cranes are decorative finials.
The temporary wares, stalls, textile colours and minor hardware are conjectural.
"""
import math, random
from math import sin, cos, pi, sqrt
from geo import box, beam, poly, cyl, tri, quad, group
R=random.Random(312057)
U=R.uniform
pick=R.choice
tau=2*pi
def palette(t,ls): return [(t,'#'+h) for h in ls.split()]
w=palette('wood','87593e 85553a 825237 7a4d32 8d6245 8c5c42 7d5139 976746')
low=palette('wood','563522 60432e 5f3d2b 634331 684433 684735 704b34 614333')
board=palette('wood','ab805d a27a57 9c734f a47758 a27a5b 936449 a27759 976c50 a88362 a87755')
red=palette('wood','9a4934 8c402d 88402f 874132 9d5137 a7533b 97432e')
stone=palette('stone','877864 91816a 746958 94836f 918272 6a6356 827767')
rope=palette('basket','ad8758 b89160 b99565 96754c b59464')
cloth=palette('cloth','af8055 b5976e c5aa7a caaf8a cdb899 bfb599 b19772 c3a675 98704a 9c8969')
cotton=palette('cloth','c29566 b9a477 d1b990 cfb491 cbb691 a88056 a37458 c88462 845042 596570 51626e 4e7370 776447 644c4a 607980 918864')
vessels=palette('ceramic','7e6648 533e32 6c412b 556552 4c513e c2baa0 b5b895 7d816f 454743 5a4237')
black=('metal','#3f3328')
bronze=('metal','#837044')
bark=('wood','#583c2c')
ink=('wood','#413027')
ivory=('wood','#dbd1b2')
thread=('cloth','#e0ceb0')
grain=('basket','#ccab6e')
split=('wood','#543521')
gloss=('ceramic','#554131')
def deck(x): return 7.8-5.4*(x/18.)**2
def slope(x): return -x/30
def vec(a,b): return tuple(y-x for x,y in zip(a,b))
def add(a,b): return tuple(x+y for x,y in zip(a,b))
def mul(a,t): return tuple(x*t for x in a)
def mix(a,b,t): return tuple(x+(y-x)*t for x,y in zip(a,b))
def dot(a,b): return sum(x*y for x,y in zip(a,b))
def cross(a,b): return (a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0])
def unit(a): return mul(a,1/sqrt(max(1e-30,dot(a,a))))
def hewn(a,b,bw,bh,mat,edge=.022,end=None,worn=False):
    # Octagonal hand-eased arrises; real endgrain caps and irregular profiles.
    v=unit(vec(a,b)); side=unit(cross((0,0,1) if abs(v[2])<.90 else (0,1,0),v)); up=unit(cross(v,side))
    W,H=bw/2,bh/2; e=min(edge,W*.42,H*.42)
    cr=[(-W+e,-H),(W-e,-H),(W,-H+e),(W,H-e),(W-e,H),(-W+e,H),(-W,H-e),(-W,-H+e)]
    last=None
    for idx,T in enumerate([0,.29,.63,1] if worn else [0,1]):
        mid=mix(a,b,T)
        if worn and T not in (0,1): mid=add(mid,add(mul(side,U(-.007,.007)),mul(up,U(-.01,.01))))
        crs=[add(mid,add(mul(side,x*U(.985,1.015)),mul(up,y*U(.985,1.015)))) for x,y in cr]
        if last is not None:
            for i in range(8):
                quad(last[i-1],last[i],crs[i],crs[i-1],mat)
        else: poly(crs[::-1],end or mat)
        last=crs
    poly(last,end or mat)
def circle(a,b,r,m,n=8): cyl(a,b,r,m,n)
def loop(c,r,axis,thick,m,n=12):
    if axis=='z': u,v=(1,0,0),(0,1,0)
    elif axis=='x': u,v=(0,1,0),(0,0,1)
    else: u,v=(1,0,0),(0,0,1)
    pts=[add(c,add(mul(u,r*cos(tau*i/n)),mul(v,r*sin(tau*i/n)))) for i in range(n)]
    for i in range(n): cyl(pts[i-1],pts[i],thick,m,5)
def lathe(x,y,z,profile,m,n=10,inner=None):
    # Profile goes around section from bottom exterior to interior bottom.
    last=None
    for i,(rr,zz) in enumerate(profile):
        cur=[(x+rr*cos(tau*j/n),y+rr*sin(tau*j/n),z+zz) for j in range(n)]
        if last is not None:
            for j in range(n):
                mm=inner if inner and i>=len(profile)-2 else m
                quad(last[j-1],last[j],cur[j],cur[j-1],mm)
        else: poly(cur[::-1],m)
        last=cur
    poly(last,inner or m)
def cord(a,b,r,m,drop=.08,N=5):
    last=a
    for i in range(1,N+1):
        t=i/N; p=mix(a,b,t); p=(p[0],p[1],p[2]-4*t*(1-t)*drop)
        cyl(last,p,r,m,5)
        last=p
def rib(x): return 7.23-.02*x*x
def arch():
    group('Bridge | Woven timber ribs')
    for j in range(21):
        y=(j-10)*.369
        nodes=[-18,-12,0,12,18] if not j%2 else [-18,-6,6,18]
        for l,r in zip(nodes,nodes[1:]):
            p=(l,y,rib(l)); q=(r,y,rib(r))
            # Small projections past each crossbeam, convention used by reconstructions.
            t=unit(vec(p,q))
            a=add(p,mul(t,-(.18 if abs(l)==18 else .27)))
            b=add(q,mul(t,.18 if abs(r)==18 else .27))
            hewn(a,b,U(.317,.34),.375,pick(low),.023,pick(w),True)
    group('Bridge | Through-ties & projecting beam heads')
    for x in (-12,-6,0,6,12):
        z=rib(x)-.36
        hewn((x,-4.43,z),(x,4.43,z),.46,.39,pick(w),.046,pick(red),True)
        for s in (-1,1):
            for y in (3.925,4.20): hewn((x,s*(y-.04),z),(x,s*(y+.04),z),.486,.417,black,.04)
            for k in range(3):
                # Cuffs and lashings on exposed tie faces.
                y=s*(4.02+k*.041)
                hewn((x,y-.017,z),(x,y+.017,z),.485,.418,pick(rope),.042)
            cyl((x,s*4.430,z),(x,s*4.454,z),.083,bronze,9,.061)
            cyl((x,s*4.451,z),(x,s*4.479,z),.035,black,8,.02)
            for i in (-1,1):
                beam((x+i*.08,s*4.434,z+.04),(x+i*.135,s*4.434,z+.135),.011,.012,ink)
    # Longitudinal cap beams and blocking sit on arch, not independent below.
    group('Bridge | Deck bearers')
    def top(x): return rib(6*math.floor(x/6))*(1-(x/6)%1) + rib(6*math.floor(x/6)+6)*((x/6)%1)
    for j in range(25):
        x=-18+j*1.5
        z=deck(x)
        d=top(x)
        if z-d>.64:
            for y in [-3.65,-2.22,-.74,.74,2.22,3.65]:
                beam((x,y,d-.10),(x,y,z-.41),.245,.255,pick(low))
        hewn((x,-4.11,z-.398),(x,4.11,z-.398),.231,.22,pick(w),.017,pick(red))
        if j!=24:
            for k in range(11):
                y=(k-5)*.765
                beam((x,y,z-.219),(x+1.5,y,deck(x+1.5)-.219),.22,.208,pick(low))
    for s in (-1,1):
        for i in range(24):
            x=-18+i*1.5; y=3.736*s
            if abs(x+.75)<5:continue
            for a,b in [(x,x+1.5),(x+1.5,x)]:
                if (a<b)!=(s*x>0):continue
                hewn((a,y,top(a)+.05),(b,y,deck(b)-.45),.155,.156,pick(low),.015)
    group('Bridge | Abutments')
    for s in (-1,1):
        box((s*18.15,0,.5),(.68,8.16,3.45),pick(stone))
        for i in range(6):
            for j in range(9):
                y=(j-4)*.93+(.15 if i%2 else -.15)
                box((s*(17.87+U(-.025,.025)),y,-.42+i*.479),(.59,.924,.468),pick(stone))
        for y in (-4.12,4.12):
            for k in range(6):
                box((s*18,y,-.45+.47*k),(.99,.53,.463),pick(stone))
            box((s*18,y,2.355),(1.10,.76,.166),pick(stone))
        for i in range(19):
            y=(i-9)*.48
            cyl((s*17.47,y,-1.0),(s*17.47,y,1.01+U(-.05,.05)),.156,pick(low),9)
        hewn((s*17.48,-4.3,.57),(s*17.48,4.3,.57),.34,.275,bark)
def timber_deck():
    group('Bridge | Worn cross-laid planks')
    n=142
    for i in range(n):
        x=-18+36*(i+.5)/n; base=deck(x)-.073+U(-.004,.003)
        seam=pick([-2.3,-1.53,-.765,0,.765,1.53,2.3])
        def plank(a,b):
            W=18/n-.003
            z0=base-.069; z1=base+.069; D=.009
            pts=[(-W,z0),(W,z0),(W,z1-D),(W-D,z1),(-W+D,z1),(-W,z1-D)]
            def section(y): return [(x+dx,y,z+dx*slope(x)) for dx,z in pts]
            p,q=section(a),section(b)
            wm=pick(board)
            for j in range(6): quad(p[j-1],q[j-1],q[j],p[j],wm)
            poly(p,wm);poly(q[::-1],wm)
            for y in (a+.065,b-.065):
                dx=U(-.052,.052)
                cyl((x+dx,y,z1+dx*slope(x)-.009),(x+dx,y,z1+dx*slope(x)+.004),.018,black,6)
            # Scratches and end checks embedded into the plane rather than painted cards.
            for j in range(R.randint(1,3)):
                d0=U(-W+.025,W-.025)
                start=pick((a,b)); y=start+U(.18,min(.76,b-a-.05))*(1 if start==a else -1)
                p=(x+d0-.006,start,z1+(d0-.006)*slope(x)+.002)
                q=(x+d0+.006,start,z1+(d0+.006)*slope(x)+.002)
                d1=d0+U(-.012,.012)
                tri(p,q,(x+d1,y,z1+d1*slope(x)+.002),pick(w))
        plank(-4.023+U(-.02,.02),seam-.003)
        plank(seam+.003,4.023+U(-.02,.02))
    group('Bridge | Handrails & curb')
    for s in (-1,1):
        y=s*3.913
        for i in range(33):
            x=(i-16)*1.125;z=deck(x)
            mm=pick(red)
            hewn((x,y,z-.29),(x,y,z+1.055),.154,.154,mm,.013)
            box((x,y,z+1.01),(.192,.188,.072),pick(w))
            cyl((x,y,z+1.039),(x,y,z+1.142),.095,pick(board),8,.056)
            box((x,y,z+.87),(.184,.19,.055),pick(red))
            cyl((x,y+s*.071,z+.59),(x,y+s*.09,z+.59),.018,black,6)
            if i==32:continue
            r=x+1.125;zz=deck(r)
            for h,wd,th in [(0.063,.149,.129),(.25,.08,.069),(.6,.066,.066),(.772,.04,.043),(.94,.107,.103)]:
                hewn((x,y,z+h),(r,y,zz+h),wd,th,pick(red if h>.22 else w),.012)
            for d in (.5,):
                xx=x+1.125*d; base=z*(1-d)+zz*d
                box((xx,y,base+.422),(.043,.045,.349),pick(red))
            if i%2==0:
                beam((x,s*4.065,z-.36),(x,s*3.956,z+.28),.072,.072,pick(w))
def crane_finials():
    group('Bridge | Four crane standards')
    for s in (-1,1):
        for h in (-1,1):
            x=s*16.65; y=h*3.91;z=deck(x)
            cyl((x,y,z-.83),(x,y,z+6.2),.108,pick(board),11,.061)
            for i in (-1,1):
                beam((x-.719,y+.060*i,z+5.228-i*.242),(x+.719,y+.060*i,z+5.228+i*.242),.091,.118,pick(board))
                for j in (-1,1):
                    center=(x+j*.649,y+.06*i,z+5.228+i*j*.217)
                    box(center,(.063,.10,.128),pick(red))
            cyl((x,y,z+5.105),(x,y,z+5.35),.102,pick(rope),10)
            for dz in (.11,.78,1.16,5.07,5.92,6.11):
                cyl((x,y,z+dz-.05),(x,y,z+dz+.05),.146-.0063*dz,black,10)
            for i in (-1,1):
                beam((x,y,z+1.8),(x+i*.77,y,deck(x+i*.77)+.50),.075,.085,pick(w))
            # Horizontal plate and small carved bird: no people or living animals.
            box((x,y,z+6.2),(.41,.41,.058),ivory)
            cyl((x,y,z+6.22),(x,y,z+6.30),.17,pick(red),8,.14)
            t=z+6.30; f=-h
            for d in (-1,1):
                cyl((x+.055*d,y,t),(x+.055*d,y-.04*f,t+.29),.017,ink,6)
                cyl((x+.055*d,y-.04*f,t+.29),(x+.055*d,y+.03*f,t+.39),.019,ink,6)
            cyl((x,y-.34*f,t+.515),(x,y+.10*f,t+.465),.042,ivory,8,.15)
            cyl((x,y+.10*f,t+.465),(x,y+.265*f,t+.48),.15,ivory,8,.065)
            cyl((x,y-.43*f,t+.565),(x,y-.18*f,t+.52),.042,ink,7,.088)
            for d in (-1,1):
                tri((x+.125*d,y+.14*f,t+.51),(x+.155*d,y-.09*f,t+.544),(x+.092*d,y-.37*f,t+.48),ink)
            path=[(x,y+.215*f,t+.50),(x,y+.16*f,t+.67),(x,y+.21*f,t+.825),(x,y+.29*f,t+.859)]
            for a,b in zip(path,path[1:]):cyl(a,b,.044,ivory,7)
            cyl(path[-1],(x,y+.35*f,t+.86),.059,ivory,7)
            cyl((x,y+.35*f,t+.86),(x,y+.56*f,t+.83),.032,ink,7,.002)
            cyl((x,y+.28*f,t+.906),(x,y+.325*f,t+.913),.025,pick(red),7)

def build():
    R.seed(312057)
    arch()
    timber_deck()
    crane_finials()
    fair()
    trim()


def parasol(x,y,h,r,mat):
    """Segmented oiled cloth stretched over radial bamboo stays."""
    z=deck(x); b=z+h; n=21; a0=U(0,pi)
    pole=pick(board); rib=pick(rope); rim=pick(cotton[:4])
    cyl((x,y,z-.055),(x,y,b+.08),.047,pole,10,.035)
    cyl((x,y,z-.012),(x,y,z+.21),.122,pick(w),8,.10)
    for h0 in (.06,.17):cyl((x,y,z+h0),(x,y,z+h0+.021),.12,pick(rope),9)
    cyl((x,y,b-.68),(x,y,b-.55),.07,rib,10,.095)
    cyl((x,y,b+.015),(x,y,b+.106),.105,rib,10,.068)
    cyl((x,y,b+.106),(x,y,b+.16),.056,pick(red),10,.029)
    def pt(t,rr):
        u=tau*t/n+a0
        # Convex surface, fine ridges over stays and concave scallops in between.
        v=rr*r*(1-.015*(1-cos(t*tau)))
        return x+cos(u)*v,y+sin(u)*v,b+v*(cos(u)*slope(x)*.43-.226)-v*rr*.16-.016*rr*(1-cos(t*tau))
    for j in range(n):
        for T in (0,.5):
            for k,l in ((0.,.38),(.38,.78),(.78,.953),(.953,1)):
                quad(pt(j+T,k),pt(j+T,l),pt(j+T+.5,l),pt(j+T+.5,k),mat if k<.95 else rim)
        cyl((x,y,b-.607),add(pt(j,.41),(0,0,-.02)),.011,rib,5)
        for k,l in ((0.,.4),(.4,.78),(.78,1.015)):
            cyl(add(pt(j,k),(0,0,-.016)),add(pt(j,l),(0,0,-.016)),.012,rib,5)

def awning(x,s,L,mat,variant=0):
    """Loose two-width textile awning suspended over a ridge, on variable legs."""
    y=s*2.9; z=deck(x); h=2.36+U(.01,.16); d=.949; m=pick(w)
    def line(i,j):
        xx=x+i*L*.5
        return xx,y+d*j,z+h+.81*slope(x)*(xx-x)+.109*i-.381*abs(j)+.049*j*s
    def clothp(i,j):
        xx,yy,zz=line(i,j)
        zz-=.107*(1-i*i)+abs(j)*(.056*sin(i*13+j*2+variant)+.034*cos(21*i+variant-.5*j))+.029*(.5+.5*cos(38*i+j))
        return (xx,yy+.03*sin(i*11+2*j)*abs(j),zz)
    for v in (-1,1):
        for e in (-1,1):
            a=line(e,v*1.03)
            b=(a[0],a[1],deck(a[0])-.046)
            cyl(b,add(a,(0,0,.12)),.044,m,8,.031)
            # diagonal knee peg and corner bindings
            cyl(add(a,(0,0,-.44)),line(.65*e,v),.027,pick(board),7)
            for i in range(3):
                t=add(a,(0,0,-.061+i*.031))
                cyl(t,add(t,(0,0,.021)),.05,pick(rope),7)
            for k,l in ((0,1.07),):
                cyl(line(e,v*k),line(e,v*l),.041,m,8)
        for j in range(6):
            for i in range(28):
                a,b=i/14-1,(i+1)/14-1
                c,d1=j/6*v,(j+1)/6*v
                q=[clothp(a,c),clothp(b,c),clothp(b,d1),clothp(a,d1)]
                quad(*(q if v==1 else q[::-1]),mat)
        for i in range(28):
            a,b=i/14-1,(i+1)/14-1; p,q=clothp(a,v),clothp(b,v)
            def drape(p,t):return add(p,(0,.023*sin(t*18+variant),-.134-.025*sin(t*16+variant)))
            quad(p,q,drape(q,b),drape(p,a),mat)
        for t in (-1,1):cord(line(t,v),(x+(.5*L+.47)*t,3.91*s,deck(x+(.5*L+.47)*t)+.96),.012,rope[3],.025)
    for j in (-1,0,1):
        cord(add(line(-1.02,j),(0,0,-.044)),add(line(1.02,j),(0,0,-.044)),.022 if j else .038,pick(w),.103,9)

def jar(x,y,z,H,r,m,covered=True):
    profile=[(.68,0),(.62,.058),(.85,.22),(1.,.65),(.94,.78),(.64,.885),(.53,.902),(.53,.953),(.594,.97),(.584,1),(.46,1),(.448,.88),(.78,.69),(.589,.08)]
    lathe(x,y,z,[(r*u,H*v) for u,v in profile],m,12,ink)
    if covered:
        sm=pick(cotton[:8]);cyl((x,y,z+H*.924),(x,y,z+H*1.021),.753*r,sm,11,.563*r)
        cyl((x,y,z+H*.926),(x,y,z+H*.96),.747*r,pick(rope),12,.721*r)

def bowl(x,y,z,r,m):
    h=.61*r
    profile=[(.42,0),(.42,.115),(.54,.15),(.82,.60),(1,1),(.93,1),(.78,.61),(.50,.25),(.40,.215)]
    lathe(x,y,z,[(r*u,h*v) for u,v in profile],m,10)

def basket(x,y,z,r,kind):
    h=r*U(.65,1.14); w0=pick(rope)
    profile=[(.71,0),(.974,.83),(1,.943),(1.02,1.0),(.95,1.0),(.922,.81),(.73,.19)]
    lathe(x,y,z,[(u*r,v*h) for u,v in profile],w0,12)
    for j in range(12):
        a=j*tau/12;cyl((x+.71*r*cos(a),y+.71*r*sin(a),z),(x+.985*r*cos(a),y+.985*r*sin(a),z+.9*h),.009,bark,5,.006)
    for v in (.21,.92):
        rr=(.719+.302*v)*r
        lathe(x,y,z,[(rr,v*h-.012),(rr+.006,v*h),(rr+.002,v*h+.01)],pick(rope),12)
    if kind=='fruit':
        cyl((x,y,z+h*.79),(x,y,z+h*.91),.904*r,grain,11,.927*r)
        goods=pick((palette('other','a66928 ae6c27 b78336 bc8b3e cd9341'),palette('other','ab603f b15731 8c4931 a45442 843f29'),palette('leaf','8f8a38 9c9543 b29c4b 8e953f')))
        T=U(0,tau)
        for n,fr,zz in [(9,.663,.932),(4,.31,1.08),(1,0,1.21)]:
            for j in range(n):
                a=j*tau/n+T;xx,yy=x+fr*r*cos(a),y+fr*r*sin(a)
                c=z+h*zz;rr=r*U(.17,.234)
                lathe(xx,yy,c,[(.38*rr,-.773*rr),(.98*rr,-.224*rr),(.94*rr,.38*rr),(.52*rr,.819*rr),(.26*rr,.76*rr)],pick(goods),6)
    elif kind=='grain':
        cyl((x,y,z+.82*h),(x,y,z+h*1.19),.904*r,grain,11,.301*r)
        cyl((x,y,z+h*1.1),(x+.12,y-.041,z+h*1.72),.024,pick(board),6)

def stall(x,s,length,kind):
    """A light trestle table. Individual legs find the deck beneath them."""
    y=s*2.778;z=deck(x);wd=.853;H=.912 if abs(x)>9 else U(.728,.95);top=z+H
    D=pick(low);L=length*.5
    for i in (-1,1):
        xx=x+(L-.135)*i
        for j in (-1,1):
            yy=y+j*.331
            box((xx,yy,(deck(xx)+top)*.5-.029),(.074,.068,top-deck(xx)+.007),D)
            beam((xx,yy,top-.25),(xx-i*.299,yy,top-.072),.041,.048,D)
        box((xx,y,top-.094),(.095,.835,.101),D)
        box((xx,y,(top+deck(xx))*.5),(.045,.716,.051),D)
        box((x,y+i*.33,top-.095),(length-.21,.053,.123),D)
    for j in range(4):box((x,y+(j-1.5)*wd/4,top-.027),(length,wd/4-.006,.054),pick(board))
    if kind=='food':
        for i in (-1,0,1):basket(x+L*i*.638,y+U(-.09,.09),top,min(.301,L*.299),'grain' if i==1 else 'fruit')
    elif kind=='tea':
        for i in range(4):
            r=U(.115,.161)
            jar(x+(.75-.5*i)*L,y+.2*s,top,U(.22,.401),r,pick(vessels[:5]),i!=3)
        m=pick(vessels[4:8])
        for i in range(6):
            for j in range(1 if i<4 else 4):
                bowl(x+(i-2.5)*L*.31,y-.157*s,top+j*.033,.114,m)
    elif kind=='vases':
        for i in range(5):
            jar(x+(.8-.4*i)*L,y+.224*s,top,U(.31,.528),.16,pick(vessels),i%2==0)
        for i in range(6):
            jar(x+(.785-.311*i)*L,y-.17*s,top,U(.185,.31),.123,pick(vessels),i%3==0)
    elif kind=='silk':
        # Folded bolts of silk and hemp with a waterfall of cloth at the front.
        for i in range(4):
            for j in range(pick([2,3,5])):
                xx=x+L*(i-1.5)*.45+U(-.018,.018)
                box((xx,y+.058*s,top+.045+j*.09),(L*.4,.62,.088),pick(cotton),U(-.08,.08))
            if i!=3:
                mm=pick(cotton)
                for j in range(9):
                    for h in range(9):
                        def point(a,b):
                            u=a/9;v=b/9
                            return (x+L*((i-1.5)*.45+(u-.5)*.41),y-s*(min(.445,.316+v*.64)+.028*sin(17*u+2*v)*v),top+.004-max(0,v-.207)*.561+v*.016*sin(u*12+i))
                        quad(point(j,h),point(j,h+1),point(j+1,h+1),point(j+1,h),mm)
    elif kind=='paper':
        for i in range(6):
            for j in range(pick([1,2,4])):
                box((x+L*(i%3-1)*.654,y+(.174 if i<3 else -.174),top+.022+j*.043),(.47,.291,.043),pick(cotton[:6]),U(-.06,.06))
    elif kind=='rolls':
        for j in range(3):
            for i in range(7-j):
                xx=x+(i-3+.5*j)*L*.281
                zz=top+.119+.203*j
                cyl((xx,y-s*.344,zz),(xx,y+s*.345,zz),.119,pick(cotton),10)
                cyl((xx,y-s*.353,zz),(xx,y-s*.342,zz),.087,thread,10)
                cyl((xx,y-s*.362,zz),(xx,y-s*.348,zz),.028,ink,8)
                for k in (-1,1):cyl((xx,y+k*.211,zz),(xx,y+k*.211+.024,zz),.121,pick(rope),10)

def bench(x,s):
    y=2.033*s;z=deck(x)+.397
    for j in (-1,1):
        xx=x+.187*j
        for yy in [y-.127,y+.127]: 
            beam((xx,yy,deck(xx)-.015),(xx,yy,z-.033),.047,.051,pick(w))
        box((xx,y,z-.068),(.054,.308,.061),pick(w))
    box((x,y,z-.029),(.545,.353,.058),pick(board),U(-.05,.05))

def fair():
    shops=[
        (-13.78,1,1.86,'tea','bare'),(-9.46,1,2.01,'food','sun'),(-5.93,1,2.61,'paper','tent'),
        (-1.74,1,2.02,'rolls','bare'),(2.006,1,2.34,'vases','sun'),(6.31,1,2.53,'silk','tent'),
        (9.56,1,1.95,'tea','bare'),(13.044,1,1.89,'food','sun'),
        (-12.24,-1,2.15,'silk','tent'),(-7.68,-1,1.89,'vases','sun'),(-3.49,-1,1.94,'tea','bare'),
        (.044,-1,2.29,'food','bare'),(5.11,-1,2.51,'rolls','sun'),(9.66,-1,2.17,'food','bare'),(13.112,-1,1.96,'tea','bare')]
    group('Bridge | Stalls, sellers’ benches & goods')
    for i,(x,s,L,kind,cover) in enumerate(shops):
        stall(x,s,L,kind)
        if i in (1,4,6,9,10,13):bench(x+.195,s)
        if cover=='sun':parasol(x+.184,s*3.344,U(2.32,2.56),U(1.08,1.273),pick(cloth[1:6]))
        if cover=='tent':awning(x,s,L+.38,pick(cloth[1:7]),i)
    group('Bridge | Low baskets & tied cooking jars')
    for x,s in [(-11.87,1),(-3.5,1),(.15,1),(3.681,1),(11.1,1),(-9.77,-1),(-5.472,-1),(2.71,-1),(7.46,-1),(11.77,-1),(-14.716,-1)]:
        for j in range(2):
            y=s*(3.287-j*.704+U(-.05,.05))
            # wedges keep portable goods level on the graded deck
            r=U(.206,.29)
            top=deck(x)+.068+r*abs(slope(x))
            for i in (-1,1):
                xx=x+i*r*.561
                beam((xx,y,deck(xx)-.04),(xx,y,top-.028),.12,r*1.88,pick(low))
            box((x,y,top-.027),(r*1.954,r*1.917,.054),pick(board))
            if j==0:jar(x,y,top,U(.432,.658),r,pick(vessels[:6]))
            else:basket(x,y,top,r,pick(['grain','fruit','empty']))
    # Dropped chaff and chips collect along the curbs.
    group('Bridge | Straw & fragments')
    for i in range(425):
        x=U(-17.96,17.96);y=pick((-1,1))*(1.7+R.random()**.69*2.08)
        r=U(.018,.103);a=U(0,tau);h=U(.002,.012)
        tri((x,y,deck(x)+.007),(x+r*cos(a),y+r*sin(a),deck(x+r*cos(a))+.005),(x+.014*cos(a+1.57),y+.014*sin(a+1.57),deck(x)+h),pick(rope+w+low))
def trim():
    """Fine side facings follow the crown without obscuring the rib undersides."""
    group('Bridge | Split fascia boards & pegs')
    for s in (-1,1):
        for i in range(24):
            x=i*1.5-18
            for y,h,wid,depth,m in ((4.045,.209,.079,.256,pick(w)),(4.087,.111,.074,.081,pick(red)),(4.042,.46,.052,.236,pick(w))):
                hewn((x,s*y,deck(x)-h),(x+1.5,s*y,deck(x+1.5)-h),wid,depth,m,.008)
            for j in (.084,1.416):
                a=x+j
                cyl((a,4.08*s,deck(a)-.238),(a,4.107*s,deck(a)-.238),.026,black,6,.024)
            if i%2:
                hewn((x,s*4.08,deck(x)-.461),(x,s*3.986,deck(x)+.51),.067,.061,pick(red),.012)
        for j,x in enumerate((8.99,-11.27) if s<0 else (11.27,)):
            h=deck(x)+.931
            a=(x,4.086*s,h)
            for i in range(4):
                loop((x+i*.027,3.91*s,h),.092,'x',.018,rope[3],8)
            cyl((x,3.937*s,h+.078),a,.019,rope[3],6)
            e=(x+.095,4.254*s,deck(x)-.648)
            cord(a,e,.017,rope[3],.087)
            b=(x+.208,4.324*s,3.055+.59*j+.86*(s>0))
            cord(e,b,.018,rope[3],.177)
            if j:
                loop((b[0],b[1],b[2]-.135),.138,'y',.017,rope[3],11)
            else:
                for t in (-1,0,1):
                    cyl(b,add(b,(.035*t,-.023*t,-.145+t*.018)),.009,rope[1],5,.003)
            cyl(b,add(b,(0,0,.083)),.032,rope[2],7)
    group('Bridge | Tethered hampers, loose parcels & frayed straw')
    for x,y in [(1.831,-2.119),(-.011,2.182),(-3.375,2.476),(8.118,-2.096),(10.75,2.241),(14.765,-2.275),(-7.72,2.617)]:
        for j in range(3):
            cx=x+U(-.10,.10);cy=y+(j-1)*.26
            H=.235+U(-.015,.018);L=U(.51,.633);z=deck(cx)+abs(slope(cx))*L*.4
            for k in (-1,1):
                xx=cx+L*.32*k
                beam((xx,cy,deck(xx)-.04),(xx,cy,z+.012),.08,.22,pick(w))
            d=(L,.244,H)
            box((cx,cy,z+H/2),d,pick(cotton))
            for h in (-1,1):
                box((cx+h*L*.23,cy,z+H/2),(.016,.249,H+.008),pick(rope))
                beam((cx+h*L*.23,cy,z+H),(cx,cy,z+H+.077),.017,.016,pick(rope))
    for x,s in [(-12.24,-1),(-5.93,1),(6.31,1)]:
        xx=x+.672
        t=deck(xx)+1.981
        for i in range(5):
            X=xx-.123*i; Y=s*(1.995+i*.009)
            A=(X,Y,t-.03*i)
            B=(X+.031,Y-.043,t-U(.38,.571))
            cyl(A,B,.008,rope[1],5)
            for j in range(5):
                pt=add(B,(U(-.028,.028),U(-.026,.026),j*.045))
                cyl(pt,add(pt,(.012,.032,-.07)),.046,pick([grain,rope[3],rope[4]]),7,.017)
        A=(xx-.589,s*1.972,t-.113); B=(xx+.147,s*1.972,t+.052)
        beam(A,B,.04,.044,pick(w))
        for p in [A,B]:
            beam(p,(p[0],p[1]+.046*s,deck(p[0])+.81*slope(x)*(p[0]-x)-slope(x)*(p[0]-x)+2.104),.016,.016,pick(rope))
    # Narrow fibres and fine dark tracks of cart rims along the worn gangway.
    for a in (-1,1):
        for i in range(129):
            if R.random()<.58:continue
            x=(i-64)*.249;Y=a*.733+.13*sin(x*.259)
            for j in range(4):
                y=Y+U(-.04,.04);D=U(.001,.009)
                u=x+U(-.128,.006);v=x+U(.007,.102)
                tri((u,y-D,deck(u)+.002),(u,y+D,deck(u)+.002),(v,y+.004,deck(v)+.002),pick(board+w))
