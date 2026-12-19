import subprocess as sp,imageio_ffmpeg as ff,sys,os
f=ff.get_ffmpeg_exe()
dst=sys.argv[1] if len(sys.argv)>1 else '墨龙.mp4'
sp.run([f,'-hide_banner','-loglevel','error','-y','-i','silent.mp4','-i','score.wav','-map','0:v','-map','1:a','-c:v','copy','-af','volume=-3dB','-c:a','aac','-b:a','320k','-movflags','+faststart','-metadata','title=墨龙',dst],check=True)
sp.run([f,'-hide_banner','-nostats','-xerror','-i',dst,'-vf','scale=480:270,tile=4x3','-frames:v','1','-y','start.jpg'],check=True)
sp.run([f,'-hide_banner','-nostats','-xerror','-i',dst,'-vf','fps=1,scale=480:270,tile=4x5','-frames:v','1','-q:v','2','-y','overview.jpg'],check=True)
