"""Recover the two input folders and ERP mappings offline from sealed WeChat packs."""
import hashlib
import json
import re
import sys
import tempfile
from pathlib import Path
from zipfile import ZipFile, ZIP_STORED

PRIVATE = Path(__file__).resolve().parents[1] / 'erp/private'
BRANDS = ('WELOVER', 'APECTA')
IMAGE = re.compile(r'[A-Za-z0-9_-]{1,40}@[1-9][0-9]?\.(?:png|jpg|webp)')
INDEX = '录款恢复清单.json'


def require(ok):
    if not ok:
        raise ValueError('录款备份不完整或内容不符，停止恢复')


def digest(file):
    with file.open('rb') as stream:
        return hashlib.file_digest(stream, 'sha256').hexdigest()


def private(folder):
    folder = folder.resolve(strict=True)
    require(folder.is_dir() and folder.is_relative_to(PRIVATE.resolve(strict=True)))
    return folder


def read_file(path, limit):
    require(path.is_file() and path.resolve() == path and 0 < path.stat().st_size <= limit)
    return path.read_bytes()


def scan(folder, manifest, output=None):
    require(set(manifest) == set(BRANDS))
    expected = set()
    totals = {}
    for brand, config in manifest.items():
        mapping = config['mapping'].encode('utf8')
        mapped = json.loads(mapping)
        require(mapped['brand'] == brand)
        products = [row['sku'] for row in mapped['products']]
        require(products and len(set(products)) == len(products))
        if output:
            (output / (brand+'-mapping.json')).write_bytes(mapping)
        images, rows, owners = {}, [], {}
        header = None
        batches = config['batches']
        require(0 < len(batches) <= 99)
        for i, batch in enumerate(batches, 1):
            group = f'{i:02}'
            text = batch['text']
            head, *lines = text.removeprefix('\ufeff').splitlines()
            require(head and header in (None, head) and lines and all(lines))
            header = head
            rows.extend(lines)
            for line in lines:
                sku = line.split('\t')[0]
                require(owners.setdefault(sku, group) == group)
            for name, sha in batch['images'].items():
                require(IMAGE.fullmatch(name) and name not in images)
                require(owners.get(name.split('@')[0]) == group)
                images[name] = group, sha
            if output:
                dest = output / brand / group
                (dest / '原图').mkdir(parents=True)
                (dest / '录款.txt').write_bytes(text.encode('utf8'))
        require(set(products) == set(owners) == {name.split('@')[0] for name in images})
        totals[brand] = len(products), len(images)
        packed = []
        require(0 < len(config['packs']) <= 99)
        for i, sha in enumerate(config['packs'], 1):
            path = folder / f'{brand}-{i:02}.zip'
            expected.add(path.name)
            require(path.is_file() and path.resolve() == path and path.stat().st_size <= 80*1024**2 and digest(path) == sha)
            with ZipFile(path) as z:
                entries = z.infolist()
                require(2 <= len(entries) <= 101 and entries[0].filename == 'stalllook.json')
                require(all(e.compress_type == ZIP_STORED and 0 < e.file_size <= 12*1024**2 for e in entries))
                require(entries[0].file_size <= 65536)
                meta = json.loads(z.read(entries[0]))
                require(meta['format'] == 'StallLook/1' and meta['test'] is False and meta['brand'] == brand)
                require(meta['count'] == len(entries)-1)
                head, *lines = meta['rows'].splitlines()
                require(head == header and {x.split('\t')[0] for x in lines} ==
                        {e.filename.split('@')[0] for e in entries[1:]})
                packed.extend(lines)
                for e in entries[1:]:
                    require(e.filename in images)
                    group, image_hash = images.pop(e.filename)
                    raw = z.read(e)
                    require(hashlib.sha256(raw).hexdigest() == image_hash)
                    if output:
                        with (output / brand / group / '原图' / e.filename).open('xb') as out:
                            out.write(raw)
        require(not images and packed == rows)
    require(expected == {p.name for p in folder.glob('*.zip')})
    return totals


def seal(folder):
    folder = private(folder)
    src = private(folder.parent)
    require(not (folder / INDEX).exists())
    data = {}
    for brand in BRANDS:
        require((src / brand).resolve() == src / brand)
        groups = []
        for i, d in enumerate(sorted((src / brand).iterdir()), 1):
            require(d.name == f'{i:02}' and (d / '原图').resolve() == d / '原图')
            images = {}
            for p in (d / '原图').iterdir():
                require(IMAGE.fullmatch(p.name) and not p.is_symlink())
                images[p.name] = digest(p)
            groups.append(dict(images=images, text=read_file(d/'录款.txt', 1024**2).decode('utf8')))
        packs = sorted(folder.glob(brand+'-*.zip'))
        require(all(p.resolve() == p and p.is_file() for p in packs))
        data[brand] = dict(mapping=read_file(src/(brand+'-mapping.json'), 1024**2).decode('utf8'),
                           batches=groups, packs=[digest(p) for p in packs])
    totals = scan(folder, data)
    encoded = json.dumps(data, ensure_ascii=False, indent=2).encode('utf8')
    require(len(encoded) <= 8*1024**2)
    with (folder / INDEX).open('xb') as out:
        out.write(encoded)
    return totals, digest(folder / INDEX)


def restore(folder, sha):
    folder = private(folder)
    raw = read_file(folder / INDEX, 8*1024**2)
    require(hashlib.sha256(raw).hexdigest() == sha)
    data = json.loads(raw)
    totals = scan(folder, data)
    out = Path(tempfile.mkdtemp(prefix='录款恢复-', dir=PRIVATE))
    scan(folder, data, out)
    (out / '恢复完成.txt').write_text(sha, encoding='ascii')
    return totals, out.name


if __name__ == '__main__':
    if len(sys.argv) == 3 and sys.argv[1] == 'seal':
        print(seal(Path(sys.argv[2])))
    elif len(sys.argv) == 4 and sys.argv[1] == 'restore':
        print(restore(Path(sys.argv[2]), sys.argv[3]))
    else:
        raise SystemExit('seal <录款包目录> 或 restore <录款包目录> <清单摘要>')
