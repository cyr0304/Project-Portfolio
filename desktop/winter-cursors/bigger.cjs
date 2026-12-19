const fs=require('fs'),{PNG}=require('pngjs'),D=process.env.LOCALAPPDATA+'/Dot-Cursors/Releases/20261203-231103-357617/'
const names=fs.readdirSync(D).filter(x=>x.endsWith('.ani'))
function walk(b,fn){let i=b.indexOf('fram')+4,n=0;while(i<b.length){if(b.toString('ascii',i,i+4)!='icon')throw i;let h=i+8;for(let j=h+6;j<h+54;j+=16){let s=b[j],o=h+b.readUInt32LE(j+12)+40;fn(n,s,(x,y)=>o+4*((s-1-y)*s+x),o)}i=h+b.readUInt32LE(i+4);n++}}
const chars={
cat:[12,16,'947fd6 c4afff 6952ab 3e2c70 ffa4bc',[
'...##.........##....',
'..#++#.......#++#...',
'..#+p+#.....#+p+#...',
'..#+pp+#####+pp+#...',
'..#+++++++++++++#.##',
'..#ooooooooooooo##+#',
'..#ooooooooooooo##o#',
'..#ooEEoooooEEoo##o#',
'..#ooEEoooooEEoo##o#',
'..#oppooooooooppo#o#',
'..#ooooooooooooooo-#',
'..#-oooooooooooo--#.',
'...#-------------#..',
'....#o#o#####o#o#...',
'....#-#-#...#-#-#...',
'....#####...#####...']],
clawd:[9,17,'e07b56 ffa987 b95136 773420 ffb07e',[
'.....##############....',
'....#++++++++++++++#...',
'....#oooooooooooooo#...',
'....#oooooooooooooo#...',
'....#ooEEooooooEEoo#...',
'....#ooEEooooooEEoo#...',
'..###ooEEooooooEEoo###.',
'.#++oooooooooooooooo++#',
'.#ooppooooooooooooppoo#',
'.#--oooooooooooooooo--#',
'..###--------------###.',
'.....##############....',
'.....#o##o#....#o##o#..',
'.....#-##-#....#-##-#..',
'.....######....######..']],
dragon:[9,16,'d7dfef f9fbff a1a4db 424878 a9cefc',[
'.....##.........##.....',
'.....#p#.......#p#.....',
'......#p#######p#......',
'.....##+++++++++##.....',
'...##-+++++++++++-##...',
'..#++ooooooooooooo++#..',
'.#--#ooEEoooooEEoo#--#.',
'..###ooEEoooooEEoo###..',
'....#ooooooooooooo#..##',
'....#oppo+++++oppo#.#p#',
'....#oooo+++++oooo##+o#',
'....#-oooooooooooooo-#.',
'.....#-------------##..',
'.....#oo#########oo#...',
'.....#--#.......#--#...',
'.....####.......####...']],
whale:[8,17,'4e6fff 90bfff 304bcb 23377a e5f0ff',[
'.................##...##',
'.......########.#++#.#o#',
'.....##++++++++##oo###o#',
'....#++ooooooooo#oooooo#',
'...#+oooooooooooo#-oo-#.',
'..#+ooooooooooooo#-oo#..',
'..#oooEEoooooEEooo-oo#..',
'..#oooEEoooooEEooooo-#..',
'..#oooooooooooooooo-#...',
'..#oooooppppppoooo-#....',
'.#--oopppppppppoo-#.....',
'..##-ppppppppppp-#......',
'....#ppppppppppp#.......',
'.....##ppppppp##........',
'.......#######..........']]
}
const im=new PNG({width:640,height:448})
for(let [j,[name,[l,t,pal,rows]]] of Object.entries(chars).entries()){
let dir='large/'+name+'/',orig=fs.readFileSync('dots/'+name+'/arrow.ani'),b=Buffer.from(orig)
fs.mkdirSync(dir,{recursive:true})
let map=Object.fromEntries([... 'o+-#pE'].map((k,i)=>[k,parseInt((pal+' 16132b').split(' ')[i],16)]))
walk(b,(n,s,at,o)=>{
let z=s/32,mask=o+4*s*s
for(let y=0;y<s;y++)for(let x=0;x<s;x++){
let i=at(x,y),u=Math.floor((x+.5)/z),v=Math.floor((y+.5)/z),old=u>=16&&v>=16&&u<28&&v<28,k=rows[v-t]?.[u-l],rgb=map[k]
if(!old&&rgb==null)continue
if(!old&&orig[i+3]>0)throw [name,x,y,s,orig[i+3]].join(',')
if(k=='E'&&rows[v-t+1]?.[u-l]=='E'&&n>=40&&n<=44)rgb=n==40||n==44?(map.o&0xfefefe)>>1:map.o
b.writeUInt32LE(rgb==null?0:0xff000000+rgb,i)
let p=mask+(s-1-y)*Math.ceil(s/32)*4+(x>>3),bit=128>>(x%8);if(rgb==null)b[p]|=bit;else b[p]&=255-bit
}
if(!n&&s==32)for(let y=0;y<112;y++)for(let x=0;x<640;x++){
let col=x>>4,x0=x%160,scale=x<320?3: x<480?1:3,dx=Math.floor((x0-80)/scale)+16,dy=Math.floor((y-56)/scale)+16
let buf=x<160?orig:b,bg=x>=480?45:246,off=4*((j*112+y)*640+x)
for(let c=0;c<3;c++){let p=at(dx,dy),a=dx>=0&&dx<32&&dy>=0&&dy<32?buf[p+3]/255:0;im.data[off+c]=Math.round(bg*(1-a)+(buf[p+2-c]||0)*a)}
im.data[off+3]=255
}
})
fs.writeFileSync(dir+'arrow.ani',b)
}
fs.writeFileSync('large.png',PNG.sync.write(im))


