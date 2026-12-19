const {PNG}=require('pngjs'),fs=require('fs'),B=Buffer,cat=B.concat,word=n=>{let b=B.alloc(4);b.writeUInt32LE(n);return b},chunk=(s,b)=>cat([B.from(s),word(b.length),b])
const preview=new PNG({width:6*120,height:4*120}),K=0x201d36,W=0xfffefa
let row=0
for(let [name,A] of Object.entries({cat:0xac8bff,clawd:0xff8961,dragon:0xa6cbef,whale:0x6289ff})){
let src=PNG.sync.read(fs.readFileSync(name+'.png')),dir='pack/'+name+'/'
fs.mkdirSync(dir,{recursive:true})
for(let [index,key] of 'Arrow Hand IBeam AppStarting Wait SizeNWSE Help No NWPen SizeAll SizeNESW SizeNS SizeWE UpArrow Pin Person Crosshair'.split(' ').entries()){
let frames=[]
for(let t=0;t<(['Wait','AppStarting'].includes(key)?8:1);t++){
let p=Array(1024).fill(null),hx=15,hy=15
function dot(x,y,c=W,r=0){for(let i=x-r;i<=x+r;i++)for(let j=y-r;j<=y+r;j++)if(i>=0&&j>=0&&i<32&&j<32)p[j*32+i]=c}
function line(x,y,u,v,c=W,r=0){let n=Math.max(Math.abs(u-x),Math.abs(v-y),1);for(let i=0;i<=n;i++)dot(Math.round(x+(u-x)*i/n),Math.round(y+(v-y)*i/n),c,r)}
function poly(a,c=W){for(let y=0;y<32;y++)for(let x=0;x<32;x++){let z=false;for(let i=0;i<a.length;i++){let [u,v]=a[i],[l,m]=a[(i+1)%a.length];if((v>y)!=(m>y)&&x<(l-u)*(y-v)/(m-v)+u)z=!z}if(z)dot(x,y,c)}}
function buddy(r,x=31,y=31){let pts=[];for(let i=0;i<48;i++)for(let j=0;j<48;j++){let k=4*((96*(r-1)+2*j)*src.width+i*2);if(src.data[k+3]>128)pts.push([i,j,src.data.readUIntBE(k,3)])}let dx=x-1-Math.max(...pts.map(a=>a[0])),dy=y-1-Math.max(...pts.map(a=>a[1]));for(let [i,j,c] of pts)dot(i+dx,j+dy,K,1);for(let [i,j,c] of pts)dot(i+dx,j+dy,c)}
function ring(x,y,r,c){for(let i=0;i<90;i++)dot(Math.round(x+r*Math.sin(i*.07)),Math.round(y+r*Math.cos(i*.07)),c,1)}
function axis(u,v){line(15-10*u,15-10*v,15+10*u,15+10*v,W,1);for(let s of [-1,1])for(let i=0;i<6;i++){let x=15+s*(12-i)*u,y=15+s*(12-i)*v;if(!u||!v)line(x-i*v,y-i*u,x+i*v,y+i*u,A);else {line(x,y+v*s*i,x+u*s*i,y,A)}}}
switch(key){
case 'Hand':case 'Pin':case 'Person':
hx=6;hy=1;poly([[5,2],[8,2],[8,9],[11,9],[11,10],[14,10],[14,11],[17,11],[17,18],[14,23],[8,23],[1,14],[3,12],[5,14]]);line(8,9,8,12,K);line(11,10,11,12,K);line(14,11,14,13,K);line(8,21,14,21,A)
if(key=='Hand')buddy(9);else if(key=='Pin'){ring(23,8,4,A);poly([[19,10],[28,10],[23,17]],A)}else{dot(24,6,A,2);line(21,13,27,13,A,2)}break
case 'IBeam':line(15,6,15,24);for(let y of [5,25]){line(11,y,19,y);line(14,y,16,y,A)}break
case 'SizeAll':axis(1,0);axis(0,1);break
case 'SizeNS':axis(0,1);break
case 'SizeWE':axis(1,0);break
case 'SizeNWSE':axis(1,1);break
case 'SizeNESW':axis(1,-1);break
case 'Crosshair':for(let d of [-1,1]){line(15,15+3*d,15,15+11*d);line(15+3*d,15,15+11*d,15)}dot(15,15,A);break
case 'No':ring(15,15,10,A);line(8,8,22,22,A,1);break
case 'UpArrow':hy=2;poly([[15,2],[25,13],[18,13],[18,28],[13,28],[13,13],[6,13]]);line(15,8,15,24,A);break
case 'NWPen':hx=2;hy=28;line(7,23,25,5,A,2);line(2,28,7,23);line(5,25,8,22,W,1);break
case 'Wait':buddy(51,25,22);break
default:hx=1;hy=1;poly([[1,1],[17,14],[10,14],[14,22],[10,24],[6,16],[1,21]]);line(3,6,3,16,A);line(4,8,4,14,A);line(5,10,5,13,A)
if(key=='Arrow')buddy(51)
if(key=='Help'){['01110','10001','00001','00010','00100','00000','00100'].forEach((s,j)=>[...s].forEach((b,i)=>{if(+b)dot(20+2*i,5+2*j,A,1)}))}
}
if(key=='Wait'||key=='AppStarting')for(let i=0;i<8;i++){let a=(i+t)*Math.PI/4,x=key=='Wait'?15:23,y=key=='Wait'?15:14;dot(x+Math.round(Math.cos(a)*(x==15?13:6)),y+Math.round(Math.sin(a)*(x==15?13:6)),i<3?W:A,i==7&&x==15?2:1)}
let q=p.slice();q.forEach((c,i)=>{if(c!=null)dot(i%32,i>>5,K,1)});q.forEach((c,i)=>{if(c!=null)p[i]=c})
let b=B.alloc(40+4096+128);[40,32,64,2097153,0,4096].forEach((v,i)=>b.writeUInt32LE(v,i*4))
p.forEach((c,i)=>{let j=(31-(i>>5))*32+i%32;if(c==null)b[4136+(j>>3)]|=128>>(j%8);else b.writeUInt32LE(0xff000000+c,40+j*4)})
frames.push(cat([B.from([0,0,2,0,1,0,32,32,0,0,hx,0,hy,0]),word(b.length),word(22),b]))
if(!t&&index<6)for(let y=0;y<120;y++)for(let x=0;x<120;x++){let i=Math.floor((x-12)/3),j=Math.floor((y-12)/3),c=i>=0&&j>=0&&i<32&&j<32?p[i+32*j]:null;preview.data.writeUInt32BE((c??((row+index)%2?0x39394b:0xf1eff6))*256+255,4*(720*(120*row+y)+120*index+x))}
}
let ani=frames.length>1
fs.writeFileSync(dir+key+(ani?'.ani':'.cur'),ani?chunk('RIFF',cat([B.from('ACON'),chunk('anih',cat([36,8,8,0,0,0,0,6,1].map(word))),chunk('LIST',cat([B.from('fram'),...frames.map(f=>chunk('icon',f))]))])):frames[0])
}
row++
}
fs.writeFileSync('preview.png',PNG.sync.write(preview))


