const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
let im=new PNG({width:10*96,height:4*96})
for(let [j,n] of ['cat','clawd','dragon','whale'].entries()){
let src=PNG.sync.read(fs.readFileSync(n+'-winter.png'))
for(let [i,r] of [52,11,60,10,9].entries()){
let frames=new Map
for(let t=0;t<40;t++){let a=[];for(let y=0;y<48;y++)for(let x=0;x<48;x++){let k=4*(((r-1)*96+2*y)*src.width+96*t+2*x);if(src.data[k+3]>128)a.push([x,y,src.data.readUIntBE(k,3)])}let key=JSON.stringify(a);if(!frames.has(key)){if(frames.size<2)PNG.bitblt(src,im,96*t,(r-1)*96,96,96,(i*2+frames.size)*96,j*96);frames.set(key,t)}}
console.log(n,r,[...frames.values()].join(','))
}}
fs.writeFileSync('poses.png',PNG.sync.write(im))

