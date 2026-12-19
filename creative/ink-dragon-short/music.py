import numpy as np
from scipy import signal
from scipy.io.wavfile import write
R=48000
rng=np.random.default_rng(124)
sin=np.sin;exp=np.exp;pi=np.pi
out=np.zeros((20*R,2))
def T(d):return np.arange(round(d*R))/R
def env(x,a=.02,b=.1):return np.clip(x/a,0,1)*np.clip((x[-1]-x)/b,0,1)
def noise(x,l,h):
 y=signal.sosfilt(signal.butter(3,[l,h],fs=R,btype='bandpass',output='sos'),rng.normal(size=len(x)))
 return y/(y.std()+1e-9)
def put(t,y,level,pan=0):
 j=round(t*R);k=min(len(y),len(out)-j)
 out[j:j+k]+=y[:k,None]*level*np.sqrt([1-pan,1+pan])
def phase(f):return np.cumsum(f)*2*pi/R
def qin(t,f,g,pan):
 x=T(4.3);y=0
 for k in range(1,15):
  p=2*pi*f*k*(1+.000058*k*k)*(x-.00029*exp(-x*33)+.000059*sin(28*x))
  y+=sin(p)*sin(.87*k)*exp(-x*(.93+.53*k))/k**.82
 put(t,(y+.15*noise(x,720,6800)*exp(-74*x))*env(x,.002),g,pan)
def pipe(t,d,f,g,pan,er=False):
 x=T(d);p=phase(f*(1-.067*exp(-19*x)+.007*sin(x*31)*np.minimum(1,x*3)+.012*exp(-((x-.23)*28)**2)))
 y=sin(p)+.29*sin(2*p)+.13*sin(3*p)+.046*noise(x,1300,5800)
 if er:y+=sum(sin(i*p+.24*i)*(2.2/i) for i in range(4,14))+.06*noise(x,620,3000)
 put(t,y*env(x,.135,.28)*(.87+.13*sin(7*x)),g,pan)
def drum(t,g,f=52):
 x=T(1.9);p=phase(f+96*exp(-x*47)+16*exp(-7*x))
 y=sin(p)*exp(-4*x)+.47*sin(p*1.55)*exp(-7*x)+.39*noise(x,83,319)*exp(-14*x)+.28*noise(x,590,3900)*exp(-56*x)
 put(t,y*env(x,.002),g)
def strings(t,d,notes,g):
 x=T(d)
 for i,f in enumerate(notes):
  for k in [-1,1]:
   p=phase(f*(1+.0032*k+.0023*sin(31*x+i+k)+.0017*sin(17*x+k)))
   y=sum(sin(p*h+h*i)/(h**1.17) for h in range(1,11))
   put(t,y*env(x,min(.6,d*.31),min(.68,d*.32))*(.49+.5*x/d),g,k*.69)
def air(t,d,vol,l,h,pan=0):
 x=T(d);put(t,noise(x,l,h)*sin(pi*x/d)**2,vol,pan)
qin(.08,587.33,.23,-.27);qin(.91,293.66,.28,.23);qin(1.65,440,.17,-.29);qin(2.29,659.25,.13,.4)
x=T(.64);put(.765,sin(phase(490+1290*(1-exp(-17*x))))*exp(-16*x)*env(x,.001),.24)
air(.76,.51,.063,520,5600);air(.83,2.29,.053,80,651)
for i in range(22):
 x=T(.15);put(.81+rng.uniform(0,.73),sin(phase(rng.uniform(510,1800)*(1+x*3)))*exp(-35*x)*env(x,.003),.022,rng.uniform(-1,1))
pipe(2.85,1.43,587.33,.128,-.37);pipe(4.06,.64,659.26,.091,-.36);pipe(4.48,1.47,440,.114,-.24)
for i in range(3):
 x=T(.52);p=phase(859+176*sin(x*6.4)+24*sin(x*74)-65*i);put(3.34+i*.44,(sin(p)+.7*sin(2*p)+.26*sin(3*p))*env(x,.1,.29),.033,.74-i*.56)
strings(4.32,3.83,[73.416,110,146.83,220,293.66],.061)
pipe(5.55,1.23,293.66,.061,.35,True);pipe(6.57,1.39,369.99,.064,.35,True)
for t,g in [(4.82,.52),(5.51,.32),(6.19,.47),(6.85,.31),(7.18,.35),(7.51,.54),(9.14,.29),(9.8,.43),(10.21,.31),(10.65,.52),(11,.4),(11.24,.37),(11.5,.94),(12.36,.66),(13.78,.69),(14.52,.45),(15.27,.51),(16.04,.39)]:drum(t,g)
for t,d,g in [(4.7,2.2,.089),(7.41,1.97,.17),(8.73,2.86,.07),(11.63,1.49,.22),(12.78,1.6,.16),(14.2,2.68,.076)]:
 air(t,d,g,42,280,-.33);air(t+.04,d,g*.49,291,1800,.43)
strings(8.93,2.85,[55,110,164.81,220,329.63],.069)
strings(10.42,2.29,[73.42,146.83,220,293.66,440,587.33],.081)
# layered vocal source, subharmonics and moving formants
x=T(2.68);f=46+29*sin(1.32*x)+3.4*sin(36*x)+4*noise(x,6,33)
p=phase(f);y=sum(sin(p*k+.57*sin(p*.5))*k**(-.53) for k in range(1,37))
y+=.76*noise(x,100,2600)
z=0
for lo,hi,g in [(79,195,.85),(328,562,1.1),(820,1130,.48),(1450,2450,.23)]:
 z+=signal.sosfilt(signal.butter(2,[lo,hi],fs=R,btype='bandpass',output='sos'),y)*g
put(10.06,(z+.71*sin(p*.5))*env(x,.99,.98)*(.47+.53*exp(-((x-1.44)*2.5)**2)),.32)
for i in range(16):
 x=T(.41);f=rng.uniform(1200,3800);put(12.41+i*.076,(sin(2*pi*f*x)+.6*sin(2*pi*1.417*f*x)+noise(x,3300,8700))*exp(-13*x)*env(x,.005),.032,sin(i*.6))
strings(13.67,3.66,[73.416,110,146.83,220,293.66,440],.074)
for t,d,f in [(13.8,.8,440),(14.44,.88,587.33),(15.2,.83,659.25),(15.86,1.29,587.33)]:pipe(t,d,f,.086,.18,True)
qin(16.47,220,.24,.31)
for i in range(17):air(16.86+.078*i,rng.uniform(.068,.16),.043,940,6300,.11*sin(i))
drum(18.36,.29,103);air(18.35,.055,.183,940,4800);qin(18.43,293.66,.34,-.13);qin(18.48,587.33,.13,.29)
for i in [0,1]:
 x=T(3);ir=rng.normal(size=len(x))*exp(-x*2.52)*env(x,.073);ir[:2100]=0;ir/=np.linalg.norm(ir)
 out[:,i]+=.32*signal.fftconvolve(out[:,i],ir)[:len(out)]
out=np.tanh(out*1.34)*.91*env(T(20),.04,.46)[:,None]
print(np.max(abs(out)),np.sqrt(np.mean(out**2)))
write('score.wav',R,(out*32767).astype(np.int16))
