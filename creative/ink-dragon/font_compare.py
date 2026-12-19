from PIL import Image, ImageDraw, ImageFont
import os
fonts = {
 "MaShanZheng":"./fonts/MaShanZheng-Regular.ttf",
 "STXingkai":"C:/Windows/Fonts/STXINGKA.TTF",
 "ZhiMangXing":"./fonts/ZhiMangXing-Regular.ttf",
 "LiuJianMaoCao":"./fonts/LiuJianMaoCao-Regular.ttf",
 "STKaiti":"C:/Windows/Fonts/STKAITI.TTF",
}
W=1800; H=520
im=Image.new("RGB",(W,H),"#efe6d2"); d=ImageDraw.Draw(im)
x=40
for name,path in fonts.items():
    f=ImageFont.truetype(path,300)
    d.text((x,80),"墨龙",font=f,fill="#141210")
    d.text((x,10),name,font=ImageFont.truetype("C:/Windows/Fonts/arial.ttf",26),fill="#b33a2b")
    x+=340
im.save("./font_compare.png")
print("ok")
