const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
for(let n of ['cat','clawd','dragon','whale']){
let src=PNG.sync.read(fs.readFileSync(n+'-winter.png'))
for(let r of [51,9,54]){let a=[],c=new Set;for(let y=0;y<48;y++)for(let x=0;x<48;x++){let i=4*((96*(r-1)+2*y)*src.width+2*x);if(src.data[i+3]>128){a.push([x,y]);c.add(src.data.readUIntBE(i,3).toString(16))}}let w=i=>Math.max(...a.map(p=>p[i]))-Math.min(...a.map(p=>p[i]))+1; console.log(n,r,w(0),w(1),r==51?[...c].join(' '):'')}
}
