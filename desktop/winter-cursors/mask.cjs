const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
let b=fs.readFileSync('dots/cat/arrow.ani');walk(b,(n,s,at)=>{if(!n&&s==32)for(let y=0;y<21;y++)console.log(y,Array.from({length:32},(_,x)=>b[at(x,y)+3]>16?'#':'.').join(''))})
