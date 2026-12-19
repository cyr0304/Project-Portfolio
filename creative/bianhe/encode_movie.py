"""Encode the finished 1440 native Cycles frames. Invoke in Blender with --background --python encode_movie.py or run in plain Python 3.10+."""
from pathlib import Path
import json,hashlib,shutil,subprocess as sp,sys,os,uuid
base=Path(__file__).resolve().parent
samples=int(os.environ.get('QINGMING_SPP','16'))
assert samples in (16,32)
if os.environ.get('QINGMING_APPROVED')!='1':raise SystemExit('Full render not enabled')
out=base/('Cycles-UHD-%dspp'%samples)
ffmpeg=os.environ.get('QINGMING_FFMPEG') or shutil.which('ffmpeg')
probe=os.environ.get('QINGMING_FFPROBE') or shutil.which('ffprobe')
if not (ffmpeg and probe):raise RuntimeError('FFmpeg and FFprobe are required, see README')
for path in (out,out/'frames',out/'receipts'):
    if not path.is_dir() or path.resolve()!=path:raise RuntimeError('Missing frame folder or redirected folder')
def check_power():
    if (base/'PAUSE').exists() or (out/'PAUSE').exists():raise RuntimeError('PAUSE marker found')
    if shutil.disk_usage(base).free < 39*1024**3:raise RuntimeError('Not enough free space for film and 36 GiB reserve.')
    if sys.platform=='win32':
        import ctypes as ct
        if shutil.disk_usage('C:/').free<25*1024**3:raise RuntimeError('C: below 25 GiB')
        status=ct.create_string_buffer(12)
        if not ct.windll.kernel32.GetSystemPowerStatus(ct.byref(status)) or status.raw[0]!=1:raise RuntimeError('No AC power')
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
check_power()
model=sha(base/'BianHe.blend')
manifest=json.loads((out/'manifest.json').read_text(encoding='utf-8'))
if manifest['scene_sha256']!=model or manifest['spp']!=samples:raise RuntimeError('Mismatch between scene, render prefix and manifest')
target=out/'BianHe-Cycles-UHD.mp4'
if target.exists():raise RuntimeError('Previous film retained. No overwrite.')
for n in range(1,1441):
    rec=json.loads((out/'receipts'/('%04d.json'%n)).read_text(encoding='utf8'))
    src=out/'frames'/('%04d.png'%n)
    if rec['frame']!=n or rec['scene_sha256']!=model or sha(src)!=rec['sha256']:raise RuntimeError('Unverified frame '+str(n))
    if n%96==0:check_power();print('SHA PASS',n,flush=True)
temp=out/('.'+uuid.uuid4().hex+'.incomplete.mp4')
cmd=[ffmpeg,'-hide_banner','-nostdin','-v','warning','-stats','-n','-xerror','-framerate','24','-start_number','1','-i',str(out/'frames'/'%04d.png'),'-frames:v','1440','-an','-vf','scale=iw:ih:out_color_matrix=bt709,format=yuv420p','-c:v','libx264','-threads','5','-preset','medium','-crf','16','-maxrate','85M','-bufsize','120M','-g','48','-colorspace','bt709','-color_primaries','bt709','-color_trc','bt709','-movflags','+faststart','-metadata','title=汴水春晓 | Bian River',str(temp)]
check_power()
sp.run(cmd,check=True)
r=json.loads(sp.check_output([probe,'-v','error','-show_entries','stream=codec_name,width,height,avg_frame_rate,nb_frames,duration','-of','json',str(temp)]))['streams'][0]
if not(r['codec_name']=='h264' and int(r['nb_frames'])==1440 and r['width']==3840 and r['height']==2160 and r['avg_frame_rate']=='24/1' and abs(float(r['duration'])-60)<.001):raise RuntimeError('Invalid output stream metadata')
sp.run([ffmpeg,'-v','error','-xerror','-nostdin','-i',str(temp),'-map','0:v:0','-f','null','-'],check=True)
temp.rename(target)
r.update(sha256=sha(target),source=model,decoded=True)
(out/'verification.json').write_text(json.dumps(r,indent=2),encoding='utf-8')
print('MOVIE VERIFIED',r)
