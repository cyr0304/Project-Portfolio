"""Background city depth and asymmetrical street activity; coordinate compatible with buildings."""
import math, random
from geo import box,beam,poly,cyl,group
from buildings import house, CLOTH, WOOD, STONE, BASKET, JAR, transform

def build():
    r=random.Random(1205)
    # Additional sides of the visible street beyond the gateway; reserves central pedestrian access.
    for i,(x,y,w,d,a) in enumerate([(87,-6.8,4.2,4.7,3.10),(89,6.0,4.8,4.9,.09),
                                  (95,-6.1,4,4.3,3.22),(97,6.2,5.1,4.1,.03),
                                  (104,-6.6,4.7,4.4,3.12),(107,5.2,4.2,4.1,-.06),
                                  (113,-1.3,7.3,4.8,-math.pi/2),(117,7.0,5.8,5.6,.45)]):
        house(x,y,2.4,w,d,r.uniform(2.6,3.3),a,'loft' if i in (1,6) else 'shop',363+i)
    for i,(x,y,a,typ) in enumerate([(27,5.65,.04,0),(31,-4.9,2.98,1),(39,5.75,-.14,1),
            (47,-5.05,3.27,0),(56,4.95,.13,2),(62,-4.93,3.08,0),(89.7,4.72,.10,1),
            (97,-4.95,3.07,2),(-24.7,11.3,-1.51,1),(24.8,-18.0,1.51,0)]):
        group(f'街边货摊 {i:02d}')
        p=transform(x,y,2.4,a); mat=r.choice(WOOD); c=CLOTH[(i+2)%len(CLOTH)]
        w=r.uniform(1.1,2.05); d=r.uniform(.62,.94); h=r.uniform(.62,.83)
        for s in (-1,1):
            for t in (-1,1):
                box(p(s*w*.41,t*d*.34,h*.47),(.084,.086,h*.95),mat,a)
            beam(p(s*w*.37,-d*.38,.19),p(s*w*.37,d*.38,.22),.078,.078,mat)
        for j in range(6):
            box(p((j-2.5)*w/6,0,h),(w/6-.012,d+.125,.067),r.choice(WOOD),a)
        if typ==0:
            for j in range(12):
                xx=r.uniform(-w*.43,w*.43); yy=r.uniform(-d*.43,d*.43); b=r.uniform(.08,.19)
                box(p(xx,yy,h+.054+j*.001),(b*1.65,b,.034),CLOTH[r.randrange(len(CLOTH))],a+r.uniform(-.07,.07))
            poly([p(-w*.48,-d*.58,h+.043),p(w*.46,-d*.58,h+.043),p(w*.39,-d*.585,h-.28),p(-w*.40,-d*.585,h-.35)],c)
        elif typ==1:
            for j in range(3):
                xx=(j-1)*w*.29; yy=r.uniform(-d*.2,d*.2); b=r.uniform(.138,.193)
                cyl(p(xx,yy,h+.037),p(xx,yy,h+.195),b*.73,BASKET,n=14,r2=b)
                for k in range(13):
                    u=xx+r.uniform(-.59,.59)*b; v=yy+r.uniform(-.49,.49)*b
                    z=h+r.uniform(.16,.20); bb=r.uniform(.022,.047)
                    cyl(p(u,v,z),p(u,v,z+bb),bb,('ground',r.choice(['#70824a','#9a953f','#846047','#af9265'])),n=7,r2=bb*.79)
        else:
            for j in range(6):
                xx=(j/5-.5)*w*.83; yy=r.uniform(-d*.29,d*.31); radius=r.uniform(.054,.10); z=h+.034
                m=r.choice(JAR)
                for k,(aa,bb) in enumerate(((.7,1),(1,.88),(.88,.56),(.56,.63))):
                    cyl(p(xx,yy,z+k*.07),p(xx,yy,z+(k+1)*.07),radius*aa,m,n=9,r2=radius*bb)
        if i in (0,2,5,7,9):
            # half-folded roll of awning cloth: stitching spans multiple fascia faces.
            post=v=-d*.39
            pts=[]
            for xx in (-w*.53,w*.53):
                beam(p(xx,v,.025),p(xx,v,2.05),.072,.072,mat)
            beam(p(-w*.60,v,2.03),p(w*.6,v,2.03),.052,.052,mat)
            for j in range(9):
                u0=(j/9-.5)*w*1.13;u1=((j+1)/9-.5)*w*1.13
                z0=1.94-.034*math.sin(j*.72);z1=1.94-.034*math.sin((j+1)*.72)
                poly([p(u0,v+.36,2.19),p(u1,v+.36,2.19),p(u1,v-.49,z1),p(u0,v-.49,z0)],c)
                poly([p(u0,v-.49,z0),p(u1,v-.49,z1),p(u1,v-.503,z1-.092),p(u0,v-.505,z0-.093)],c)
        for j in range(i%4):
            changed=r.uniform(.1,.32);xx=(j-1)*.33
            m=r.choice(WOOD)
            box(p(xx,.40,.10),(.28,changed,.18),m,a+r.uniform(-.10,.10))
    group('市街坡脚泥石与脚步痕')
    for i in range(220):
        x=r.uniform(21,125); y=r.choice([-1,1])*r.uniform(3.45,5.45)
        if r.random()<.2:continue
        a=r.uniform(0,math.tau);scale=r.uniform(.026,.115)
        m=('ground',r.choice(['#98815c','#a3906c','#b3a37f','#786348','#a48657']))
        box((x,y,2.415),(scale*1.25,scale,.02),m,a)
