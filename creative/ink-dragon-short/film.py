import sys,os,time,subprocess,math,random
sys.path.insert(0,'lib')
import numpy as np,skia as sk,moderngl as gl,imageio_ffmpeg as ff
from math import *
from PIL import Image
def S(a,b,x):
 u=min(1,max(0,(x-a)/(b-a)));return u*u*(3-2*u)
K=0x111212;B=0x292827;G=0xd19a45;D=0x865927;L=0xffdf86;P=0xf3e4c9
def col(c,a=1):return int(c)|(int(max(0,min(1,a))*255)<<24)
def path(c,p,w=0,a=1):
 q=sk.Path();q.moveTo(*p[:2]);i=2
 while i<len(p):
  if p[i]=='C':q.cubicTo(*p[i+1:i+7]);i+=7
  elif p[i]=='Q':q.quadTo(*p[i+1:i+5]);i+=5
  else:q.lineTo(*p[i:i+2]);i+=2
 paint=sk.Paint(Color=col(c,a),AntiAlias=True)
 if w:paint.setStyle(sk.Paint.kStroke_Style);paint.setStrokeWidth(w);paint.setStrokeCap(sk.Paint.kRound_Cap)
 v.drawPath(q,paint)
def oval(c,x,y,r,h=None,a=1):
 h=h or r;v.drawOval(sk.Rect.MakeLTRB(x-r,y-h,x+r,y+h),sk.Paint(Color=col(c,a),AntiAlias=True))
def push(x=0,y=0,s=1,r=0,m=1):
 v.save();v.translate(x,y);v.rotate(r);v.scale(m*s,s)
pop=lambda:v.restore()
def hair(x,y,X,Y,w,f,c=K,a=1):
 dx=X-x;dy=Y-y;l=hypot(dx,dy)+.01;n=-dy/l;j=dx/l
 def pt(u,h):return [x+dx*u+n*h,y+dy*u+j*h]
 path(c,[*pt(0,-w*.42),'C',*pt(.3,f-w),*pt(.65,-f),X,Y,'C',*pt(.68,-f+w*.27),*pt(.32,f+w),*pt(0,w*.42)],0,a)
def horn():
 # antler
 p=[-10,6,'C',9,-50,62,-54,54,-118,'Q',69,-100,61,-76,'C',111,-105,111,-137,119,-164,'Q',127,-149,117,-122,'Q',146,-132,163,-169,'Q',158,-126,118,-108,'C',92,-91,95,-75,85,-69,'Q',136,-87,155,-113,'Q',147,-75,77,-53,'Q',29,-38,14,11]
 path(D,p);path(K,p,3);path(L,[-6,2,'Q',2,-22,46,-53,'Q',63,-68,55,-113,59,-70,'Q',118,-109,119,-152,'Q',120,-99,66,-63,'Q',14,-25,8,1])
 hair(67,-57,149,-102,4,6,G)
 for i in range(7):hair(i*5,-i*5+2,i*5+17,-i*5-1,2,-6,K)
def eye(x,y,s=1):
 push(x,y,s)
 path(K,[-40,-12,'Q',-6,5,46,-27,'Q',21,39,-20,11]);path(0xffae26,[-31,-6,'Q',-4,0,34,-17,'Q',5,23,-24,6])
 oval(L,0,0,10,7);oval(K,1,-1,2.1,8);oval(0xffffcc,-5,-3,3)
 hair(-31,8,50,-12,2.5,13,G);pop()
def front():
 rng=random.Random(99);op=S(10.23,11.52,t);jaw=66*op
 for m in (-1,1):
  push(m=m)
  for i in range(130):
   z=rng.uniform(-1.4,1.41);r=rng.uniform(200,394);x=cos(z);y=sin(z)
   hair(65*x,86*y,r*x+38*sin(t*6+z),r*y+34*sin(t*8+i),rng.uniform(6,40),65*sin(i+t*5),rng.choice([K,K,K,B,0x383430,G if i%11==0 else K]))
  push(76,-91,1.14,-9);horn();pop()
  path(K,[101,-52,207,-124,157,-37,115,-7]);hair(127,-47,196,-111,11,4,G)
  pop()
 oval(K,0,-24,135,146);oval(K,0,92,92,72+jaw);oval(0x400e0c,0,92,76,40+jaw);oval(0x120809,0,76,64,36+jaw)
 oval(0x862e20,0,123+jaw,49,14+5*op)
 for m in (-1,1):
  push(m=m)
  for i in range(48):
   x=rng.uniform(0,83);hair(x,137+jaw-x*.25,x*1.75+29*sin(i+t*5),rng.uniform(194,311)+jaw-x,12,35*sin(i+6*t),[B,K,K,D,K][i%5])
  for i in range(5):
   x=i*14+6;y=126+jaw-0.003*x*x
   path(P,[x-7,y,x+3,y-13-(i==4)*22,x+6,y+1]);path(P,[x-8,72,x+8,69,'Q',x+6,94,x-3,93+(i==4)*42])
  path(B,[0,-147,52,-130,107,-84,114,-9,167,-24,132,22,148,11,82,98,51,39,0,16])
  for i in range(6):
   hair(72+i*3,72-i*13,181+i*10,-7-i*19,12,29,[K,G,B][i%3])
  path(K,[14,4,59,-64,159,-85,95,-7,74,14,47,41]);eye(66,-21,1.15)
  path(D,[15,-22,'Q',70,-82,123,-71,184,-113,'Q',144,-58,106,-56,'Q',46,-50,15,-8])
  for i in range(12):hair(17+i*4,-25-i*3,147+i*4,-86-i*5+9*sin(t*4+i),5,27,[G,L,K,B][i%4])
  for i in range(5):hair(3,24-i*19,36+i*4,-35-i*18,6,6,[G,K,D][i%3])
  for i in range(9):hair(44,38+i*4,186+i*8,24+i*13+27*sin(t*6+i*.2),10,42,[K,B,D][i%3])
  pop()
 oval(B,0,36,61,43);oval(K,0,61,74,30)
 for m in (-1,1):
  push(m=m)
  path(0x51473b,[0,58,'C',40,10,100,32,65,65,'Q',51,84,0,65])
  oval(K,41,50,18,10);hair(17,57,61,43,4,-22,L);hair(0,68,69,62,4,12,G)
  for i in range(26):
   hair(16+i,68,110+i*4,98+sin(t*6+i*.15)*28,5,18,[D,K,K,G][i%4])
  for i in range(2):
   p=[51,63,'C',161,119,186,163+50*sin(4*t+i),253,32+i*73,'S'][:-1]+['C',331,-119+i*102,405,96*sin(4*t+i),515,-163+i*260+75*cos(4*t)]
   path(K,p,6-i*3);path(L,p,3-i*2)
  pop()
def side():
 rng=random.Random(3)
 for i in range(100):
  y=rng.uniform(-84,74);hair(-12,y*.7,-rng.uniform(156,356),1.6*y+36*sin(6*t+i*.2),rng.uniform(9,26),sin(i+4*t)*58,[K,K,B,K,D if i%7==0 else B][i%5])
 for i in range(2):
  push(21-i*40,-53,.85+i*.16,-9+i*13,-1);horn();pop()
 push(-2,28,1,8+10*sin(t*5));path(K,[-43,-17,112,32,167,24,147,52,33,60,-32,39])
 for i in range(28):hair(126-i*4,48,33-i*7,102+21*sin(t*9+i*.2),10,23,[B,K,D,K][i%4])
 for i in range(6):path(P,[66+i*14,28,76+i*14,16-24*(i==5),80+i*14,29])
 hair(38,48,157,36,6,15,G);pop()
 path(K,[-103,0,-60,-69,41,-83,100,-28,146,-35,'Q',186,-48,176,-1,143,20,63,13,-25,62,-93,43])
 path(B,[-68,28,18,-62,101,-13,158,-30,174,-15,145,8,74,1])
 for i in range(6):path(P,[62+15*i,11,75+i*15,13,57+i*15,29+30*(i==5)])
 push(46,-23,.86,0,-1);eye(0,0);pop()
 for i in range(15):hair(79,-28-i*2,-99-i*4,-62-i*4+13*sin(t*5+i),7,33,[B,G,K,D,L][i%5])
 for i in range(24):hair(28,3+i*2,-135-i*4,26+i*2+23*sin(t*6+i*.2),12,24,[K,B,K,D][i%4])
 oval(K,149,-17,12,7);hair(122,-14,165,-24,5,-11,G);hair(43,8,172,-3,5,9,G)
 for i in range(2):
  p=[137,1,'C',237,20,169,159-i*265,47,115-i*233,'C',-132,45-i*103+78*sin(t*5+i),-215,211-i*400,-403,87-i*231+47*sin(t*6)]
  path(K,p,7);path(L,p,3)

