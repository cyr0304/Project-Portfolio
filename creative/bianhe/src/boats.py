"""汴河舟楫 • plank-built craft, bent mat roofs, sweeps, tackle and timber landings.

Reference: Palace Museum 新00087177, 张择端《清明上河图》卷, central bridge
and loading scenes https://www.dpm.org.cn/collection/paint/228226.html .
Dimensions, bank lengths and details hidden in the painting are interpretive.
Local +Y is forward. The two main vessels are clear of the arch and camera rail.
"""
import math, random
from math import pi, sin, cos
import geo
from geo import box,beam,quad,group,cyl,poly,solid

def palette(typ,*colors):
    return [(typ,'#'+h) for h in colors]

planks=palette('wood','765139','684635','745035','805e40','836346','72553e','674837')
deck=palette('wood','906b47','9c7c59','8d7050','a27b53','887055','957552','98734b')
walnut,wet,tar,rub,scar,batten,axle=palette('wood','503527','412f23','2f2822','533d2d','a5855d','765139','64432b')
lightrope,rope,darkrope=palette('basket','b49763','917349','684f31')
matting=palette('basket','b59363','ad895c','b09263','b69668','a68359','bea372')
shade=palette('basket','948467','8d7c5c','a08d67','9f8967','978162')
bales=palette('cloth','afa080','8c7657','b19060','ac906d','7b8471','b8a382')
sails=palette('cloth','c7af84','c4b18e','b49b72','a99576','a78758')
drapes=palette('cloth','7f4434','435855','7e7d66','596774','a77346','917659')
glazes=palette('ceramic','43372d','645341','806040','49352b','686954','795033')
black=('metal','#322e28')
rng=random.Random(9784)

def mix(a,b,t):
    return tuple(u+(v-u)*t for u,v in zip(a,b))

class Yard:
    def __init__(self,x,y,h=0,a=0,s=1,fine=True):
        self.x=x; self.y=y; self.a=a; self.h=h; self.s=s
        self.c=cos(a)*s; self.d=sin(a)*s; self.fine=fine
    def p(self,x,y,z):
        return self.x+self.c*x-self.d*y,self.y+self.d*x+self.c*y,self.h+self.s*z
    def b(self,x,y,z,w,l,h,m,a=0):
        box(self.p(x,y,z),(w*self.s,l*self.s,h*self.s),m,self.a+a)
    def e(self,u,v,w,h,m):
        beam(self.p(*u),self.p(*v),self.s*w,self.s*h,m)
    def cly(self,u,v,r,m,n=8,r2=None):
        cyl(self.p(*u),self.p(*v),r*self.s,m,n,None if r2 is None else r2*self.s)
    def q(self,a,b,c,d,m):
        quad(self.p(*a),self.p(*b),self.p(*c),self.p(*d),m)
    def rope(self,u,v,r=.017,drop=0.,m=rope,n=5):
        # Tubular, uncapped catenary approximation. The end faces disappear into fittings.
        if not drop:
            self.cly(u,v,r,m,5);return
        x,y,_=geo.frame(u,v)
        ring=[geo.mul(geo.add(geo.mul(x,a),geo.mul(y,b)),r) for a,b in geo.circle(5 if self.fine else 4)]
        for i in range(n+1):
            t=i/n; a,b,z=mix(u,v,t)
            new=[self.p(a+dx,b+dy,z+dz-4*t*(1-t)*drop) for dx,dy,dz in ring]
            if i:
                for k in range(len(new)):
                    quad(old[k-1],old[k],new[k],new[k-1],m)
            old=new
    def jar(self,x,y,z,h=.52):
        glaze=rng.choice(glazes)
        profile=[(.25,0),(.34,.33),(.36,.61),(.33,.77),(.21,.88),(.195,.95),(.23,.97),(.23,1),(.165,1),(.143,.88)]
        if not self.fine: profile=[profile[i] for i in [0,2,4,7,8,9]]
        pts=geo.circle(10 if self.fine else 7)
        for i,(r,t) in enumerate(profile):
            new=[self.p(x+a*h*r,y+b*h*r,z+t*h) for a,b in pts]
            if i:
                for k in range(len(pts)):quad(old[k-1],old[k],new[k],new[k-1],glaze if i<len(profile)-1 else tar)
            old=new
        poly(old,tar)
        if rng.random()<.52:
            self.cly((x,y,z+h),(x,y,z+h*1.04),h*.217,rng.choice(drapes),8,h*.19)
    def bundle(self,x,y,z,w=.65,l=.86,h=.4):
        # Seamed cargo baled in cloth and bound with crossed straw cords.
        m=rng.choice(bales); a=rng.uniform(-.09,.09);u,v=w*.5,l*.5
        def disp(dx,dy,t):
            return (x+dx*cos(a)-dy*sin(a),y+dy*cos(a)+dx*sin(a),z+t)
        for j,(scale,elev) in enumerate([(.84,0),(1.,.24),(1.,.76),(.83,1.)]):
            ring=[self.p(*disp(q*u*scale,t*v*scale,h*elev)) for q,t in [(-.84,-1),(.84,-1),(1,-.81),(1,.81),(.84,1),(-.84,1),(-1,.81),(-1,-.81)]]
            if j:
                for k in range(len(ring)):quad(last[k-1],last[k],ring[k],ring[k-1],m)
            else:poly(ring[::-1],m)
            last=ring
        poly(last,m)
        for sx in (-.51,.51):
            pts=[disp(u*sx,d*v,t*h+.006) for d,t in [(-.85,0),(-1,.23),(-1,.77),(-.82,1),(.82,1),(1,.77),(1,.23),(.85,0)]]
            for i in range(1,len(pts)):self.e(pts[i-1],pts[i],.023,.018,darkrope)
        self.e(disp(-u*.86,0,h+.01),disp(u*.86,0,h+.01),.023,.018,rope)
    def coil(self,x,y,z,r=.32):
        # Spiral laid on deck rather than a pile of identical detached rings.
        count=64 if self.fine else 32
        for i in range(count+1):
            t=i/count; a=t*pi*(8 if self.fine else 5);rad=r*(.4+.6*t)
            p=(x+rad*cos(a),y+.87*rad*sin(a),z+.02+.004*sin(2*a))
            if i:self.e(o,p,.043,.036,lightrope)
            o=p
        self.rope(o,(x+r*1.47,y+r*.63,z+.019),.019,0,lightrope)

class Hull(Yard):
    @staticmethod
    def w(y):
        t=y/8.
        return 1.83*(1-.44*max(-t,0)**3-.72*max(t,0)**4)
    @staticmethod
    def top(y):
        t=y/8.
        return 1.04+.37*max(-t,0)**3+.71*max(t,0)**4
    def fender(self,sign,y,sh):
        # Hemp-fibre fender. Two slings sit over the strake and secure the bundled core.
        x=sign*self.w(y)
        for t in [-1,1]:
            self.rope((x-sign*.155,y+.103*t,sh-.029),(x+sign*.136,y+.087*t,sh+.116),.018,.008,lightrope,3)
            self.rope((x+sign*.136,y+.087*t,sh+.116),(x+sign*.161,y+.036*t,sh-.237),.019,.026,darkrope,4)
        x+=sign*.155
        for j in range(10):
            r=.092+.042*sin((j+.18)*pi/10); z=sh-.205-j*.047
            self.cly((x,y,z-.041),(x,y,z),r,rope if j not in (1,8) else darkrope,9,r+.005)
        for a in [-1,1]:self.cly((x+.03*sign,y+.084*a,sh-.204),(x+.022*sign,y+.089*a,sh-.695),.014,darkrope,5)
    def rag(self,sign,y,col):
        # One hand towel lying over the wet rail. Hem follows the same folded surface.
        def pt(u,i):
            q=y+.563*u+.013*i+.003*i*sin(8*u)
            x,z=[(-.24,-.105),(-.079,.071),(-.047,.10),(.07,.098),(.099,.064),(.088,-.104),(.067,-.246),(.081,-.334)][i]
            fold=sin(16*u+.157*i)+.49*cos(29*u-.28*i)
            return ((self.w(q)+x+.016*fold)*sign,q,self.top(q)+z+.009*fold+.005*i*sin(3.84*u)+max(i-4,0)*.048*(u-.5))
        for i in range(7):
            for k in range(14):
                u=k/14; v=(k+1)/14
                self.q(pt(u,i),pt(v,i),pt(v,i+1),pt(u,i+1),col)
                if i==6:self.e(pt(u,i+1),pt(v,i+1),.014,.016,('cloth','#9f8563'))
    def wear(self,side,steps):
        # Localised tar stains, pegs at alternating joints and irregular waterline.
        rand=random.Random(56+int(abs(31*self.x))+side)
        def pt(y,level):
            # Interpolate exactly between the same stations used by the hull.
            section=max(0,min(steps-1,int((y+8)*steps/16)))
            u=section*16/steps-8; v=u+16/steps
            rows=[(.92,.08),(.956,.20),(.968,.35),(.976,.51),(.985,.67),(.992,.83),(1.,1.)]
            for (a,k),(b,l) in zip(rows,rows[1:]):
                if k<=level<=l:break
            width=a+(b-a)*(level-k)/(l-k)
            return mix((side*(self.w(u)*width+.0028),u,self.top(u)*level),(side*(self.w(v)*width+.0028),v,self.top(v)*level),(y-u)/(v-u))
        for i in range(steps*3):
            u=16*i/(3*steps)-8; v=16*(i+1)/(3*steps)-8
            if i==0:k=.138
            l=rand.uniform(.117,.167)
            self.q(pt(u,.081),pt(v,.081),pt(v,l),pt(u,k),wet)
            k=l
        for j in range(1,steps,2):
            y=j*16/steps-8
            for level in (.42,.74,.922):
                x,v,z=pt(y,level)
                self.cly((x-.023*side,v,z),(x+.009*side,v,z),.019,black,6,.014)
                if rand.random()<.45:self.e((x,v,z-.015),(x-.006*side,v+.003,z-.074),.013,.009,rub)
        for _ in range(18):
            y=rand.uniform(-7.27,7.22);z=rand.choice((.264,.412,.583,.734,.904))+rand.uniform(-.026,.023)
            self.q(pt(y,z),pt(y+.124,z+.012),pt(y+rand.uniform(.219,.535),z+.007),pt(y+.035,z+.001),rand.choice((scar,walnut,batten)))
    def shell(self):
        # Chines, wet band and separate strakes; the rail and wales follow the sheer.
        steps=32 if self.fine else 20
        widths=[.56,.84,.92,.956,.968,.976,.985,.992,1]
        heights=[-.56,-.17,.08,.20,.35,.51,.67,.83,1.]
        sidecols=[tar,tar,wet]+[rng.choice(planks) for _ in range(6)]
        def side(s,y,i):
            return s*self.w(y)*widths[i],y,self.top(y)*heights[i]
        for i in range(steps):
            u=-8+i*16/steps; v=-8+(i+1)*16/steps
            for s in [-1,1]:
                for k in range(len(widths)-1):
                    points=[side(s,u,k),side(s,v,k),side(s,v,k+1),side(s,u,k+1)]
                    self.q(*(points if s==1 else points[::-1]),sidecols[k])
                rails=[(8,.124,.147,walnut,0.),(5,.104,.087,wet,0.),(3,.112,.098,tar,0.)]
                if self.fine:rails.extend([(8,.027,.15,scar,.059),(7,.019,.029,walnut,0.)])
                for lev,ht,wd,m,dz in rails:
                    q1,q2=[side(s,j,lev) for j in (u,v)]
                    if s<0:q1,q2=q2,q1
                    solid([self.p(x+shift*s,w,z+dh+dz) for dh in (-ht*.5,ht*.5)
                           for (x,w,z),shift in ((q1,-wd*.5),(q1,wd*.5),(q2,wd*.5),(q2,-wd*.5))],m)
                if i%2==0:
                    self.b(s*(self.w(u)-.093),u,(self.top(u)+.805)*.5,.098,.106,self.top(u)-.76,batten)
                self.q((s*(self.w(u)-.112),u,.812),(s*(self.w(v)-.112),v,.812),
                       (s*(self.w(v)-.069),v,self.top(v)),(s*(self.w(u)-.069),u,self.top(u)),rub)
            self.q(side(-1,u,0),side(-1,v,0),side(1,v,0),side(1,u,0),tar)
        for s in [-1,1]:
            if self.fine:self.wear(s,steps)
            y=8*s
            for j in range(len(widths)-1):
                self.q(side(s,y,j),side(-s,y,j),side(-s,y,j+1),side(s,y,j+1),sidecols[j])
            self.e(side(-1,y,8),side(1,y,8),.16,.14,walnut)
            for lev in [3,5,7]:self.e(side(-1,y,lev),side(1,y,lev),.085,.08,wet)
        n=64 if self.fine else 40
        for j in range(n):
            y=-8+(j+.5)*16/n
            self.b(0,y,.771,self.w(y)*1.88,16/n-.008,.085,rng.choice(deck))
        for sign in [-1,1]:
            for y in [-6.28,5.46]:
                x=sign*(self.w(y)-.20)
                self.b(x,y,1.145,.156,.157,.72,rub)
                self.b(x,y,1.428,.152,.445,.09,walnut)
                for k in range(3):
                    self.cly((x,y,1.21+k*.045),(x,y,1.25+k*.045),.126,lightrope,7)
        for y,l in [(7.28,1.41),(-7.36,1.24)]:
            for i in range(6):
                yy=y+(i-2.5)*l/6
                self.b(0,yy,1.235 if y<0 else 1.225,1.87*self.w(yy),l/6-.008,.095,rng.choice(deck))
            self.b(0,y-math.copysign(l/2-.07,y),1.,self.w(y)*1.82,.084,.408,rub)
    def cover(self,start,end,r,foot,rise,mats,segments=10,ribs=8,close=(0,),open_side=True):
        # Half-elliptical rolled reed screen: mats lap in the direction of rain run-off.
        def arch(x,y,delta=0):
            return (r+delta)*sin(x),y,foot if abs(cos(x))<1e-7 else foot+(rise+delta)*cos(x)
        for j in range(ribs):
            y=start+(end-start)*j/ribs; v=start+(end-start)*(j+1)/ribs
            m=rng.choice(mats)
            for k in range(segments):
                u=pi*(k/segments-.5); w=u+pi/segments
                self.q(arch(u,y),arch(w,y),arch(w,v),arch(u,v),m)
        for i in range(ribs+1):
            y=start+(end-start)*i/ribs
            front=i==0 or i==ribs
            for j in range(segments):
                t=pi*(j/segments-.5)
                t2=t+pi/segments
                self.e(arch(t,y,.014),arch(t2,y,.014),.078 if front else .031,.064 if front else .035,batten if front else darkrope)
                if front and (0 if i==0 else 1) in close:
                    p,q=arch(t,y),arch(t2,y)
                    pts=[(p[0],y,foot),(q[0],y,foot),q,p]
                    self.q(*(pts if not i else pts[::-1]),mats[0])
            if front:self.e((-r,y,foot),(r,y,foot),.094,.088,walnut)
        for i in range(0,segments+1,2):
            theta=pi*(i/segments-.5)
            self.e(arch(theta,start-.072,.023),arch(theta,end+.072,.023),.052,.049,batten)
        if not open_side:return
        for sign in [-1,1]:
            x=sign*(r-.072)
            self.e((x,start,foot),(x,end,foot),.115,.128,batten)
            for k in range(5):
                y=start+(end-start)*k/4
                self.b(x,y,(foot+.81)*.5,.109,.124,foot-.76,rub)
                if k==4:continue
                l=(end-start)/4
                if k==1 or (sign>0 and k==2):
                    self.cly((x,y+.04,foot-.12),(x,y+l-.04,foot-.12),.102,matting[2],9)
                    for d in (.24,.78):
                        yy=y+l*d
                        self.cly((x,yy,foot-.12),(x,yy+.046,foot-.12),.115,darkrope,8)
                    continue
                self.b(x,y+.5*l,(foot+.97)/2,.043,l-.12,foot-.97,rng.choice(mats))
                if self.fine:
                    for p in range(5):
                        self.b(x+sign*.028,y+l*.5,foot-.14-p*(foot-.99)/5,.017,l-.12,.018,rope)
                self.b(x,y+.5*l,.99,.079,l-.11,.079,rub)
        for j in close:
            y=(start,end)[j]
            self.b(0,y,(foot+.85)*.5,2*r-.22,.06,foot-.85,rng.choice(mats))
            for x in (-.79,0,.79):self.b(x,y,(foot+.83)*.5,.081,.10,foot-.83,batten)
    def cabin(self):
        # Differentiated passenger cabin: timber muntins and light paper panels.
        for side in [-1,1]:
            x=1.16*side
            for i in range(6):
                y=-3.9+1.3*i
                self.b(x,y,1.975,.106,.122,2.32,walnut)
                if i==5:break
                self.b(x,y+.65,1.34,.08,1.232,1.02,batten)
                if i!=2:
                    self.b(x,y+.65,2.37,.028,1.232,1.,sails[1])
                    for j in range(1,6):self.b(x,y+1.3*j/6,2.37,.061,.038,1.,walnut)
                    for j in range(1,3):self.b(x,y+.65,1.85+j*.334,.064,1.25,.038,walnut)
                for z in (1.12,1.84,2.87,3.04):self.b(x,y+.65,z,.097,1.32,.074,rub)
            for y in (-3.9,2.6):
                self.b(side*.765,y,1.89,.783,.07,2.15,batten)
                self.b(side*.39,y,1.89,.098,.104,2.15,walnut)
                if side==1:self.b(0,y,2.93,2.36,.127,.19,rub)
        self.cover(-4.24,2.96,1.53,3.05,.44,shade,8,7,(0,1),False)
        self.cover(-6.6,-4.1,1.27,2.14,.67,matting,8,4,(0,))
    def gear(self,high,lower=False):
        # Paired wooden legs carry a haul line; the central craft has folded them aft.
        low=lower
        head=(0.,3.43,10.47 if high else 7.46)
        if low:foot_y=4.42
        else:foot_y=3.77
        for sign in (-1,1):
            x=sign*1.24
            base=(x,foot_y,.83)
            self.b(x,foot_y,1.188,.29,.407,.735,walnut)
            if low:
                # Lay the lowered spars outside the mat roof, on a two-post crutch.
                base=(sign*1.57,foot_y,1.34)
                head_side=(sign*1.48,-5.56,3.69)
                self.b(sign*1.535,foot_y,1.218,.23,.32,.795,batten)
                self.b(sign*1.47,-5.19,2.25,.13,.137,2.87,walnut)
                self.cly(base,head_side,.1,scar,9,.075)
                for t in (.06,.53,.93):
                    self.cly(mix(base,head_side,t),mix(base,head_side,t+.012),.105,rope,8)
                self.rope(head_side,(sign*1.36,-6.28,1.32),.022,.075,darkrope)
            else:
                end=(sign*.057,head[1],head[2])
                self.cly(base,end,.118,scar,10,.07)
                for frac in (.065,.52,.91,.969):
                    self.cly(mix(base,end,frac),mix(base,end,frac+.011),.127-.042*frac,rope,9)
                self.rope((sign*.073,head[1],head[2]-.32),(sign*1.56,-5.9,1.35),.021,.173,darkrope,8)
                self.rope((sign*.091,head[1],head[2]-.28),(sign*.65,7.43,1.55),.018,.148,darkrope,7)
                self.rope((sign*.065,head[1],head[2]-.13),(sign*1.09,4.68,1.4),.016,.135,rope,6)
        if low:
            self.e((-1.67,-5.19,3.54),(1.67,-5.19,3.54),.104,.126,rub)
            self.e((-1.59,-5.56,3.71),(1.59,-5.56,3.71),.108,.094,batten)
            self.rope((-1.48,-5.56,3.68),(1.47,-5.56,3.68),.024,.22,rope)
        else:
            y,z=head[1:]
            self.cly((0,y,z-.35),(0,y,z-.11),.166,rope,10)
            self.cly((-.37,y,z-.078),(.37,y,z-.078),.066,rub,8)
            self.cly((-.123,y-.10,z-.49),(.123,y-.10,z-.49),.104,walnut,9)
            self.cly((-.026,y-.143,z-.49),(.026,y-.143,z-.49),.154,scar,12)
            for t in (.29,.75):
                a,b=[mix((s*1.24,foot_y,.83),(s*.057,y,z),t) for s in (-1,1)]
                self.e((a[0]-.11,a[1],a[2]),(b[0]+.11,b[1],b[2]),.08,.074,batten)
        # Hoisting barrel and crossed handles.
        for sign in (-1,1):self.b(.73*sign,4.68,1.143,.133,.16,.69,rub)
        self.cly((-1.15,4.68,1.36),(1.15,4.68,1.36),.119,axle,10)
        for i in range(11):self.cly((-.33+i*.06,4.68,1.36),(-.275+i*.06,4.68,1.36),.174,lightrope,10)
        for x in (-.97,.97):
            self.cly((x,4.44,1.10),(x,4.92,1.62),.043,batten,7)
            self.cly((x,4.44,1.62),(x,4.92,1.10),.043,batten,7)
    def rudder(self,oars):
        self.e((-1.35,-7.83,1.59),(1.35,-7.83,1.59),.23,.18,walnut)
        for sign in (-1,1):
            self.b(sign*.73,-7.83,1.43,.18,.18,.39,batten)
            self.b(sign*.42,-7.55,1.82,.139,.175,1.22,rub)
            self.rope((sign*.44,-7.53,2.27),(0,-8.44,.83),.033,.048,darkrope)
        self.cly((-.87,-7.55,2.23),(.87,-7.55,2.23),.104,scar,9)
        for k in range(7):self.cly((-.193+k*.056,-7.55,2.23),(-.14+k*.056,-7.55,2.23),.145,rope,8)
        self.cly((0,-8.57,-.67),(0,-7.89,2.21),.115,rub,9)
        self.e((0,-8.73,-.58),(0,-8.37,.775),.091,.683,batten)
        self.e((0,-8.12,2.06),(-.23,-5.72,1.68),.114,.109,batten)
        # Long sweep with broad pale blade trailing into the water.
        for x,y in oars:
            s=1 if x>0 else -1
            a=(s*.65,y+1.46,1.92); b=(x,y-2.98,-.31)
            m=mix(a,b,.29)
            self.b(m[0],m[1],1.116,.104,.149,.631,rub)
            self.cly(a,b,.048,scar,8,.075)
            self.e(mix(a,b,.77),b,.223,.076,batten)
            self.cly(mix(a,b,.285),mix(a,b,.326),.089,darkrope,8)
    def load(self,style):
        if style in ('cargo','goods','small'):
            end=2.45 if style!='goods' else 1.16
            start=-4.54 if style!='small' else -3.93
            self.cover(start,end,1.37,1.91,.982,matting if style!='goods' else shade,12 if self.fine else 8,9 if style=='cargo' else 7,(0,))
            if style!='small':
                self.cover(-5.48,-3.5,1.08,2.86,.63,shade if style=='cargo' else matting,10,4,(0,),False)
                for x in (-1.025,1.025):
                    for y in (-5.44,-3.52):self.b(x,y,1.85,.089,.107,2.105,batten)
            for x in (-.78,0,.78):
                for y in ([end-.82,end+.31] if style!='goods' else [end-.81,end+.38,end+1.45]):
                    self.bundle(x,y,.815,.676,.83,.453)
                    if rng.random()<.55:self.bundle(x,y,.815+.453,.64,.78,.38)
            if self.fine:
                for x in [-.85,-.34,.25,.76]:self.jar(x,-1.86,.815,rng.uniform(.68,.98))
            if style!='small':self.gear(style=='goods',style=='cargo')
        elif style=='cabin':self.cabin(); self.gear(False)
        else:
            for i in range(8):
                y=-5.64+i*1.55
                self.b(0,y,.935,self.w(y)*1.91,.322,.144,rng.choice(planks))
            for y in (-3.21,-1.66,-.11):
                for x in (-.91,-.31,.31,.91):self.jar(x,y,.815,rng.uniform(.68,.77))
        for sign in (-1,1):
            for i in range(2):
                x=(1.446+.063*i)*sign
                self.cly((x,-5.89,1.28+.078*i),(x,4.23,1.17+.062*i),.042,scar if i==0 else batten,7,.057)
        if self.fine:
            for side in (-1,1):
                for y in (-3.44,2.62):self.fender(side,y,self.top(y))
                if style in ('goods','cargo'):
                    y=-5.442; x=1.025*side
                    self.e((x,y,2.368),(x,y+.49,2.85),.053,.063,rub)
                    self.e((x,y,2.362),(x*.54,y,2.85),.053,.063,rub)
                    for k in range(4):
                        z=2.71+.037*k
                        self.cly((x,y,z),(x,y,z+.033),.083,rope,7)
                    self.rope((x,y,2.55),(side*1.4,-6.11,1.37),.019,.048,darkrope)
            if style=='goods':
                self.rag(-1,-2.338,('cloth','#53656c'))
                self.rag(1,1.06,('cloth','#a76b43'))
            elif style=='cargo':
                self.rag(1,-1.07,('cloth','#9c5735'))
                # Two long, lashed sounding poles, projected over the blunt bow.
                for j in (0,1):
                    a=(.98+.09*j,4.42,1.15+.084*j)
                    b=(.47+.55*j,10.03+.45*j,2.282+.25*j)
                    self.cly(a,b,.042,scar,7,.029)
                    for q in range(8):self.cly(mix(a,b,q*.134),mix(a,b,q*.134+.005),.049,batten,7)
            self.coil(-.46,5.64,.827,.428)
            self.jar(.68,5.96,.82,.57)
            self.jar(.87,5.38,.82,.52)
            self.coil(.92,-6.25,.827,.279)
            for k in range(4):self.jar(-.85+k*.5,-5.92,.815,rng.uniform(.377,.49))
        self.rudder([(-3.85,-5.69),(3.83,-5.75)] if style=='cargo' else [(-3.35,-5.82)] if style=='goods' else [])

def vessel(n,x,y,l,a,style,fine=False):
    kind={'cargo':'虹桥下 · 倒桅汴船','goods':'货船 · 牵挽桅','cabin':'客舟 · 格扇舱','small':'篷船','lighter':'渡舟'}[style]
    group('舟楫 %02d · %s'%(n,kind),motion='boat',pivot=(x,y,0),phase=n*1.723)
    lod=Hull(x,y,0,a,l/16,fine)
    lod.shell(); lod.load(style)
    return lod

def wharf(sign,y,ship,d=4.76,length=12.44,fine=True):
    """Overlapping graded steps, timber landing, bollards, hawsers and quay cargo."""
    side='东' if sign==1 else '西'
    group('河埠 · %s岸 %d'%(side,y))
    # Local X increases away from the bank into the river; reverse port Y for east bank.
    dock=Yard(sign*18,y,0,pi if sign>0 else 0.,1,fine)
    b,e,p,cy=dock.b,dock.e,dock.p,dock.cly
    L=length/2; h=1.08
    for x in (.19,d*.5,d-.18):
        b(x,0,h-.245,.214,length+.32,.25,wet)
        for k in range(5):
            yy=(k*.5-1)*L
            top=h+(.69 if x>d*.8 and k%2==0 else .053)+rng.uniform(-.052,.026)
            cy((x,yy,-.572),(x,yy,top),.146,walnut,9,.121)
            cy((x,yy,-.176),(x,yy,.207),.149,wet,8,.142)
            if top>h+.15:
                for i in range(4):cy((x,yy,h+.22+.051*i),(x,yy,h+.267+.051*i),.137,rope,9)
                cy((x,yy,top-.04),(x,yy,top),.121,scar,9)
        for k in (-1,1):
            e((x,k*(L*.97),.21),(x,k*.55*L,h-.192),.13,.14,rub)
            e((x,k*(L*.58),.19),(x,k*.05*L,h-.192),.13,.14,rub)
    board_ct=int(length/.217)
    for j in range(board_ct):
        yy=(j+.5)*length/board_ct-L
        b(d*.5,yy,h-.063+rng.uniform(-.006,.006),d+rng.uniform(-.048,.056),length/board_ct-.013,.126,rng.choice(deck))
    for ss in (-1,1):
        e((.18,ss*1.00,2.24),(2.46,ss*1.00,h-.024),.161,.142,rub)
        for x,z in ((.108,2.36),(2.37,h)):
            b(x,ss*1.00,z+.411,.12,.12,.963,batten)
        e((.05,ss*1.00,3.154),(2.395,ss*1.00,h+.829),.091,.081,scar)
    for i in range(8):
        b(.15+i*.292,0,2.36-i*.162,.304,2.02,.125,rng.choice(planks))
        b(.301+i*.292,0,2.294-i*.162,.064,1.984,.17,batten)
    # Separate fixed, slack lines disappear into each moving cleat's turns.
    for loc in (-1,1):
        cleat_y=5.46 if loc*cos(ship.a)>0 else -6.28
        cleat_x=(ship.w(cleat_y)-.20)*sign*(1 if cos(ship.a)>0 else -1)
        q=ship.p(cleat_x,cleat_y,1.3)
        anchor=p(d-.18,-sign*L*loc,1.43)
        Yard(0,0).rope(anchor,q,.028,.19,darkrope,9)
    # Gangway on the mooring side, with loose cleats to catch feet.
    nc=sign*(1 if cos(ship.a)>0 else -1)
    dest=ship.p(nc*(ship.w(3.51)+.013),3.51,1.207)
    start=(sign*(18-d+.25),dest[1],h+.077)
    for k in range(4):
        off=(k-1.5)*.212
        e1,e2=[(q[0],q[1]+off,q[2]) for q in (start,dest)]
        beam(e1,e2,.202,.076,rng.choice(deck))
    for t in (.12,.45,.78):
        X,Y,Z=mix(start,dest,t); box((X,Y,Z+.055),(.06,.85,.057),walnut)
    for j in range(3 if fine else 2):
        for k in range(2):
            x=1.01+j*.796; yy=-L+1.21+k*1.048
            dock.bundle(x,yy,h,.71,.897,.49)
            if j==0 or k==0:dock.bundle(x,yy,h+.49,.697,.846,.415)
    for k in range(8 if fine else 4):
        dock.jar(.67+(k%4)*.638,L-1.2-(k//4)*.73,h,rng.uniform(.52,.81))
    if fine:
        dock.coil(d-.979,-.491,h+.009,.47)
        for k in range(5):
            cy((.81+(.09*k),L-.34,h+.091),(.83+(.09*k),L-3.36,h+.111),.057,scar,7)

def build():
    rng.seed(9784)
    vessel(1,-2.1,-10.2,16,-.16,'cargo',True)
    a=vessel(2,10.60,-36.,14.6,-.024,'goods',True)
    wharf(1,-36.,a,4.72,13.27,True)
    vessel(3,-8.,-57.,9.5,.115,'cabin',True)
    b=vessel(4,-12.,-24.65,12.9,pi+.035,'goods',True)
    wharf(-1,-24.65,b,3.86,12.29,True)
    c=vessel(5,12.40,-13.9,8.50,pi-.13,'small',True)
    wharf(1,-13.9,c,3.48,8.28,False)
    vessel(6,-13.5,-42.5,8.6,-.109,'lighter')
    vessel(7,13.4,-63.,12.2,pi+.012,'small')
    vessel(8,7.5,28.,13.05,pi-.21,'goods')
    d=vessel(9,-11.99,16.9,13.0,-.052,'cabin')
    wharf(-1,16.9,d,3.88,11.84,False)
    e=vessel(10,12.25,48.6,14.6,-.099,'goods')
    wharf(1,48.6,e,3.45,13.16,False)
    vessel(11,-13.36,48.5,10.52,pi-.077,'small')
    vessel(12,-4.64,65.1,12.66,pi+.151,'cabin')
    vessel(13,13.73,12.22,8.15,-.192,'lighter')
    vessel(14,8.25,83.7,11.37,-.075,'small')
