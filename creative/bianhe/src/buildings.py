"""Northern Song waterfront assets for the Qingming reconstruction."""
import math, random
from geo import box,beam,poly,cyl,tri,quad,group

R=random.Random(4469)
WOOD=[('wood',c) for c in ('#634932','#705238','#674432','#503822','#827056')]
DARK=('wood','#352820')
PLASTER=[('plaster',c) for c in ('#bdad91','#c8b998','#a99a80','#c3ac89','#b19d7a')]
STONE=[('stone',c) for c in ('#877e6a','#786f5d','#a3947a','#93866b','#a29680')]
TILE=[('tile',c) for c in ('#494843','#53524a','#55534b','#44443d','#605a4b')]
CLOTH=[('cloth',c) for c in ('#9e613d','#9a8961','#cbb083','#8c8e7a','#596a60','#b4927b')]
BASKET=('basket','#93805b')
JAR=[('ceramic',c) for c in ('#57493e','#6a5242','#837761','#625945','#a38964')]
PALE=('cloth','#c7b387')
FOOTPRINTS=[]
def reserve(x,y,w,d,a,shop):
    p=transform(x,y,0,a)
    corners=[p(u,v,0)[:2] for u,v in [(-w/2-.34,-d/2-(1.68 if shop else .55)),(w/2+.34,-d/2-(1.68 if shop else .55)),(w/2+.34,d/2+.40),(-w/2-.34,d/2+.40)]]
    def hits(B):
        for poly in (corners,B):
            for k in range(2):
                dx=poly[k+1][0]-poly[k][0];dy=poly[k+1][1]-poly[k][1]
                Aproj=[px*dy-py*dx for px,py in corners]
                Bproj=[px*dy-py*dx for px,py in B]
                if max(Aproj)<min(Bproj) or max(Bproj)<min(Aproj):return False
        return True
    if any(hits(b) for b in FOOTPRINTS):return False
    FOOTPRINTS.append(corners)
    return True

def transform(x,y,z,a):
    c,s=math.cos(a),math.sin(a)
    return lambda u,v,w:(x+c*u-s*v,y+s*u+c*v,z+w)

def house(x,y,z,w,d,h,a,kind,seed):
    global R
    if seed!=777 and not reserve(x,y,w,d,a,kind in ('shop','inn')):return
    state=R;R=random.Random(seed)
    p=transform(x,y,z,a)
    def b(u,v,k,i,j,l,m,rot=0):box(p(u,v,k),(i,j,l),m,a+rot)
    def e(P,Q,i,j,m):beam(p(*P),p(*Q),i,j,m)
    def f(P,m):poly([p(*q) for q in P],m)
    wf=R.choice(WOOD); wall=R.choice(PLASTER); hs=h+(1.8 if kind=='loft' else 0)
    group(f'沿河木构铺舍 {seed}')
    b(0,0,.13,w+.22,d+.20,.26,R.choice(STONE))
    # Posts, exposed side framing and deep shadow behind an open shop.
    for u in [-w/2,-w/6,w/6,w/2]:
        for v in [-d/2,d/2]:
            b(u,v,.27,.29,.29,.27,R.choice(STONE))
            b(u,v,hs/2+.16,.17,.19,hs-.1,wf)
        b(u,-d/2,hs,.23,.24,.25,DARK)
    b(0,d/2,hs/2,w,.16,hs-.15,wall)
    for u in [-w/2,w/2]:
        b(u,.04,hs/2,.14,d,hs-.15,wall)
        for vv in [-d*.22,d*.20]:
            b(u,vv,hs/2,.21,.14,hs-.15,wf)
        b(u,0,hs-.30,.23,d+.23,.20,wf)
    b(0,-d/2,hs-.13,w+.24,.26,.25,DARK)
    b(0,0,.25,w-.24,d-.12,.07,R.choice(WOOD))
    shop=kind in {'shop','loft','inn'}
    if not shop:
        b(0,-d/2,hs/2,w,.14,hs-.19,wall)
        b(0,-d/2-.09,1.04,w*.34,.12,1.7,wf)
        for q in range(8): b((q-3.5)*w*.041,-d/2-.158,1.05,.025,.025,1.64,DARK)
        for u in [-w*.29,w*.29]:
            b(u,-d/2-.10,1.67,w*.17,.11,.72,DARK)
            for q in range(4):b(u+(q-1.5)*w*.035,-d/2-.17,1.67,.028,.04,.7,wf)
    else:
        b(0,-d/2+.12,hs-.49,w,.09,.68,wall)
        for sign in (-1,1):
            u=sign*w*.46
            b(u,-d/2-.18,1.33,w*.13,.08,2.05,wf,sign*.54)
        for j in range(8):
            b(-w*.4+j*w*.11,d*.32,.44,.05,d*.25,.09,DARK)
        shelf(0,d*.33,.38,w*.7,d*.17,2.15,b,p,R)
        if kind=='loft':
            b(0,-d/2+.03,h+.10,w,.16,1.54,wall)
            for j in range(3):
                u=(j-1)*w*.28
                b(u,-d/2-.10,h+.18,w*.19,.10,.90,DARK)
                for k in range(5):b(u+(k-2)*w*.034,-d/2-.17,h+.17,.038,.035,.9,wf)
        if kind in ('inn','shop'):
            # pitched canvas awning, real mesh with sag at center, individually lobed edge
            cw=w*.90; lv=-d/2-1.7; co=R.choice(CLOTH)
            for i in range(10):
                u0=-cw/2+i*cw/10; u1=u0+cw/10
                sag0=.075*math.sin(i*math.pi/10);sag1=.075*math.sin((i+1)*math.pi/10)
                f([(u0,-d/2,2.63),(u1,-d/2,2.63),(u1,lv,2.12-sag1),(u0,lv,2.12-sag0)],co)
                f([(u0,lv,2.12-sag0),(u1,lv,2.12-sag1),(u1-.035,lv,1.98-sag1),((u0+u1)/2,lv,1.94-sag0),(u0+.035,lv,1.98-sag0)],co)
            for u in (-cw*.46,cw*.46):
                b(u,lv,.99,.10,.11,2.05,wf)
                e((u,lv,2.12),(u,-d/2,2.56),.09,.09,wf)
            shelf(0,lv+.45,.26,w*.64,.64,1.0,b,p,R)
    # Roof profile follows a steep ridge that eases at eaves, instead of a triangle.
    depth=d/2+.61; width=w/2+.53; eaves=hs+.06; rise=max(1.02,d*.24)
    def rz(t,u=0):return eaves+rise*(1-t)**1.46+.20*(abs(u)/width)**5*t**2
    for sign in (-1,1):
        for j in range(6):
            v0=j/6; v1=(j+1)/6
            for i in range(10):
                ua=width*(i/5-1);ub=width*((i+1)/5-1)
                f([(ua,sign*depth*v0,rz(v0,ua)-.019),(ub,sign*depth*v0,rz(v0,ub)-.019),(ub,sign*depth*v1,rz(v1,ub)-.019),(ua,sign*depth*v1,rz(v1,ua)-.019)],TILE[1])
        n=max(9,int(w/.19))
        for i in range(n+1):
            u=-width+(2*width/n)*i
            for j in range(8):
                t0=j/8;t1=(j+1)/8
                cyl(p(u,sign*depth*t0,rz(t0,u)+.028),p(u,sign*depth*t1,rz(t1,u)+.028),.051,TILE[R.randrange(len(TILE))],n=5)
            if i%2==0:
                e((u,sign*depth,.0+rz(1,u)-.075),(u,sign*depth*.83,rz(.83,u)-.075),.056,.085,wf)
        for u in (-width,width):
            for j in range(6):
                t0=j/6;t1=(j+1)/6
                e((u,sign*depth*t0,rz(t0,u)+.015),(u,sign*depth*t1,rz(t1,u)+.015),.105,.15,TILE[0])
    for side in (-1,1):
        u=side*(w/2-.01)
        f([(u,-d/2,hs),(u,0,rz(0)-.13),(u,d/2,hs)],wall)
    cyl(p(-width-.07,0,rz(0)+.072),p(width+.07,0,rz(0)+.072),.110,TILE[0],n=8)
    for sign in (-1,1):
        e((sign*width*.65,0,rz(0)+.073),(sign*(width+.14),0,rz(0)+.19),.13,.12,TILE[0])
    if shop and seed%3==0:
        u=w*.34; v=-d/2-.46; k=2.74
        e((u,-d/2,k+.19),(u,v-.36,k+.19),.058,.064,wf)
        anchor=p(u,v,k+.13)
        group(f'店招布幌 {seed}',motion='flag',pivot=anchor,phase=seed*.77)
        for i in range(6):
            v0=v-.31+i*.102;v1=v0+.102
            uu=u+.05*math.sin(i*math.pi/5);un=u+.05*math.sin((i+1)*math.pi/5)
            shade=CLOTH[(seed//3)%len(CLOTH)]
            for j in range(7):
                def cotton(di,dj):
                    t=(j+dj)/7;v2=v0+.102*di
                    return (u+(.055*math.sin((i+di)*math.pi/5)+.072*math.sin(t*5+seed))*t,v2+.083*t*t,k+.12-.681*t+.024*math.sin((i+di)*2+seed)*t)
                f([cotton(0,0),cotton(1,0),cotton(1,1),cotton(0,1)],shade if j!=5 else CLOTH[2])
    R=state

def shelf(u,v,z,w,d,h,b,p,r):
    top=z+h
    for s in (-1,1):
        for t in (-1,1):b(u+s*w*.46,v+t*d*.36,z+h*.42,.10,.10,h*.87,DARK)
    for dz in (h*.36,h*.86):
        b(u,v,z+dz,w,d,.083,r.choice(WOOD))
        for j in range(r.randint(4,9)):
            uu=u+r.uniform(-w*.44,w*.44);vv=v+r.uniform(-d*.37,d*.37)
            typ=r.randrange(3); size=r.uniform(.067,.15); k=z+dz+.054
            if typ==0:
                m=r.choice(JAR)
                for a,c,rf,rt in [(0,.05,.73,1),(.05,.17,1.0,.65),(.17,.22,.65,.56),(.22,.24,.56,.72)]:
                    cyl(p(uu,vv,k+a),p(uu,vv,k+c),size*rf,m,n=8,r2=size*rt)
                cyl(p(uu,vv,k+.237),p(uu,vv,k+.246),size*.42,DARK,n=8)
            elif typ==1:
                cyl(p(uu,vv,k),p(uu,vv,k+.14),size*.71,BASKET,n=9,r2=size)
                cyl(p(uu,vv,k+.129),p(uu,vv,k+.145),size*.84,r.choice(JAR),n=8)
            else:
                b(uu,vv,k+.036,size*2,size*.95,.071,r.choice(CLOTH),r.uniform(-.5,.5))

def gate():
    # Based on the Palace Museum scroll: battered plinth, square lintel and
    # lateral stair, not a vaulted Ming gate. Dimensions are a film reconstruction.
    from geo import solid
    r=random.Random(87377);pick=r.choice
    X=75.90
    brick=[('stone',c) for c in ('#89745e','#8a7964','#91806d','#8f7965','#907d64','#82715e')]
    earth=[('soil',c) for c in ('#a28a6a','#a58c6c','#a48b6b','#a18a69','#a18a69')]
    red=('wood','#874a32'); dark=('wood','#4c3627'); ochre=('wood','#a27047')
    iron=('metal','#39352e'); flint=('stone','#ac9878')
    def taper(z0,z1,a,b,c,d,y0,y1,m):
        solid([(x,y,z) for z,L,H in ((z0,a,b),(z1,c,d))
               for x,y in ((L,y0),(H,y0),(H,y1),(L,y1))],m)
    def half(z):return 3.40-.94*(z-2.40)/7.60
    group('城门｜板筑土墙、斜收砖台与直梁通道')
    for s in (-1,1):
        # Tamped lifts and a narrow cap. The passage is centred on the road at y=0.
        cy=s*24.1
        for k in range(16):
            z=2.36+k*.352
            h=2.94-.071*k
            taper(z,z+.352,X-h,X+h,X-h+.071,X+h-.071,cy-17.9,cy+17.9,pick(earth))
        box((X,cy,8.06),(3.88,35.8,.17),STONE[1])
        for u in (-1,1):
            box((X+1.60*u,cy,8.47),(.41,35.8,.74),earth[2])
            box((X+1.60*u,cy,8.86),(.48,35.8,.11),STONE[2])
        # Keep the throat straight and use sloping outer walls.
        for k in range(32):
            z0=2.32+.24*k;z1=z0+.24
            y0=2.79 if k<27 else -.005
            y1=7.79-(k+.0)*.045
            y2=y1-.045
            h0,h1=half(z0),half(z1)
            solid([(X+u*h,s*y,z) for z,h,t in ((z0,h0,y1),(z1,h1,y2))
                for u,y in (((-1,y0),(1,y0),(1,t),(-1,t)) if s>0 else
                            ((-1,t),(1,t),(1,y0),(-1,y0)))],brick[1])
            for face in (-1,1):
                # Slight variation across modular bonded brick courses; no flat brick decal.
                a=y0
                while a<y2-.02:
                    b=min(y2,a+(.34 if k%2 and a==y0 else r.uniform(.66,.83)))
                    pts=[(X+face*(h+.012),s*y,z) for h,z in ((h0,z0+.01),(h1,z1-.009))
                         for y in (a+.008,b-.008)]
                    P,Q,R1,S=pts
                    quad(*((P,Q,S,R1) if s*face>0 else (Q,P,R1,S)),pick(brick))
                    a=b
        # Deep jambs, opening leaves lying against the tunnel walls, iron straps and studs.
        for u in (-1,1):
            box((X+u*2.32,s*2.755,5.53),(.34,.25,6.28),dark)
            box((X+u*2.32,s*2.73,2.61),(.47,.39,.45),STONE[2])
        for k in range(10):
            box((X-2.18+k*.268,s*2.67,5.53),(.261,.17,6.10),pick(WOOD))
        for z in (2.97,4.66,6.43,8.10):
            box((X-.98,s*2.559,z),(2.75,.061,.13),iron)
            for k in range(7):
                cyl((X-2.17+k*.391,s*2.54,z),(X-2.17+k*.391,s*2.50,z),.036,ochre,6,.021)
        box((X+s*2.59,0,8.58),(.44,6.28,.45),dark)
        box((X+s*2.68,0,8.81),(.33,6.68,.13),ochre)
        for j in range(-10,11):
            box((X+s*2.63,j*.277,9.12),(.16,.111,.58),pick(WOOD))
        box((X+s*2.63,0,9.46),(.32,6.27,.15),dark)
    for i in range(9):box((X+(.54*i-2.16),0,8.70),(.26,5.60,.22),pick(WOOD))
    box((X,0,10.11),(5.49,13.08,.24),STONE[1])
    box((X,0,10.30),(5.69,13.20,.16),dark)
    # An external stair climbs the side of the pass; its top landing links to the gallery.
    group('城门｜侧梯、挑台与栏槛')
    x=72.09; y=-16.84; n=40; z=2.39; run=.251; rise=(10.38-z)/n
    # Continuous battered stair cheek; do not expose 40 vertical columns below the treads.
    solid([(x+u*hw,y+v*n*run,h(v)) for hw,h in
           ((.915,lambda v:2.26),(.847,lambda v:z+v*n*rise-.047))
           for u,v in ((-1,0),(1,0),(1,1),(-1,1))],brick[2])
    for k in range(n):
        zz=z+(k+1)*rise
        box((x,y+(k+.5)*run,zz-.155),(1.67,run+.0001,.31),brick[2])
        box((x,y+(k+.425)*run,zz-.032),(1.83,run+.038,.065),pick(STONE))
    for s in (-1,1):
        xx=x+s*.823
        for i in range(0,n+1,4):
            box((xx,y+i*run,z+i*rise+.39),(.119,.119,1.03),red)
        for d in (.265,.895):
            beam((xx,y,z+d),(xx,y+n*run,10.38+d),.113,.087,ochre)
    box((72.62,-5.70,10.23),(2.95,2.29,.29),dark)
    for yy in (-6.48,-5.02):
        beam((73.5,yy,7.27),(71.42,yy,10.14),.21,.25,red)
        box((72.74,yy,9.99),(3.36,.26,.24),red)
    def rail(p,q,n):
        a,b=p;c,d=q
        for i in range(n+1):
            box((a+(c-a)*i/n,b+(d-b)*i/n,10.824),(.106,.106,.978),red)
        for h in (.17,.46,.88):beam((a,b,10.38+h),(c,d,10.38+h),.088,.082,ochre)
    rail((71.26,-6.79),(71.26,-4.64),2); rail((71.26,-4.64),(73.18,-4.64),2)
    rail((73.18,-4.64),(73.18,6.41),10);rail((78.62,-6.41),(78.62,6.41),12)
    for s in (-1,1):rail((73.16,s*6.41),(78.64,s*6.41),5)
    group('城门｜单檐城楼、直棂与檐下铺作')
    box((X,0,10.53),(4.04,9.21,.31),red)
    box((X,0,11.87),(3.42,8.47,2.39),dark)
    for ax,w,d,n in ((0,4.35,1.82,5),(1,1.82,4.35,3)):
        for s in (-1,1):
            def b(t,u,z,l,f,h,m):
                if ax==0:box((X+s*u,t,z),(f,l,h),m)
                else:box((X+t,s*u,z),(l,f,h),m)
            step=2*w/n
            for j in range(n+1):
                t=-w+j*step
                b(t,d,11.88,.20,.21,2.54,red)
                b(t,d,13.05,.39,.42,.18,ochre)
                b(t,d+.13,13.17,.69,.50,.11,red)
                b(t,d+.23,13.29,.21,.91,.145,ochre)
                b(t,d+.54,13.37,.77,.25,.13,dark)
                for off in (-.275,.275):b(t+off,d+.38,13.27,.12,.54,.16,ochre)
                if j==n:continue
                b(t+step*.5,d,10.93,step,.15,.52,pick(WOOD))
                b(t+step*.5,d,11.17,step,.21,.094,ochre)
                b(t+step*.5,d,12.79,step,.17,.32,red)
                for i in range(1,10):b(t+i*.1*step,d,11.93,.041,.11,1.5,ochre)
            b(0,d+.54,13.50,2*w+.61,.19,.18,red)
    # Four curved roof planes with an actual hip, rolled ridge, raised tile courses and rafters.
    group('城门｜四坡筒瓦、脊饰与椽头')
    A=3.36; B=6.04; C=B-A
    def roof(x,y):
        t=max(abs(x),abs(y)-C)/A
        corner=(abs(x)/A*abs(y)/B)**4
        return X+x,y,13.72+1.94*(1-t)**1.55+.37*corner
    for side in (-1,1):
        for ax in (0,1):
            N=64 if ax==0 else 36
            def P(i,j):
                t=j/9;v=i*2/N-1
                return roof(side*A*t,v*(C+A*t)) if ax==0 else roof(A*t*v,side*(C+A*t))
            for i in range(N+1):
                for j in range(9):
                    a,b=P(i,j),P(i,j+1)
                    if i<N:
                        pts=(a,b,P(i+1,j+1),P(i+1,j))
                        quad(*(pts if (side>0)==(ax==0) else pts[::-1]),pick(TILE))
                    if j>=2 or ax==0:cyl(a,b,.045,TILE[0],5)
                if i%2==0:
                    a,b=P(i,5),P(i,9)
                    beam((a[0],a[1],a[2]-.12),(b[0],b[1],b[2]-.087),.093,.116,pick(WOOD))
                if i<N:beam(P(i,9),P(i+1,9),.131,.14,TILE[0])
            if ax==0:
                for end in (0,N):
                    for j in range(9):
                        a,b=P(end,j),P(end,j+1)
                        cyl(a,b,.111,TILE[2],7)
        yy=side*C
        beam((X,yy,15.65),(X,yy+side*.22,16.08),.182,.182,TILE[0])
    cyl((X,-C,15.72),(X,C,15.72),.155,TILE[1],8)
    group('城门｜边石和成对车辙')
    for i in range(38):
        xx=60+i*.75
        for s in (-1,1):
            if not 72.2<xx<79.7:
                box((xx,s*2.96,2.405),(r.uniform(.42,.72),r.uniform(.32,.56),.031),pick(STONE),r.uniform(-.16,.18))
            if r.random()>.87: continue
            def y(t):return s*.55+.22*math.sin(.30*t)
            w=r.uniform(.060,.10)
            quad((xx,y(xx)-w,2.403),(xx+.75,y(xx+.75)-w,2.403),(xx+.75,y(xx+.75)+w,2.403),
                 (xx,y(xx)+w,2.403),('ground',pick(('#967e5f','#978360','#988463'))))

def build():
    FOOTPRINTS.clear()
    reserve(76,0,6.4,84,0,False)
    # Riverfront is asymmetrical, with proper rear buildings and vacant gaps.
    for side in (-1,1):
        for i in range(14):
            yy=-66+i*10.32+R.uniform(-2.25,2.25)
            if abs(yy)<7.2: continue
            xx=side*(27.2+R.uniform(.2,5.4))
            w=R.uniform(4.4,8.2);d=R.uniform(4.0,6.4)
            typ=('shop' if i%3 else 'plain') if side<0 else ('inn' if i%5==0 else 'shop' if i%3 else 'loft')
            house(xx,yy,2.4,w,d,R.uniform(2.5,3.4),-side*math.pi/2+R.uniform(-.08,.08),typ,400+i+50*(side+1))
            if i%2!=1 and abs(yy)>13:
                house(xx+side*R.uniform(10,15),yy+R.uniform(-3,3),2.4,R.uniform(4,7),R.uniform(4,6),R.uniform(2.55,3.3),R.uniform(-.3,.3),'plain',500+i+50*(side+1))
    for x in (26,33.5,43.7,54,62,83,92,103,115,129):
        for sign in (-1,1):
            if sign==1 and x in (33.5,54):continue
            w=R.uniform(5.0,8.1); d=R.uniform(4.2,6.5)
            house(x,sign*(7.7+R.uniform(1.45,3.8)),2.4,w,d,R.uniform(2.8,3.7),0 if sign>0 else math.pi,'loft' if int(x+sign)%3==0 else 'shop',int(1000+x*2+sign))
    for i in range(9):
        y=-119+i*12+R.uniform(-3,3)
        if y>-74:continue
        house(-33+R.uniform(-9,4),y,2.4,R.uniform(3.9,6.2),R.uniform(3.2,5.1),2.45,R.uniform(-1,1),'plain',1500+i)
    gate()
    street_life()

def street_life():
    # Objects are distributed as used spaces, not as uniformly scattered noise.
    for i,(x,y,a) in enumerate([(29,-5.3,.25),(44,6.6,2.60),(-23,11,.61),(64,-5.4,3.2),(-25,-52,.08),(93,5.2,.28)]):
        p=transform(x,y,2.4,a);group(f'停放木轮车 {i}')
        wf=WOOD[i%len(WOOD)]
        for k in range(8):
            box(p((k-3.5)*.19,0,.77),(.177,.95,.079),WOOD[k%len(WOOD)],a)
        for sign in (-1,1):
            beam(p(-.83,sign*.42,.71),p(.87,sign*.42,.71),.11,.12,wf)
            beam(p(.76,sign*.39,.7),p(2.2,sign*.45,.57),.105,.081,wf)
        cyl(p(0,-.69,.61),p(0,.69,.61),.075,DARK,n=8)
        for sign in (-1,1):
            v=sign*.61
            for j in range(12):
                t0=j*math.tau/12;t1=(j+1)*math.tau/12
                P=(.575*math.cos(t0),v,.61+.575*math.sin(t0))
                Q=(.575*math.cos(t1),v,.61+.575*math.sin(t1))
                beam(p(*P),p(*Q),.095,.070,DARK)
                beam(p(0,v,.61),p(*P),.045,.043,wf)
            cyl(p(0,v-.11,.61),p(0,v+.11,.61),.105,wf,n=10)
        for k in range(2+i%3):
            u=(k-1)*.34
            if k%2==0:
                for j in range(10):
                    aa=j*math.tau/10
                    cyl(p(u+.135*math.cos(aa),.14+.105*math.sin(aa),.83),p(u+.125*math.cos(aa),.12+.092*math.sin(aa),1.039),.024,BASKET,n=5)
                cyl(p(u,.14,.83),p(u,.13,1.032),.134,BASKET,n=10,r2=.149)
            else:
                box(p(u,.1,.962),(.31,.32,.26),CLOTH[(i+k)%len(CLOTH)],a-.09)
                box(p(u,.1,1.098),(.033,.322,.014),DARK,a-.09)
    for i,(x,y) in enumerate([(30.2,4.45),(36,-5.15),(56,5.6),(88,-4.9),(-23,-15),(24,21),(24,-28)]):
        group(f'街市散置器物 {i}')
        for j in range(2+i%4):
            xx=x+R.uniform(-.48,.48);yy=y+R.uniform(-.46,.46);z=2.42
            r=R.uniform(.13,.26);co=R.choice(JAR)
            for k,(base,top) in enumerate(((.61,.88),(.88,1),(1,.94),(.94,.68),(.68,.51),(.51,.59))):
                cyl((xx,yy,z+r*k*.35),(xx,yy,z+r*(k+1)*.35),r*base,co,n=12,r2=r*top)
            cyl((xx,yy,z+r*2.055),(xx,yy,z+r*2.064),r*.43,DARK,n=12)
    group('磨损石阶与街边脚印状泥面')
    for i in range(36):
        x=20+i*1.62
        for side in (-1,1):
            if R.random()<.19:continue
            box((x+R.uniform(-.28,.28),side*R.uniform(3.85,4.42),2.417),(R.uniform(.35,.92),R.uniform(.21,.48),R.uniform(.025,.045)),R.choice(STONE),R.uniform(-.55,.55))
