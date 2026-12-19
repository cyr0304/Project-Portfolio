const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
function show(dir,out){let im=new PNG({width:6*134,height:3*134})
names.forEach((file,k)=>{let b=fs.readFileSync(dir+file);walk(b,(n,s,at)=>{if(n||s!=64)return;for(let x=0;x<s;x++)for(let y=0;y<s;y++){let v=b.readUInt32LE(at(x,y));for(let a=0;a<2;a++)for(let c=0;c<2;c++){let p=4*((Math.floor(k/6)*134+y*2+a)*im.width+k%6*134+x*2+c);im.data.writeUInt32BE(((v&16777215)*256)+(v>>>24),p)}}})});fs.writeFileSync(out+'.png',PNG.sync.write(im))}
show(D,'orig');console.log(names)
for(let f of ['arrow','hand','ibeam']){let b=fs.readFileSync(D+f+'.ani');walk(b,(n,s,a)=>{if(n||s!=32)return;let m={};for(let y=0;y<32;y++)for(let x=0;x<32;x++){let v=b.readUInt32LE(a(x,y));if(x<14||y<12)m[v.toString(16)]=(m[v.toString(16)]||0)+1}console.log(f,Object.entries(m).sort((a,b)=>b[1]-a[1]).slice(0,7))})}
let b=fs.readFileSync(D+'hand.ani');walk(b,(n,s,a)=>{if(n||s!=32)return;for(let y=11;y<20;y++)console.log(y,Array.from({length:8},(_,i)=>b.readUInt32LE(a(i+12,y)).toString(16).padStart(8,'0')).join(' '))})
