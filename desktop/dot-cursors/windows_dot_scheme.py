from pathlib import Path
from ctypes import wintypes as wt
from contextlib import contextmanager
from datetime import datetime
import argparse
import ctypes as c
import json
import os
import shutil
import winreg as reg

from verify_dot_scheme import check
from cursor_sources import read_active

REGISTRY = r'Control Panel\Cursors'
ROLE_ORDER = ('Arrow','Help','AppStarting','Wait','Crosshair','IBeam','NWPen',
              'No','SizeNS','SizeWE','SizeNWSE','SizeNESW','SizeAll','UpArrow','Hand','Pin','Person')
ACTIVE_IDS = {'Arrow':32512,'IBeam':32513,'Wait':32514,'Crosshair':32515,'UpArrow':32516,
              'SizeNWSE':32642,'SizeNESW':32643,'SizeWE':32644,'SizeNS':32645,'SizeAll':32646,
              'No':32648,'Hand':32649,'AppStarting':32650,'Help':32651,'Pin':32671,'Person':32672,
              'NWPen':32631}
RW = reg.KEY_QUERY_VALUE | reg.KEY_SET_VALUE

user = c.WinDLL('user32',use_last_error=True)
gdi = c.WinDLL('gdi32',use_last_error=True)

def bind(dll, name, output, arguments):
    api = getattr(dll,name)
    api.restype = output
    api.argtypes = arguments
    return api

load_file = bind(user,'LoadCursorFromFileW',wt.HANDLE,[wt.LPCWSTR])
load_system = bind(user,'LoadCursorW',wt.HANDLE,[wt.HANDLE,c.c_void_p])
destroy = bind(user,'DestroyCursor',wt.BOOL,[wt.HANDLE])
set_system = bind(user,'SetSystemCursor',wt.BOOL,[wt.HANDLE,wt.DWORD])
reload_system = bind(user,'SystemParametersInfoW',wt.BOOL,[wt.UINT,wt.UINT,c.c_void_p,wt.UINT])
draw = bind(user,'DrawIconEx',wt.BOOL,[wt.HDC,c.c_int,c.c_int,wt.HANDLE,c.c_int,c.c_int,wt.UINT,wt.HANDLE,wt.UINT])
create_dc = bind(gdi,'CreateCompatibleDC',wt.HDC,[wt.HDC])
select_object = bind(gdi,'SelectObject',wt.HANDLE,[wt.HDC,wt.HANDLE])
delete_object = bind(gdi,'DeleteObject',wt.BOOL,[wt.HANDLE])
delete_dc = bind(gdi,'DeleteDC',wt.BOOL,[wt.HDC])

class BitmapInfoHeader(c.Structure):
    _fields_ = [('size',wt.DWORD),('width',wt.LONG),('height',wt.LONG),('planes',wt.WORD),
                ('bitcount',wt.WORD),('compression',wt.DWORD),('image_size',wt.DWORD),
                ('xppm',wt.LONG),('yppm',wt.LONG),('used',wt.DWORD),('important',wt.DWORD)]

create_dib = bind(gdi,'CreateDIBSection',wt.HANDLE,
                  [wt.HDC,c.POINTER(BitmapInfoHeader),wt.UINT,c.POINTER(c.c_void_p),wt.HANDLE,wt.DWORD])

def need(result,name):
    if not result:
        raise OSError(c.get_last_error(),name)
    return result

@contextmanager
def cursor_file(path):
    handle = need(load_file(str(path)),f'Windows could not read {path.name}')
    try:
        yield handle
    finally:
        destroy(handle)

def drawn(handle,step=0,size=32, background=245):
    dc = need(create_dc(None),'CreateCompatibleDC')
    pointer = c.c_void_p()
    header = BitmapInfoHeader(c.sizeof(BitmapInfoHeader),size,-size,1,32,0,0,0,0,0,0)
    bmp = None
    previous = None
    try:
        bmp = need(create_dib(dc,c.byref(header),0,c.byref(pointer),None,0),'CreateDIBSection')
        previous = need(select_object(dc,bmp),'SelectObject')
        c.memset(pointer,background,size*size*4)
        need(draw(dc,0,0,handle,size,size,step,None,3),f'DrawIconEx step {step}')
        return c.string_at(pointer,size*size*4)
    finally:
        if previous:
            select_object(dc,previous)
        if bmp:
            delete_object(bmp)
        delete_dc(dc)

def check_files(paths):
    animated_step = {'Arrow':42,'Wait':5,'AppStarting':5}
    for role,path in paths.items():
        with cursor_file(path) as handle:
            first = drawn(handle)
            assert first != bytes([245])*32*32*4, (role,'empty cursor')
            if role in animated_step:
                assert first != drawn(handle,animated_step[role]),(role,'Windows did not render another frame')
    print(f'Windows loaded and drew all {len(paths)} files and changing frames for Arrow, Wait and AppStarting.')

def query(key, name):
    try:
        value,kind = reg.QueryValueEx(key,name)
    except FileNotFoundError:
        return None
    return {'name':name,'kind':kind,'value':value}

def restore(key, name, prior):
    if prior is not None:
        reg.SetValueEx(key,name,0,prior['kind'],prior['value'])
    else:
        try:
            reg.DeleteValue(key,name)
        except FileNotFoundError:
            pass

def refresh():
    need(reload_system(0x57,0,None,0),'Reload system cursors')

def system_matches(paths):
    results = {}
    for role, resource_id in ACTIVE_IDS.items():
        system = load_system(None,resource_id)
        if not system:
            results[role] = 'unsupported'
            continue
        with cursor_file(paths[role]) as expected:
            results[role] = drawn(system) == drawn(expected)
    return results

def apply_person_if_needed(paths, matches):
    if matches['Person'] is True:
        return
    cursor = need(load_file(str(paths['Person'])),'Load Person cursor')
    if not set_system(cursor,ACTIVE_IDS['Person']):
        error = c.get_last_error()
        destroy(cursor)
        raise OSError(error,'Set Person cursor for this session')
    with cursor_file(paths['Person']) as expected:
        matches['Person'] = drawn(load_system(None,ACTIVE_IDS['Person'])) == drawn(expected)

def read_manifest(folder):
    manifest = json.loads((folder/'manifest.json').read_text(encoding='utf-8'))
    sources = {r:Path(p) for r,p in manifest['sources'].items()}
    paths = {r:folder/f for r,f in manifest['files'].items()}
    assert set(sources)==set(paths)==set(ROLE_ORDER)
    return manifest, sources, paths

def validate_release(manifest, sources, paths):
    if 'previous' in manifest:
        previous = {r:Path(p) for r,p in manifest['previous'].items()}
        if manifest.get('resize_arrows') == 'long-heads-text-stem':
            from verify_resize_arrows import check_resize_arrows
            check_resize_arrows(previous,paths)
        elif manifest.get('ibeam_width') == 'three-quarters':
            from verify_narrow_ibeam import check_narrow_ibeam
            check_narrow_ibeam(previous,paths)
        elif manifest.get('normal_dot_size') == 'match-ibeam':
            from verify_dot_normal_size import check_smaller_dot
            check_smaller_dot(previous,paths)
        else:
            from verify_dot_refinement import check_refinement
            check_refinement(sources,previous,paths)
        return previous
    check(sources,paths)
    return sources

def activate(staging):
    manifest, sources, paths = read_manifest(staging)
    name = manifest['scheme']
    expected_active = validate_release(manifest,sources,paths)
    check_files(paths)
    if read_active() != expected_active:
        raise RuntimeError('The active cursor scheme changed since this release was generated.')
    date = datetime.now().strftime('%Y%m%d-%H%M%S-%f')
    destination = Path(os.environ['LOCALAPPDATA'])/'Dot-Cursors'/'Releases'/date
    shutil.copytree(staging,destination)
    paths = {r:destination/f for r,f in manifest['files'].items()}
    assert not any(',' in str(p) for p in paths.values())
    export = destination/'previous-cursors.json'
    with reg.OpenKey(reg.HKEY_CURRENT_USER,REGISTRY,0,RW) as key:
        with reg.OpenKey(key,'Schemes',0,RW) as schemes:
            tracked = ('','Scheme Source',*ROLE_ORDER)
            original = {item:query(key,item) for item in tracked}
            before_scheme = query(schemes,name)
            export.write_text(json.dumps({'active':original,'scheme':before_scheme,'name':name},
                                         ensure_ascii=False,indent=2),encoding='utf-8')
            try:
                reg.SetValueEx(schemes,name,0,reg.REG_SZ,','.join(str(paths[role]) for role in ROLE_ORDER))
                for role in ROLE_ORDER:
                    reg.SetValueEx(key,role,0,reg.REG_SZ,str(paths[role]))
                reg.SetValueEx(key,'',0,reg.REG_SZ,name)
                reg.SetValueEx(key,'Scheme Source',0,reg.REG_DWORD,1)
                refresh()
                if read_active()!=paths:
                    raise RuntimeError('The active registry paths differ from the Dot release.')
                matches = system_matches(paths)
                apply_person_if_needed(paths,matches)
                if not all(value is True for value in matches.values()):
                    raise RuntimeError(f'System cursor pixel check failed: {matches}')
            except BaseException:
                restore(schemes,name,before_scheme)
                for item,prior in original.items():
                    restore(key,item,prior)
                refresh()
                raise
    verified = [role for role,value in matches.items() if value is True]
    skipped = {role:value for role,value in matches.items() if value is not True}
    print(f'Active scheme: {name}')
    print(f'Windows system pixel matches: {verified}. Other mappings: {skipped}')
    print(f'Destination: {destination}')
    print(f'Recovery snapshot: {export}')

def main():
    p = argparse.ArgumentParser()
    p.add_argument('action',choices=('preflight','install','verify-active'))
    p.add_argument('staging',type=Path,nargs='?')
    args = p.parse_args()
    if args.action=='verify-active':
        active = read_active()
        folder = active['Arrow'].parent
        manifest, sources, paths = read_manifest(folder)
        assert active == paths
        with reg.OpenKey(reg.HKEY_CURRENT_USER,REGISTRY) as key:
            assert key and reg.QueryValueEx(key,'')[0]==manifest['scheme']
            with reg.OpenKey(key,'Schemes') as schemes:
                assert reg.QueryValueEx(schemes,manifest['scheme'])[0] == ','.join(str(paths[r]) for r in ROLE_ORDER)
        validate_release(manifest,sources,active)
        result = system_matches(active)
        print(f'Active Windows scheme: {manifest["scheme"]}; raster comparisons: {result}')
        assert all(value is True for value in result.values())
        assert (folder/'previous-cursors.json').exists()
    elif args.staging is None:
        p.error('Specify the release directory.')
    elif args.action=='preflight':
        manifest, sources, paths = read_manifest(args.staging.resolve())
        validate_release(manifest,sources,paths)
        check_files(paths)
    else:
        activate(args.staging.resolve())

if __name__ == '__main__':
    main()
