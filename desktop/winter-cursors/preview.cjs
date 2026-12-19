const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
const {GIFEncoder,quantize,applyPalette}=require('gifenc')
let gif=GIFEncoder(),W=640,H=160
for(let frame=-1;frame<4;frame++){
let data=new Uint8ClampedArray(W*H*4)
for(let [j,name] of ['cat','clawd','dragon','whale'].entries()){
let b=fs.readFileSync((frame<0?'winter':'typing')+'/'+name+'/arrow.ani')
walk(b,(n,s,at)=>{if(s!=32||n!=Math.max(0,frame))return
for(let y=0;y<H;y++)for(let x=0;x<H;x++){let p=at(x/5|0,y/5|0),d=(y*W+H*j+x)*4;for(let i=0;i<3;i++)data[d+i]=Math.round((b[p+2-i]*b[p+3]+(255-b[p+3])*(j%2?56:239))/255);data[d+3]=255}})
}
let palette=quantize(data,256);let index=applyPalette(data,palette);if(frame==-1){global.all=[]}all.push([index,palette])
}
for(let f of [0,1,2,3,4,1,2,3,4,1,2,3,4,1,2,3,4,1,2,3,4])gif.writeFrame(all[f][0],W,H,{palette:all[f][1],delay:f?100:1200})
gif.finish();fs.writeFileSync('../outputs/冬装打字联动.gif',gif.bytes())
