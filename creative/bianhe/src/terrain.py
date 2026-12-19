"""River towpath, spring willows, distant banks, villages. Stylised inferred plan."""
import random, math
from math import sin,cos,sqrt,pi
from geo import *
R=random.Random(616)
U=R.uniform;P=R.choice
def palette(t,c):return [(t,'#'+s) for s in c.split()]
stones=palette('stone','86765e 9f947b 8c836e 87775b 887e6c 726a59 776f5c 726c60 8e897a')
soil=palette('soil','75694c 817654 867959 87795f 897d65 746854 706044')
reed=palette('leaf','9e975c 9a9459 8d9054 a6a565 788653 859956 979f67')
greens=palette('leaf','76864b 72784a 879450 8a9147 909d52 677343 696e41 839251 99a356')
moss=palette('moss','535d37 697043 545c41 737245 8c8854')
barks=palette('bark','503f2c 584733 524335 645441 70604d')
bld=palette('plaster','ae9d80 a3947b b4a68a c4b89c ccb78c 9f8f6d')
tile=palette('tile','4b4c46 564f44 605448 615a50 595346 494946 535249')
def bend(y):
    r=max(0,abs(y)-75)
    return (1 if y>=0 else -1)*min(45,r*r*.012)
def edge(y,s):
    t=min(1,max(0,(abs(y)-53)/23))
    return bend(y)+s*(18+t*(sin(y*.22)*1.6+cos(y*.06)*2.1))
def ground():
    group('汴河水面 • 缓流绢波',motion='water')
    for i in range(-120,120):
        y=i*2
        for k in range(-6,6):
            def pt(j,w):return (j*4+bend(w),w,0)
            quad(pt(k,y),pt(k+1,y),pt(k+1,y+2),pt(k,y+2),('water','#657769'))
    for s in (-1,1):
        group('汴河｜东岸车道' if s>0 else '汴河｜西郊堤岸')
        for y in range(-234,234,2):
            x1=edge(y,s);x2=edge(y+2,s)
            q=lambda x,y,z:(x,y,z)
            for a,b,z1,z2,mat in [(0.,12,2.399,2.399,('ground','#ad936b')),(12,235,2.399,2.399,('ground','#a08b66'))]:
                if s<0 and abs(y)>65:mat=('soil','#80794f')
                if s>0 and abs(y)>104:mat=('soil','#8a8357')
                quad((x1+s*a,y,z1),(x1+s*b,y,z2),(x2+s*b,y+2,z2),(x2+s*a,y+2,z1),mat)
            quad((x1,y,2.394),(x2,y+2,2.394),(x2,y+2,-1),(x1,y,-1),('mud','#675949'))
            if abs(y)>55:
                U(1.3,2.4);U(1.3,2.4)
                shoal=lambda Y: 2.13+.44*sin(Y*.337)+.21*cos(Y*1.867)
                q1=x1-s*shoal(y);q2=x2-s*shoal(y+2)
                P(soil)
                k1=x1-s*shoal(y)*.69;k2=x2-s*shoal(y+2)*.69
                a=(k1,y,.36+.09*sin(y*.826));b=(k2,y+2,.36+.09*sin((y+2)*.826))
                quad((x1,y,2.412),(x2,y+2,2.412),b,a,('soil','#7b754d'))
                quad(a,b,(q2,y+2,-.15),(q1,y,-.15),('mud','#5f633f'))
            if abs(y)<65:
                for i in range(2):
                    yy=y+i+U(-.15,.15)
                    x=edge(yy,s)
                    if abs(y)<52 and R.random()<.18:
                        cyl((x+s*.30,yy,2.38),(x+s*.29,yy,2.87),.119,P(barks),8,.144)
                        beam((x+s*.34,yy-.20,2.79),(x+s*.34,yy+.2,2.79),.104,.102,P(barks))
        group('叠砌石脚与系舟桩')
        for i in range(7):
            h=.383
            y=-55-U(.1,1.4)
            while y<55:
                l=U(.64,1.44) if i<6 else U(.92,1.64)
                z=2.4-(6-i)*h
                m=P(stones) if i>2 else P(soil)
                if i<3 and R.random()<.3:m=P(moss)
                x=edge(y,s)-s*U(.003,.07)
                box((x,y+l*.5,z-h*.50+U(-.008,.008)),(.64 if i==6 else .45,l-.009,h-U(.008,.02)),m,U(-.016,.016))
                if i<=2 and R.random()<.33:
                    box((x-s*.22,y+l*.6,z-U(.016,.12)),(.015,l*U(.3,.9),U(.025,.114)),P(moss),U(-.10,.10))
                y+=l
        group('岸边杂草与水芦')
        for i in range(175):
            y=U(-99,99)
            if abs(y)<6:continue
            if abs(y)<55:
                x=edge(y,s)+s*U(.4,.72);z=2.39
            else:
                x=edge(y,s)-s*U(1.78,2.57);z=-.08
            for k in range(R.randrange(5,20)):
                a=U(0,2*pi);l=U(.08,.36) if z>1 else U(.55,1.48);w=l*U(.025,.079)
                xx=x+U(-.14,.14); yy=y+U(-.22,.22)
                tri((xx-w*sin(a),yy+w*cos(a),z),(xx+w*sin(a),yy-w*cos(a),z),(xx+l*.4*cos(a),yy+l*.4*sin(a),z+l),P(reed))
        # footsteps, dry straw, chips: broken, irregular contact at the stone edges
        group('车马走出的尘泥边缘')
        for i in range(1650):
            x=18.65+U(0,1)**2*6.6;y=U(-68,68)
            if i%4==0:x=U(19,75);y=P((-1,1))*U(2.4,5.4)
            x*=s
            m=P(soil);r=U(.012,.093);z=2.401
            tri((x-r,y,z),(x+.7*r,y+.89*r,z),(x+r,y-.87*r,z+.025),m)
        if s>0:
            for yy in (-.55,.55):
                for k in range(-2,3):
                    for i in range(99):
                        if R.random()<.09:continue
                        x=18+i*.79;y=yy+.159*sin(x*.27+k*.04)+.045*k
                        y2=yy+.159*sin((x+.79)*.27+k*.04)+.045*k
                        r=.024+U(0,.01)
                        P(['#98815e','#9e8662','#a58b66']) # Tracks now in ground shading; preserve seed.
def willow(x,y,H,seed,bare=False):
    R=random.Random(seed);U=R.uniform;P=R.choice;b=P(barks)
    group('柳树盘根 %02d'%seed)
    z=2.36
    start=(x,y,z);h0=H*U(.20,.28)
    end=(x+U(-.41,.41),y+U(-.41,.41),z+h0)
    # Tapered fluted bark: the root flare, knotted waist and fork are continuous.
    rings=[];rseed=random.Random(seed*13)
    for j,(frac,scale) in enumerate(((0.,.056),(.108,.049),(.36,.038),(.63,.033),(.89,.029),(1.015,.022),(1.17,.016))):
        c=add(start,mul(sub(end,start),frac))
        radius=H*scale
        rings.append([add(c,(cos(k*.392699+frac*.32)*radius*(1+.13*sin(k*5+j*.45)),sin(k*.392699+frac*.32)*radius*(1+.11*sin(k*5+j*.68)),rseed.uniform(-.038,.038))) for k in range(16)])
    for a0,b0 in zip(rings,rings[1:]):
        for k in range(16):quad(a0[k-1],a0[k],b0[k],b0[k-1],b if k%5 else rseed.choice(barks))
    for k in range(15):
        a=k*2.4; q=(cos(a),sin(a),0);p0=add(start,mul(q,H*.048))
        p1=add(add(start,mul(sub(end,start),.53)),mul(q,H*.036))
        p2=add(end,mul(q,H*.023))
        cyl(p0,p1,.023,rseed.choice(barks),5,.014)
        cyl(p1,p2,.015,rseed.choice(barks),5,.008)
    for i in range(7):
        a=i*2*pi/7;L=U(.54,1.26)
        cyl(add(start,(0,0,.35)),add(start,(L*cos(a),L*sin(a),.028)),.165,P(barks),5,.025)
    twigs=[]
    for i in range(R.randint(5,8)):
        a=i*2.4+U(-.45,.45);h=H*U(.35,.64);l=H*U(.11,.34)
        dx,dy=cos(a)*l,sin(a)*l
        v=add(end,(-.043*cos(a),-.043*sin(a),-.115));thick=H*.0208
        for j in range(3):
            m=(v[0]+dx*(.08+.25*j)+U(-.24,.24),v[1]+dy*(.08+.25*j)+U(-.24,.24),v[2]+h*(.49-j*.15))
            cyl(v,m,thick,b,6,thick*.62)
            if j>0:
                for k in (-1,1):
                    w=add(v,(dx*.53+dy*k*.49,dy*.51-dx*k*.48,h*U(.13,.40)))
                    cyl(v,w,thick*.75,b,5,.016);twigs.append(w)
            v=m;thick*=.68
        twigs.append(v)
    group('柳梢随风 %02d'%seed,motion='branch',pivot=(x,y,z+h0),phase=seed*.781)
    for t in twigs:
        for k in range(R.randrange(3,6)):
            w=add(t,(U(-.95,.95),U(-.95,.95),U(-.02,.85)))
            u=add(w,(U(-.42,.42),U(-.42,.42),U(-.74,.08)))
            m=P(barks)
            tri(add(t,(-.020,-.007,0)),add(t,(.020,.007,0)),w,m)
            tri(add(w,(0,-.013,0)),add(w,(0,.013,0)),u,m)
            if bare:continue
            # Branch-crown clusters; fully three-dimensional growing sprays on this twig.
            if R.random()<.51:
                axis=norm(sub(w,t));end1=add(w,(U(-.36,.36),U(-.29,.29),U(-.15,.27)))
                tint=P(greens)
                for j1 in range(7):
                    r=j1/6;v1=add(w,mul(sub(end1,w),r));phi1=j1*2.4+w[1]
                    d=(cos(phi1),sin(phi1),0)
                    m1=add(v1,mul(d,.082))
                    tip=add(add(v1,mul(d,.139)),(0,0,U(-.21,-.13)))
                    rate=mul((-d[1],d[0],.38),U(.025,.047))
                    quad(v1,add(m1,rate),tip,sub(m1,rate),tint if j1%2 else P(greens))
            for k in range(2+int(R.random()<.31)):
                a=w if k==1 else u
                h=U(.60,2.65)
                prev=a
                col=P(greens);theta=U(-pi,pi)
                for j in range(8):
                    q=(j+1)/8.;o=add(a,(sin(q*3+theta)*.18*q,.39*q+cos(q*5+theta)*.16*q,-q*h))
                    tri(add(prev,(-.008,0,0)),add(prev,(.008,0,0)),o,('bark','#6f6636'))
                    ang=theta+j*2.4;vx=cos(ang)*U(.04,.17);vy=sin(ang)*U(.06,.18)
                    for factor in (1,-1):
                        if factor<0 and R.random()<.24:continue
                        b0=add(prev,mul(sub(o,prev),.42 if factor<0 else .16))
                        mid=add(b0,(vx*.36*factor,vy*.36*factor,-.054))
                        tip=add(b0,(vx*.68*factor,vy*.68*factor,-U(.123,.25)))
                        offset=mul(norm((-vy,vx,.002)),U(.019,.037))
                        quad(b0,add(mid,offset),tip,sub(mid,offset),col if factor>0 else P(greens))
                    prev=o
def far_tree(x,y,h):
    m=P(barks);z=2.32
    cyl((x,y,z),(x+.13,y,z+h*.70),.19,m,5,.059)
    # Scrubby crowns: leaf sprays, not solid cones or cutout cards.
    k=9 if abs(x)<120 and abs(y)<125 else 5
    for t in range(k):
        a=t*2.4;w=U(.41,1.32);r=U(.05,.31)*h
        u=(x+r*cos(a),y+r*sin(a),z+U(.60,.90)*h)
        v=(x+r*.37*cos(a),y+r*.37*sin(a),u[2]-U(.5,1.45))
        tri((x-.088,y,z+h*.42),(x+.088,y+.035,z+h*.42),v,m)
        tri(add(v,(-.069,-.043,-.055)),add(v,(.069,.043,.055)),u,m)
        tint=P(greens+moss)
        for j in range(16 if k>5 else 8):
            a1=U(-pi,pi);r1=U(.16,1.44)*w
            c=add(u,(cos(a1)*r1,sin(a1)*r1,U(-.83,1.12)*w))
            d=U(.17,.69)*w;e=U(-1,1)*d
            v1=add(c,(d,e,.12));v2=add(c,(-d,-e,.05))
            m1=tint if R.random()<.61 else P(greens)
            tri(v1,v2,add(c,(e,-d,U(.18,.86))),m1)
            tri(v1,v2,add(c,(-e,d,U(-.14,.24))),m1)
def hut(x,y,w,d,h):
    z=2.40;hs=z+h
    box((x,y,z+h*.5),(w,d,h),P(bld));m=P(tile if x>0 else soil)
    for s in (-1,1):
        r=d*.32
        quad((x-w*.58,y,hs+r),(x+w*.58,y,hs+r),(x+w*.58,y+s*d*.62,hs),(x-w*.58,y+s*d*.62,hs),m)
        tri((x+s*w*.5,y-d*.5,hs),(x+s*w*.5,y,hs+r),(x+s*w*.5,y+d*.5,hs),P(bld))
        for j in [-1,0,1]:box((x+w*.3*j,y+s*d*.5,z+h*.54),(.8,.08,1.13),('wood','#49392c'))
    beam((x-w*.601,y,hs+r),(x+w*.601,y,hs+r),.16,.19,m)
def build():
    ground()
    group('远景底层 • 护城郊野')
    quad((-460,-460,-1.1),(460,-460,-1.1),(460,460,-1.1),(-460,460,-1.1),('soil','#9b9169'))
    for i,y in enumerate((-82,-68,-55,-39,-26,-12,9,24,41,55,69,86)):
        for s in (-1,1):
            if s>0 and i in (3,5,8):continue
            y1=y+U(-2,2)
            willow(edge(y1,s)+s*U(1.21,2.01),y1,U(5.4,9.4),411+i*2+s//2,(i%5==0))
    for i,(x,y) in enumerate([(36,6.76),(51,-5.29),(58,5.55),(69,7.96),(89,3.7),(107,-4.21),(19.86,-45.1),(19.33,20),(21.88,-10),(-20,-18),(-21,31),(19.44,58)]):
        willow(x,y,U(5.6,8.5),570+i,False)
    group('村落与城巷深处')
    for x in range(-162,173,11):
        for y in range(-145,155,12):
            if abs(x)<32+abs(bend(y)) or (abs(y)<72 and (abs(y)<17 and x>0 or abs(x)<48)) or abs(x-76)<7: continue
            if x<0 and R.random()<.65:continue
            if x>0 and R.random()<.17:continue
            if abs(x)<48 and y<0:continue
            if abs(y)<13 and x>85:continue
            hut(x+U(-1.1,1.1),y+U(-1.25,1.25),U(5,9.1),U(3.6,7.7),U(2.55,4.5))
    # Individual boundary rows, garden fences and storage crates break up bare lots.
    group('郊野 · 柴篱与门外菜圃')
    garden=random.Random(24)
    for i in range(165):
        x=garden.uniform(43,125);y=garden.choice((-1,1))*garden.uniform(19,82)
        if abs(x-76)<4:continue
        l=garden.uniform(.8,4.9);a=garden.uniform(-.13,.13)+garden.choice((0,0,pi/2))
        dx=cos(a);dy=sin(a);m=garden.choice(barks)
        h=garden.uniform(.6,1.31)
        for k in range(5):
            u=k*l/4
            cyl((x+dx*u,y+dy*u,2.39),(x+dx*u+.05,y+dy*u,2.4+h+garden.uniform(-.1,.1)),.044,m,5)
        for k in range(3):
            z=2.4+h*(.25+k*.3)
            beam((x,y,z),(x+l*dx,y+l*dy,z),.064,.07,m)
    group('汀洲 · 蘆葦草坡')
    reedr=random.Random(197)
    for i in range(1744):
        y=reedr.uniform(59.,133.);sgn=reedr.choice((-1,1));d=reedr.uniform(0,1)
        sw=2.13+.44*sin(y*.337)+.21*cos(y*1.867)
        x=edge(y,sgn)-sgn*sw*d;z=2.37-2.97*d if d<.69 else .30-1.8*(d-.69)
        for j in range(7):
            l=reedr.uniform(.26,1.25);a=reedr.uniform(0,pi*2);m=reedr.choice(greens+reed)
            base=(x+reedr.uniform(-.21,.21),y+reedr.uniform(-.26,.26),z-.15)
            tri(add(base,(-.05,-.035,0)),add(base,(.05,.035,0)),add(base,(l*cos(a)*.42,l*sin(a)*.42,l)),m)
    group('远岸早春林带')
    for i in range(840):
        x,y=U(-194,205),U(-184,200)
        if abs(x-bend(y))<27 or (abs(y)<77 and abs(x)<43) or (x>0 and abs(y)<16):continue
        far_tree(x,y,U(4.4,10.4))
    for i in range(105):
        y=U(92,162)
        far_tree(edge(y,1 if i%2==0 else -1)+U(-.35,.35),y,U(5.6,8.5))
