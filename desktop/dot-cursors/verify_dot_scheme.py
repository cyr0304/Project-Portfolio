from pathlib import Path
import argparse
import json
import struct
from cursor_sources import riff_chunks, read_active, load_cursor, load_dot
from dot_review import create_pair, small_mascot_template
from dot_signature_review import create_version, mark

def inspect(path):
    data = path.read_bytes()
    assert data[:4] == b'RIFF' and data[8:12] == b'ACON'
    assert struct.unpack_from('<I',data,4)[0] == len(data)-8
    meta = {}
    icons = []
    for key,body in riff_chunks(data[12:]):
        if key == b'LIST' and body[:4] == b'fram':
            icons = [d for tag,d in riff_chunks(body[4:]) if tag == b'icon']
        else:
            meta[key] = body
    count,steps = struct.unpack_from('<II',meta[b'anih'],4)
    assert len(icons) == count and steps >= count
    return meta, icons

def check(sources, targets):
    originals = {k:load_cursor(inspect(path)[1][0],32)[0] for k,path in sources.items()}
    avatar = load_dot()['Dot-Avatar']
    avatar = avatar.crop(avatar.getbbox())
    preview_base, white = create_pair('Arrow',originals['Arrow'],avatar,small_mascot_template(originals))
    expected = create_version(preview_base,white,mark(1))
    animated = set()
    frame_count = 0
    assert set(sources) == set(targets) and len(targets) == 17
    for key, target in targets.items():
        old_meta, old_icons = inspect(sources[key])
        meta, icons = inspect(target)
        assert old_meta == meta
        assert len(icons)==len(old_icons)
        if key == 'Arrow':
            assert expected.tobytes() == load_cursor(icons[0],32)[0].tobytes(), 'Expected approved B beret at 32px'
        for i,(icon,old_icon) in enumerate(zip(icons,old_icons)):
            count, = struct.unpack_from('<H',icon,4)
            assert count==3 and icon[:54] == old_icon[:54], (key,i,'cursor directory')
            for size in (32,48,64):
                image,hotspot = load_cursor(icon,size)
                old, old_hotspot = load_cursor(old_icon,size)
                assert hotspot==old_hotspot, (key,i,size,'hotspot')
                assert image.tobytes()!=old.tobytes(), (key,i,size,'pixels unchanged')
                assert image.getbbox() and any(p[:3]==(189,72,120) and p[3]>125 for p in image.get_flattened_data()), (key,i,size,'berry ink missing')
        distinct = len(set(icons))
        if distinct > 1:
            animated.add(key)
        frame_count += len(icons)
    assert animated == {'Arrow','Hand','Wait','AppStarting'}, animated
    print(f'Validated B exactly at 32 px, 17 roles, {frame_count} frames x 3 sizes, original ANI timing and hotspots.')

def main():
    parser = argparse.ArgumentParser()
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--current', action='store_true')
    group.add_argument('--release',type=Path)
    args = parser.parse_args()
    if args.current:
        sources = read_active()
        targets = sources
    else:
        manifest=json.loads((args.release/'manifest.json').read_text(encoding='utf-8'))
        sources={key:Path(path) for key,path in manifest['sources'].items()}
        targets={key:args.release/filename for key,filename in manifest['files'].items()}
    check(sources,targets)

if __name__ == '__main__':
    main()
