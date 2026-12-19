"""汴水春晓 / Cycles OptiX • opt-in, resumable, no system or project configuration writes.
Opened explicitly by the user only after authorization. See the Chinese README before launching.
Blender background script. Validates frame provenance rather than trusting a directory count.
"""
from pathlib import Path
from datetime import datetime, timezone
import os, sys, json, time, ctypes as ct, hashlib, struct, shutil, subprocess, uuid
import bpy
GiB=1024**3; MiB=1024**2
root=Path(__file__).resolve().parent
model=Path(bpy.data.filepath).resolve()
scene=bpy.context.scene
def stop(message):
    raise RuntimeError('PAUSED | '+message)
if sys.platform!='win32' or not bpy.app.background:stop('Designed for a Windows Blender background invocation.')
if os.environ.get('QINGMING_APPROVED')!='1':stop('Full rendering has not been explicitly enabled.')
if root.drive.upper()!='D:' or model!=(root/'BianHe.blend').resolve():stop('Extract to a separate folder on D: and open its BianHe.blend.')
import msvcrt, threading
def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for data in iter(lambda:f.read(1024*1024),b''):h.update(data)
    return h.hexdigest()
model_sha=sha(model)
if model_sha!=(root/'BianHe.sha256').read_text(encoding='ascii').split()[0]:stop('Scene digest mismatch. Do not mix different scene versions.')
if (scene.frame_start,scene.frame_end,scene.render.fps,scene.render.fps_base)!=(1,1440,24,1.):stop('Unexpected frame range or playback speed.')
if len([m for m in scene.timeline_markers if m.camera])!=6:stop('Expected six camera markers.')
samples=int(os.environ.get('QINGMING_SPP','16'))
if samples not in (16,32):stop('Choose the measured 16 spp or 32 spp quality setting.')
last=int(os.environ.get('QINGMING_LAST','1440'))
if not 1<=last<=1440:stop('Invalid stop frame.')
out=root/('Cycles-UHD-%dspp'%samples)
for path in (root,out,out/'frames',out/'receipts',out/'chunks'):
    if path.resolve()!=path:stop('Output must not be redirected via directory links.')
    path.mkdir(exist_ok=True)
lock=(out/'owner.lock').open('a+b')
lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_NBLCK,1)
start=time.monotonic()
def now():return datetime.now(timezone.utc).isoformat()
def event(kind,**attrs):
    rec=dict(time=now(),type=kind,**attrs)
    with (out/'events.jsonl').open('a',encoding='utf8') as f:
        f.write(json.dumps(rec,ensure_ascii=False)+'\n');f.flush();os.fsync(f.fileno())
    print('BIANHE',json.dumps(rec,ensure_ascii=False),flush=True)
def save_new(path,record):
    tmp=path.with_name(path.name+'.'+uuid.uuid4().hex+'.tmp')
    with tmp.open('x',encoding='utf8') as f:
        json.dump(record,f,ensure_ascii=False,indent=2);f.flush();os.fsync(f.fileno())
    tmp.rename(path) # Windows: fail if destination already exists
def check_png(path):
    with path.open('rb') as f:
        header=f.read(33)
        if header[:8]!=b'\x89PNG\r\n\x1a\n' or len(header)!=33 or struct.unpack('>II',header[16:24])!=(3840,2160):stop('Unexpected PNG header: '+path.name)
        f.seek(-12,2)
        if f.read()!=b'\x00\x00\x00\x00IEND\xaeB\x60\x82':stop('Truncated image: '+path.name)
    return sha(path)
class Memory(ct.Structure):
    _fields_=[('length',ct.c_ulong),('load',ct.c_ulong)]+[(s,ct.c_ulonglong) for s in ('total','available','page_total','page_free','virtual','virtual_free','reserved')]
class Power(ct.Structure):
    _fields_=[('ac',ct.c_ubyte),('flag',ct.c_ubyte),('level',ct.c_ubyte),('saver',ct.c_ubyte),('remaining',ct.c_ulong),('lifetime',ct.c_ulong)]
def resources(remaining,cold=False):
    if (root/'PAUSE').exists() or (out/'PAUSE').exists():stop('PAUSE file found; remove it manually to resume.')
    m=Memory();m.length=ct.sizeof(m);p=Power()
    if not ct.windll.kernel32.GlobalMemoryStatusEx(ct.byref(m)):stop('Cannot sample RAM.')
    if not ct.windll.kernel32.GetSystemPowerStatus(ct.byref(p)):stop('Cannot sample AC power.')
    data=subprocess.check_output(['nvidia-smi','--query-gpu=name,memory.free,temperature.gpu','--format=csv,noheader,nounits'],encoding='utf-8',timeout=8,creationflags=subprocess.CREATE_NO_WINDOW)
    rows=[r.strip().rsplit(',',2) for r in data.splitlines() if '4070' in r]
    if len(rows)!=1:stop('Expected one RTX 4070 GPU.')
    _,vram,temp=rows[0];vram=int(vram);temp=int(temp)
    c=shutil.disk_usage('C:/').free;d=shutil.disk_usage(root).free
    info=dict(ac=p.ac,physical_MiB=m.available//MiB,commit_headroom_MiB=m.page_free//MiB,free_vram_MiB=vram,temperature_C=temp,C_free_MiB=c//MiB,D_free_MiB=d//MiB)
    critical=[]
    if p.ac!=1:critical.append('no external power')
    if c<25*GiB:critical.append('C: below 25 GiB')
    if d<36*GiB+remaining*26*MiB+3*GiB:critical.append('D: insufficient for remaining frames, video and 36 GiB reserve')
    if m.available < (2370 if cold else 1229)*MiB:critical.append('insufficient free RAM')
    if m.page_free < (2900 if cold else 1550)*MiB:critical.append('memory commit pressure')
    if vram < (4820 if cold else 1180):critical.append('insufficient free VRAM')
    if temp>=85:critical.append('GPU at or above 85 C')
    if critical:
        event('resource_pause',reasons=critical,**info);stop('; '.join(critical))
    return info
# Pure native process monitoring. The watchdog never calls bpy or terminates a renderer.
class ProcMem(ct.Structure):
    _fields_=[('cb',ct.c_ulong),('faults',ct.c_ulong)]+[(x,ct.c_size_t) for x in ('peak','rss','a','b','c','d','e','f','committed')]
def health(sample):
    m=Memory();m.length=ct.sizeof(m);p=Power();r=ProcMem();r.cb=ct.sizeof(r)
    kernel=ct.windll.kernel32
    kernel.GetCurrentProcess.restype=ct.c_void_p
    kernel.K32GetProcessMemoryInfo.argtypes=[ct.c_void_p,ct.c_void_p,ct.c_ulong]
    if not (kernel.GlobalMemoryStatusEx(ct.byref(m)) and kernel.GetSystemPowerStatus(ct.byref(p)) and kernel.K32GetProcessMemoryInfo(kernel.GetCurrentProcess(),ct.byref(r),r.cb)):
        stop('Cannot sample Windows task memory.')
    sample['ram_min_MiB']=min(sample.get('ram_min_MiB',10**9),m.available//MiB)
    sample['process_peak_MiB']=max(sample.get('process_peak_MiB',0),r.peak//MiB)
    sample['process_private_peak_MiB']=max(sample.get('process_private_peak_MiB',0),r.committed//MiB)
    if m.available<1229*MiB:sample['halt']='RAM fell below 1.2 GiB'
    if m.page_free<1550*MiB:sample['halt']='System commit pressure'
    if p.ac!=1:sample['halt']='AC disconnected'
def watch(done,sample):
    while not done.wait(.50):
        try:health(sample)
        except Exception as err:sample['halt']=str(err);return
def chunk_record(last):
    if last%24:return
    path=out/'chunks'/('%04d-%04d.json'%(last-23,last))
    data=[json.loads((out/'receipts'/('%04d.json'%i)).read_text(encoding='utf8')) for i in range(last-23,last+1)]
    chunk=dict(first=last-23,last=last,seconds=round(sum(r['seconds'] for r in data),3),scene_sha256=model_sha,
               frames=[r['sha256'] for r in data],min_ram_MiB=min(r['health']['ram_min_MiB'] for r in data),
               peak_process_MiB=max(r['health']['process_peak_MiB'] for r in data))
    if not path.exists():save_new(path,chunk)
    elif json.loads(path.read_text(encoding='utf8'))!=chunk:stop('Checkpoint mismatch: '+path.name)
cp=bpy.context.preferences.addons['cycles'].preferences
cp.compute_device_type='OPTIX';cp.refresh_devices()
usable=[d for d in cp.devices if d.type=='OPTIX' and '4070' in d.name]
if len(usable)!=1:stop('Expected exactly one 4070 OptiX device. CPU fallback is not allowed.')
for d in cp.devices:d.use=d==usable[0]
scene.render.engine='CYCLES';s=scene.cycles;s.device='GPU'
s.use_denoising=True;s.denoiser='OPTIX';s.use_adaptive_sampling=True;s.samples=samples
s.adaptive_min_samples=4 if samples==16 else 6;s.adaptive_threshold=.09 if samples==16 else .065
scene.render.resolution_x=3840;scene.render.resolution_y=2160;scene.render.resolution_percentage=100
scene.render.use_persistent_data=True;scene.render.use_border=False;scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGB';scene.render.image_settings.color_depth='8';scene.render.image_settings.compression=12
settings=dict(scene_sha256=model_sha,blender=bpy.app.version_string,device=usable[0].name,engine='Cycles OPTIX',spp=samples,threshold=s.adaptive_threshold,minimum=s.adaptive_min_samples,resolution=[3840,2160],fps=24,denoise='OPTIX',frames=1440,script=sha(Path(__file__)))
manifest=out/'manifest.json'
if manifest.is_file():
    if json.loads(manifest.read_text(encoding='utf8'))!=settings:stop('Manifest settings differ. Use a different output directory; do not replace frames.')
else:save_new(manifest,settings)
def verify(n):
    target=out/'frames'/('%04d.png'%n)
    rec=out/'receipts'/('%04d.json'%n)
    if not rec.is_file():
        if target.exists():stop('Unattributed frame retained, aborting: '+target.name)
        return False
    r=json.loads(rec.read_text(encoding='utf8'))
    if r['frame']!=n or r['scene_sha256']!=model_sha:stop('Stale frame receipt: '+rec.name)
    if not target.is_file():
        partial=out/'frames'/Path(r['partial']).name
        if not partial.is_file() or check_png(partial)!=r['sha256']:stop('Receipt exists but matching image missing: '+rec.name)
        partial.rename(target)
    if check_png(target)!=r['sha256']:stop('Frame digest mismatch: '+target.name)
    return True
try:
    done={i for i in range(1,1441) if verify(i)}
    for end in range(24,1441,24):
        if all(i in done for i in range(end-23,end+1)):chunk_record(end)
    event('resume_preflight',verified=len(done),last=last,pid=os.getpid(),settings=settings)
    new=0
    for n in range(1,last+1):
        if n in done:continue
        sample=resources(1440-len(done),cold=(new==0))
        framepath=out/'frames'/('%04d.png'%n)
        tmp=framepath.with_name('.%04d.%s.tmp.png'%(n,uuid.uuid4().hex))
        scene.frame_set(n)
        marker=max((m for m in scene.timeline_markers if m.camera and m.frame<=n),key=lambda m:m.frame)
        if scene.camera!=marker.camera:stop('Unexpected active camera.')
        event('before',frame=n,camera=scene.camera.name,resources=sample)
        scene.render.filepath=str(tmp);t=time.monotonic()
        stats={};health(stats)
        if stats.get('halt'):stop(stats['halt'])
        finish=threading.Event();probe=threading.Thread(target=watch,args=(finish,stats),daemon=True)
        probe.start()
        try:result=bpy.ops.render.render(write_still=True)
        finally:
            finish.set();probe.join()
        health(stats)
        took=round(time.monotonic()-t,3)
        if 'FINISHED' not in result:stop('Renderer failed '+str(result))
        digest=check_png(tmp)
        receipt=dict(frame=n,partial=tmp.name,sha256=digest,scene_sha256=model_sha,camera=scene.camera.name,size=tmp.stat().st_size,seconds=took,utc=now(),health=stats)
        save_new(out/'receipts'/('%04d.json'%n),receipt)
        tmp.rename(framepath)
        done.add(n);new+=1
        chunk_record(n)
        event('frame_accepted',frame=n,verified=len(done),seconds=took,sha256=digest,health=stats)
        if stats.get('halt'):stop(stats['halt'])
    event('frame_batch_stop',verified=len(done),new=new,seconds=round(time.monotonic()-start,3))
except Exception as exc:
    event('error',message=str(exc));raise
finally:
    lock.seek(0);msvcrt.locking(lock.fileno(),msvcrt.LK_UNLCK,1);lock.close()
