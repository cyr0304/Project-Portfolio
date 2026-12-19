"""Hearths, freshly handled food, riverbank shutters and the rest of the wharf."""
from geo import *
from math import cos,sin,pi
import random
R=random.Random(2441)
bamboo=('wood','#796443');char=('bark','#3e332a');joint=('metal','#3f423a')
brick=('stone','#806049');patina=('ceramic','#52635a');ash=('ground','#60534c')
def stove(x,y,r=.48,z=2.405):
    group('食肆 · 余炭与烟痕')
    cyl((x,y,z),(x,y,z+.11),r*1.19,ash,22,r*1.125)
    for row in range(3):
        for i in range(12):
            a=(i+row*.5)*pi/6
            if row<2 and i in (5,6):continue
            box((x+r*.94*cos(a),y+r*.94*sin(a),z+.204+row*.147),(.122,r*.469,.144),brick,a)
    cyl((x,y,z+.16),(x,y,z+.28),r*.814,char,15)
    for j in range(25):
        a=R.random()*2*pi;l=r*R.random()*.71
        box((x+cos(a)*l,y+sin(a)*l,z+.288+R.random()*.02),(.095,.057,.043),R.choice([char,char,ash,('glow','#d5642b')]),a)
    for k in (-1,1):beam((x-r*.92,y+k*r*.384,z+.574),(x+r*.92,y+k*r*.384,z+.574),.07,.07,joint)
    for i in range(4):
        p=z+.576+i*.09
        cyl((x,y,p),(x,y,p+.091),r*(.55+i*.075),patina,24,r*(.625+i*.075))
    cyl((x,y,z+.94),(x,y,z+.949),r*.733,('ceramic','#2b352f'),24)
    for k in (-1,1):
        beam((x+k*r*.708,y,z+.81),(x+k*r*1.111,y,z+.912),.095,.065,joint)
    cyl((x-.08,y,z+.89),(x-.78,y+.12,z+1.24),.028,bamboo,8)
    for j in range(9):
        a=R.random()*.12;d=R.random()*.081
        cyl((x+r+.3+cos(j*2)*.12,y+.4,z+d),(x+r+.29+cos(j*2)*.15,y+1.17+a,z+d),.04,char,6)
def build():
    for x,y in [(41.85,4.43),(34.73,-4.62),(65.9,4.7),(23.82,12.7),(-23.67,-16.54),(24.25,-31.18)]:stove(x,y,R.uniform(.33,.45))
    group('河市 · 堤边散置木材与临时棚')
    for sign in (-1,1):
        for j,dy in enumerate([-51,-29,-7,7,31,47,54]):
            y=dy+sign*.42;x=sign*R.uniform(19.68,20.85);z=2.413
            if j in (2,4,6) and sign>0:
                for u in (-1,1):
                    for v in (-1,1):
                        cyl((x+u,y+v*1.46,z),(x+u,y+v*1.46,z+2.31+u*.22),.061,bamboo,7)
                for k in range(9):
                    a=(k/9-.5)*3.25;b=((k+1)/9-.5)*3.25
                    q=lambda u,v:(x+u,y+v,z+2.34+u*.22-.12*cos(v*1.06)+.022*sin(v*7))
                    mat=('cloth','#b29975') if k%3 else ('cloth','#a2835e')
                    quad(q(-1.2,a),q(-1.2,b),q(1.2,b),q(1.2,a),mat)
                for u in (-1,1):beam((x+u,y-1.5,z+2.31+u*.22),(x+u,y+1.5,z+2.31+u*.22),.087,.071,bamboo)
            for n in range(R.randint(4,10)):
                dx,dy=R.uniform(-.48,.48),R.uniform(-1.3,1.25)
                w=R.uniform(.23,.55);h=R.uniform(.24,.51)
                box((x+dx,y+dy,z+h*.5),(w,w*.89,h),R.choice([bamboo,('wood','#8d7750'),('basket','#a08252')]),R.uniform(-.18,.18))
            for n in range(8):
                a=R.uniform(-.09,.09);x0=x+sign*(.82+n*.076)
                cyl((x0,y-1.06,z+.06),(x0+a,y+R.uniform(1.1,1.85),z+.062),.034,R.choice([char,bamboo]),5)
