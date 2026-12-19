const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
function show(dir,out){let im=new PNG({width:6*134,height:3*134})
names.forEach((file,k)=>{let b=fs.readFileSync(dir+file);walk(b,(n,s,at)=>{if(n||s!=64)return;for(let x=0;x<s;x++)for(let y=0;y<s;y++){let v=b.readUInt32LE(at(x,y));for(let a=0;a<2;a++)for(let c=0;c<2;c++){let p=4*((Math.floor(k/6)*134+y*2+a)*im.width+k%6*134+x*2+c);im.data.writeUInt32BE(((v&16777215)*256)+(v>>>24),p)}}})});fs.writeFileSync(out+'.png',PNG.sync.write(im))}
const themes={cat:[134,87,200],clawd:[204,88,48],dragon:[97,124,175],whale:[54,93,222]}
const rnd=x=>x%1==.5?Math.round(x/2)*2:Math.round(x)
let hands={};for(let s of [32,48,64])hands[s]=fs.readFileSync('hand'+s+'.bin')
let count=0
for(let [name,pal] of Object.entries(themes)){
let dir='dots/'+name+'/',src=PNG.sync.read(fs.readFileSync(name+'.png'))
fs.mkdirSync(dir,{recursive:true})
let pts=[]
for(let y=0;y<48;y++)for(let x=0;x<48;x++){let i=((4800+y*2)*src.width+2*x)*4;if(src.data[i+3]>128)pts.push([x,y,src.data.readUIntBE(i,3)])}
let xs=pts.map(a=>a[0]),ys=pts.map(a=>a[1]),w=Math.max(...xs)-Math.min(...xs)+1,h=Math.max(...ys)-Math.min(...ys)+1
let tile=Array.from({length:h+2},()=>Array(w+2).fill(null))
for(let [x,y,v] of pts)tile[1+y-Math.min(...ys)][1+x-Math.min(...xs)]=v
let eyes=pts.filter(a=>a[2]<0x282828).map(a=>a[1]-Math.min(...ys)+1)
let edge=pal.reduce((a,c)=>a*256+Math.round(c*.55),0)
function face(x,y,side,blink){
let u=Math.floor((x+.5)*(w+2)/side),v=Math.floor((y+.5-side/2)*(w+2)/side+(h+2)/2)
let X={cat:[0,1,2,3,4,6,8,10,11,12,14,15],clawd:[0,1,3,4,5,6,9,12,13,14,16,17],dragon:[0,1,3,4,5,7,10,12,14,16,18,19],whale:[0,1,3,5,6,8,10,12,14,16,18,20]}
let Y={cat:[0,1,2,3,4,5,6,7,8,9,10,12],clawd:[0,1,2,3,4,5,6,8,9,11],dragon:[0,1,2,3,5,6,7,9,10,12],whale:[0,1,2,3,4,5,6,7,9,10]}
if(side==12){u=X[name][x];v=Y[name][y-(name=='cat'?0:1)]??-3}
if(side>12){
for(let ix of [name=='cat'?3:5,name=='cat'?10:12]){
let ex=Math.floor((ix+.5)*side/(w+2))
if(x==ex)u=ix
}
}
let rgb=tile[v]?.[u]
if(rgb!=null&&rgb<0x282828&&blink&&v<Math.max(...eyes)){
let bg=tile[v][u+1]??tile[v][u-1]??edge
rgb=[16,8,0].reduce((a,k)=>a*256+Math.round(((rgb>>k)&255)*(1-blink)+((bg>>k)&255)*blink),0)
}
if(rgb==null&&[tile[v]?.[u-1],tile[v]?.[u+1],tile[v-1]?.[u],tile[v+1]?.[u]].some(a=>a!=null))rgb=edge
return rgb
}
for(let f of names){
let b=fs.readFileSync(D+f),hand=f=='hand.ani',arrow=f=='arrow.ani'
walk(b,(n,s,at,o)=>{
count++
let z=s/32,[l,t,width]=hand?[14,n>=13&&n<=29?12.5:13,15]:arrow?[16,16,12]:f=='sizenwse.ani'?[20,19,12]:[18,17,12]
let L=rnd(l*z),T=rnd(t*z),W=rnd(width*z),mask=o+s*s*4,stride=Math.ceil(s/32)*4
let blink=hand?([2,3].includes(n)?1:[1,4].includes(n)?.55:0):arrow?(n>=41&&n<=43?1:[40,44].includes(n)?.55:0):0
for(let y=0;y<s;y++)for(let x=0;x<s;x++){
let p=at(x,y),inside=x>=L&&x<L+W&&y>=T&&y<T+W
let a=b[p+3],c=[b[p+2],b[p+1],b[p]]
if(inside&&!hand)a=0
if(hand&&inside){let k=4*(y*s+x);a=hands[s][k+3];c=pal.map((base,i)=>base+Math.round((255-base)*hands[s][k+i]/255))}
else if(a){let v=Math.max(0,Math.min(1,(255-c[1])/183));c=pal.map(base=>Math.round(255-(255-base)*v))}
if(inside){let rgb=face(x-L,y-T,W,blink);if(rgb!=null){c=c.map((ch,i)=>Math.round((ch*a+((rgb>>((2-i)*8))&255)*(255-a))/255));a=255}}
b.writeUInt32LE(a?a*16777216+c[0]*65536+c[1]*256+c[2]:0,p)
let m=mask+(s-1-y)*stride+(x>>3),bit=128>>(x%8);if(a)b[m]&=255-bit;else b[m]|=bit
}
})
fs.writeFileSync(dir+f,b)
}
show(dir,name+'-test')
}
console.log(count)
let pr=new PNG({width:768,height:640})
;[D,...Object.keys(themes).map(n=>'dots/'+n+'/')].forEach((d,j)=>['arrow','hand','ibeam','wait','sizenwse','help'].forEach((f,i)=>{let b=fs.readFileSync(d+f+'.ani');walk(b,(n,s,at)=>{if(n||s!=32)return;for(let y=0;y<128;y++)for(let x=0;x<128;x++){let p=at(x>>2,y>>2),q=4*((j*128+y)*768+i*128+x);for(let k=0;k<3;k++)pr.data[q+k]=Math.round((b[p+2-k]*b[p+3]+(255-b[p+3])*(i%2?235:251))/255);pr.data[q+3]=255}})}))
fs.writeFileSync('compare.png',PNG.sync.write(pr))

