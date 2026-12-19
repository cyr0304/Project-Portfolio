import sys,os,importlib,time,random,geo
target=os.environ.get('PARTS','terrain,buildings,bridge,boats,extras,market_extra').split(',')
for module in target:
    if not os.path.isfile(module+'.py'):
        print('not yet available:',module); continue
    random.seed(9527)
    start=time.time()
    n=len(geo.groups)
    geo.group(module)
    importlib.import_module(module).build()
    print('Built',module,len(geo.groups)-n,'groups',sum(len(g.f)//4 for g in geo.groups[n:]),'triangles',round(time.time()-start,3),'s',flush=True)
geo.save(os.environ.get('MESH','river.q3d'))
