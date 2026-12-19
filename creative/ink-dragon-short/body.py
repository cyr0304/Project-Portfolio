def claw():
 path(K,[-18,-8,27,0,5,78,72,109,61,136,-39,89]);hair(-18,1,-36,98,6,-7,G)
 for i in range(4):
  push(55,116,1,-56+i*34);hair(-6,0,81,18,21,-29,K);hair(41,0,79,22,8,-11,L);pop()
 for i in range(5):hair(-11-i*3,18+i*11,17-i*3,24+i*11,4,7,D)
def snake(mode):
 u=S(4.78,7.98,t);z=S(13.84,16.52,t)
 ang=2.62+6.19*z
 def spine(d):
  if mode==0:
   x=385+1290*u-d
   return x,1150-760*S(4.81,6.32,t-d*.00088)+101*sin(x*.006-2*t)+d*.14+118*sin(d*.006+2*t)
  if mode==1:
   return sin(d*.0037)*620*(1-.00017*d),-315*sin(d*.0074)*(.98-.00018*d)+d*.045+54*sin(3*t-d*.007)
  if mode==2:
   a=ang-d/390
   return 960+390*cos(a),540+390*sin(a)
  return 2590-d+2100*(t-12.48),530+165*sin(d*.0024-t*2)
 ds=np.arange(0,2500 if mode==2 else (6350 if mode==3 else 2200),8.)
 if mode==2:ds=ds[ds<max(20,(ang-2.62)*390+12)]
 xy=np.array([spine(d) for d in ds]);xy[:,0]+=0.
 tang=np.gradient(xy,axis=0);theta=np.unwrap(np.arctan2(-tang[:,1],-tang[:,0]))
 rad=np.interp(ds,[0,160,570,1580,2110,2500],[53,69,62,46,13,1])
 if mode==1:rad*=1.58-.00052*ds
 if mode==2:rad*=.68*(1-.79*S(16.19,16.78,t))
 if mode==3:rad[:]=365
 norm=np.array([-np.sin(theta),np.cos(theta)]).T
 def hull(k,c):
  a=norm*(rad*k)[:,None];path(c,np.vstack((xy+a,(xy-a)[::-1])).flatten().tolist())
 hull(1.02,K);hull(.86,B);hull(.59,K)
 rng=random.Random(64)
 for i in range(len(ds)-1,-1,-1):
  x,y=xy[i];r=rad[i];d=ds[i]
  if r<1:continue
  if i%(16 if mode==3 else 2)==0:
   push(x,y,r/60,degrees(theta[i]))
   hair(12,-51,-50,-95+10*sin(t*6+d/80),13,13,K);hair(12,-51,-46,-88,3,10,G)
   if mode!=3:hair(12,-51,-(165+75*sin(i*33.6)),-78+26*sin(t*7+d/72),4,18,K,.68)
   pop()
  if mode in [0,1,2] and i in [42,58,159,174]:
   push(x,y,r/60,degrees(theta[i])+(26 if i in [42,159] else -22)+10*sin(t*5),1 if i<100 else -1);claw();pop()
 # scale rows follow skin
 d=0
 while d<ds[-1]:
  i=min(len(ds)-1,int(d/8));r=rad[i]
  if r<2:break
  for j in range(-5,6):
   h=j*.252+.05*sin(t*4-d*.01)
   k=min(len(ds)-1,(d+(j%2)*.185*r)/8);l=int(k);f=k-l;b=min(len(ds)-1,l+1)
   x,y=xy[l]*(1-f)+xy[b]*f+r*sin(h)*(norm[l]*(1-f)+norm[b]*f)
   a=theta[l]*(1-f)+theta[b]*f
   if mode==3 and (x<-400 or x>2320):continue
   push(x,y,r/60,degrees(a)+sin(h)*21)
   v.scale(1,cos(h))
   glint=(.5+.5*cos(d*.017+j*.45-t*6))**6
   p=[12,-10,'Q',-8,-11,-16,0,'Q',-8,11,12,10]
   path([0x171717,0x292824,0x34312a,0x222221][(i+j)%4],p);path(L if glint>.55 else G,p,1.35+glint,.43+.57*glint)
   hair(-12,0,6,-6,1.6,-2,G,.6);pop()
  d+=r*.3726
 if mode in [0,2]:
  push(*xy[0],rad[0]/54,degrees(theta[0])-(12*(1-u) if mode==0 else 0));side();pop()
def crane(x,y,s,i):
 push(x,y,s)
 b=sin(t*7+i*1.6)
 for m in [-1,1]:
  push(0,0,1,-14*m)
  path(0xd4cfc1,[-12,0,'Q',-23,66*b,23,103*b,18,6])
  for j in range(9):hair(5+j*1.7,49*b,18+j*5,(115-j*5)*b,5,4,K)
  pop()
 oval(P,0,0,28,9);hair(4,0,91,6,3,3,K);path(K,[-16,2,'Q',-32,7,-47,-9,-78,-10,-46,-15,-15,-4]);oval(0xb62212,-47,-14,5,3);pop()
def drop():
 x=960;y=-55+755*(t/.77)**2
 if t<.79:
  push(x,y,1);v.scale(1,1+t*.42);oval(K,0,0,46,51);hair(-5,5,0,-94,27,3,K);oval(0xfff8e2,-19,-22,7,10);hair(27,28,37,-19,5,15,L);pop()
 if t>.76:
  u=t-.76;r=49+286*u
  rng=random.Random(42)
  for i in range(6):
   R=60+u*864-i*70
   if R>0:
    push(x,702);v.scale(1,.178);v.drawCircle(0,0,R,sk.Paint(Color=col(K,.8*S(1.02,.1,u)),Style=sk.Paint.kStroke_Style,StrokeWidth=6+i,AntiAlias=True));pop()
  oval(K,x,700,r,r*.18)
  for i in range(80):
   a=i*2*pi/80;h=max(0,u*(.85-u))*rng.uniform(450,1260)
   X=x+cos(a)*(r+u*364);Y=702+sin(a)*r*.29-h
   if i%4==0:hair(x+cos(a)*r*.9,709+sin(a)*r*.14,X,Y,26,cos(a)*29,K,S(.68,.26,u));oval(K,X,Y,6,8,S(.68,.32,u))
   oval(K,X+u*rng.uniform(180,1020)*cos(a),Y+u*(u-.63)*1250,rng.uniform(1,7),None,S(.75,.42,u))
def lettering():
 font=sk.Font(sk.Typeface.MakeFromFile('C:/Windows/Fonts/STXINGKA.TTF'),333)
 for i,ch in enumerate('墨龙'):
  push(960,385+i*302,1,-6)
  u=(t-16.86-i*.69)/.68
  lines=[ [(-94,-179,-62,-58),(-95,-143,107,-173),(79,-154,34,-70),(-73,-88,78,-129),(0,-153,-5,-40),(-112,-44,116,-75),(-113,-57,-91,13),(-85,-34,115,4),(-92,39,83,14),(12,2,-6,111),(-128,113,129,78)], [(-133,-63,124,-94),(17,-187,-103,106),(-10,-63,-38,99),(-47,89,118,81),(95,95,124,23),(99,-51,-83,56),(48,-164,108,-123)] ][i]
  mask=sk.Path()
  for j,(x,y,X,Y) in enumerate(lines):
   f=S(j,j+1,u*len(lines))
   if f>0:
    for h in np.linspace(0,f,24):mask.addCircle(x+h*(X-x),y+h*(Y-y),36)
  if u>.88:mask.addCircle(0,0,246*S(.88,1,u))
  if u<1: v.clipPath(mask,True)
  v.drawString(ch,-font.measureText(ch)/2,103,font,sk.Paint(Color=col(K),AntiAlias=True));pop()
 if t>18.22:
  push(1131,788,1+.9*S(18.42,18.22,t),-5)
  path(0xb82817,[-33,-34,32,-34,32,33,-33,33])
  for m in [-1,1]:
   push(m=m);path(P,[4,-25,24,-25,24,24,5,24,5,11,15,11,15,-13,5,-13,5,1],4);pop()
  pop()
def paint():
 if t<1.62:drop()
 if 3<t<5.98:
  for i in range(6):crane(2090-1370*(t-3.08)+i*142,343+abs(i-2)*59+62*sin(t*2+i),.39+i*.047+.35*(t-3),i)
 if 4.78<t<8.4:snake(0)
 elif 8.4<=t<12.48:
  sc=.27+.69*S(8.5,10.69,t)+1.16*S(10.13,11.83,t)+3.9*S(11.65,12.52,t)
  push(960-1280*S(12.04,12.49,t),505+sc*17+22*sin(t*4),sc,4*sin(t*2));snake(1);front();pop()
 elif 12.48<=t<13.81:snake(3)
 elif 13.81<=t<16.74:snake(2)
 if t>16.87:lettering()


