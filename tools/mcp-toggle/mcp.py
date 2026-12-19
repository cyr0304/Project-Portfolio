from pathlib import Path
import re,sys,tomllib
p=Path.home()/'.codex/config.toml'
b=p.read_bytes()
s=b.decode('utf8')
names=['blender-local-d','3dsmax-local-d','autocad-local-d','sketchup-local-d','pinkchat']
cfg=tomllib.loads(s.lstrip('\ufeff'))
for n in names:
 if sys.argv[1] not in ('all',n):continue
 v=sys.argv[2]=='on'
 h='[mcp_servers.'+n+']'
 a=s.index(h)+len(h)
 end=s.find('\n[',a)
 if end<0:end=len(s)
 t=s[a:end]
 if 'enabled' in cfg['mcp_servers'][n]:
  t,c=re.subn(r'(?m)^(enabled\s*=\s*)(true|false)',lambda m:m[1]+str(v).lower(),t)
  assert c==1
 else:t=('\r\n' if '\r\n' in s else '\n')+'enabled = '+str(v).lower()+t
 s=s[:a]+t+s[end:]
 cfg['mcp_servers'][n]['enabled']=v
assert tomllib.loads(s.lstrip('\ufeff'))==cfg and p.read_bytes()==b
if s.encode()!=b:
 import time
 p.with_name('config.toml.bak-'+str(time.time_ns())).write_bytes(b)
 p.write_bytes(s.encode())
for n in names:print(n,cfg['mcp_servers'][n].get('enabled',True))
