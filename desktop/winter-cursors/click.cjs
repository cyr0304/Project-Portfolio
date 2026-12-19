const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
const themes=['cat','clawd','dragon','whale'],rnd=x=>x%1==.5?Math.round(x/2)*2:Math.round(x)
const pr=new PNG({width:768,height:512}),bad=new Set()
for(let [j,name] of themes.entries()){
let src=PNG.sync.read(fs.readFileSync(name+'-winter.png')),dir='click/'+name+'/'
fs.mkdirSync(dir,{recursive:true})
function sprite(r,t=0){
let a=[]
for(let y=0;y<48;y++)for(let x=0;x<48;x++){let i=4*((96*(r-1)+2*y)*src.width+96*t+2*x);if(src.data[i+3]>128)a.push([x,y,src.data.readUIntBE(i,3)])}
let min=k=>Math.min(...a.map(p=>p[k])),max=k=>Math.max(...a.map(p=>p[k]))
let left=min(0),top=min(1),w=max(0)-left+1,h=max(1)-top+1
let rows=Array.from({length:h},()=>Array(w).fill(null))
for(let [x,y,c] of a)rows[y-top][x-left]=c
return {w,h,rows}
}
const pal=[[134,87,200],[204,88,48],[97,124,175],[54,93,222]][j],hands={};for(let s of [32,48,64])hands[s]=fs.readFileSync("hand"+s+".bin");let idle=sprite(51),happy=sprite(9)
for(let f of ['arrow.ani','ibeam.ani','hand.ani']){
let b=fs.readFileSync('dots/'+name+'/'+f),hand=f=='hand.ani',arrow=f=='arrow.ani'
let head=fs.readFileSync('dots/'+name+'/arrow.ani').subarray(0,68),ix=b.indexOf('fram')+4,frame=b.subarray(ix,ix+8+b.readUInt32LE(ix+4))
b=Buffer.concat([head,frame,frame,frame,frame])
for(let [i,v] of [[4,b.length-8],[24,4],[28,4],[48,6],[60,b.length-64]])b.writeUInt32LE(v,i)
walk(b,(n,s,at,o)=>{

let z=s/32,[l,t,width]=hand?[14,n>=13&&n<=29?12.5:13,15]:arrow?[16,16,12]:f=='sizenwse.ani'?[20,19,12]:[18,17,12]
let L=rnd(l*z),T=rnd(t*z),W=rnd(width*z),mask=o+s*s*4,stride=Math.ceil(s/32)*4
function put(x,y,v){b.writeUInt32LE(v,at(x,y));let m=mask+(s-1-y)*stride+(x>>3),bit=128>>(x%8);if(v)b[m]&=255-bit;else b[m]|=bit}
for(let x=L;x<L+W;x++)for(let y=T;y<T+W;y++){let k=4*(y*s+x),a=hand?hands[s][k+3]:0;put(x,y,a?pal.reduce((v,base,i)=>v*256+base+Math.round((255-base)*hands[s][k+i]/255),a):0)}
let {w,h,rows}=n<2?sprite(52,n):sprite(9,n-2)
let scale=z,pts=[],pos
for(let trial=0;trial<6;trial++){
let sw=Math.round(w*scale),sh=Math.round(h*scale)
pts=[]
for(let y=0;y<sh;y++)for(let x=0;x<sw;x++){let c=rows[Math.floor((y+.5)*h/sh)][Math.floor((x+.5)*w/sw)];if(c!=null)pts.push([x,y,0xff000000+c])}
let margin=arrow?Math.round(z):0
for(let [dx,dy] of [[margin,margin],[0,margin],[margin,0],[0,0]]){
let X=s-sw-dx,Y=s-sh-dy
if(pts.every(([x,y])=>b[at(x+X,y+Y)+3]==0)){pos=[X,Y];break}
}
if(!pos&&f=="sizenwse.ani"){for(let X=s-sw;X>=0;X--){let Y=s-sh;if(pts.every(([x,y])=>b[at(x+X,y+Y)+3]==0)){pos=[X,Y];break}}}if(pos)break
scale-=z*.08
}
if(!pos)throw [f,name,s,n].join(',')
if(scale!=z)bad.add(name+' '+f+' '+(scale/z).toFixed(2))
for(let [x,y,c] of pts)put(x+pos[0],y+pos[1],c)
let col=['arrow.ani','hand.ani','ibeam.ani','sizenwse.ani','wait.ani','sizeall.ani'].indexOf(f)
if(!n&&s==32&&col>=0)for(let y=0;y<128;y++)for(let x=0;x<128;x++){let p=at(x>>2,y>>2),q=4*((j*128+y)*768+col*128+x);for(let k=0;k<3;k++)pr.data[q+k]=Math.round((b[p+2-k]*b[p+3]+(255-b[p+3])*(col%2?51:247))/255);pr.data[q+3]=255}
})
fs.writeFileSync(dir+f,b)
}
}
fs.writeFileSync('click.png',PNG.sync.write(pr));console.log([...bad])




