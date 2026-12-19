const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
for(let n of ['cat','clawd','dragon','whale']){
let src=PNG.sync.read(fs.readFileSync(n+'-winter.png')),f={}
for(let t=0;t<40;t++){let a=[];for(let y=0;y<48;y++)for(let x=0;x<48;x++){let i=4*((4800+2*y)*src.width+96*t+2*x);if(src.data[i+3]>128)a.push([x,y,src.data.readUIntBE(i,3)])}let k=JSON.stringify(a);(f[k]??=[]).push(t)}
console.log(n,Object.entries(f).map(([k,v])=>[v[0],v.length,JSON.parse(k).filter(p=>p[2]<0x282828).length]))
}
