"""Create uncompressed, flat ZIPs for the WeChat importer. Never uploads."""
import json
import re
import sys
import tempfile
from pathlib import Path
from zipfile import ZIP_STORED, ZipFile

ROOT=Path(__file__).resolve().parents[1]
LIMIT=80*1024*1024


def pack(target,brand,lines,images,test=False):
    manifest=dict(format='StallLook/1',brand=brand,test=test,rows='\n'.join(lines),count=len(images))
    data=json.dumps(manifest,ensure_ascii=True,separators=(',',':')).encode('ascii')
    if len(data)>65536 or not 1<=len(images)<=100:
        raise ValueError('录款包超出容量')
    with ZipFile(target,'x',compression=ZIP_STORED,allowZip64=False) as out:
        out.writestr('stalllook.json',data)
        for file in images:
            if not re.fullmatch(r'[A-Za-z0-9_-]{1,40}@[1-9]\d?\.(?:jpg|png|webp)',file.name):
                raise ValueError('图片文件名与模板不符')
            if file.is_symlink() or not 0<file.stat().st_size<=12*1024*1024:
                raise ValueError('图片无法打包')
            out.write(file,file.name)
    with ZipFile(target) as check:
        if check.testzip() or target.stat().st_size>LIMIT:
            raise ValueError('录款包校验失败')


def generate(folder):
    if not folder.is_relative_to((ROOT/'erp/private').resolve()):
        raise ValueError('请在私有录款目录内生成')
    target=Path(tempfile.mkdtemp(prefix='微信录款包-',dir=folder))
    for brand in ('WELOVER','APECTA'):
        total=number=0
        for batch in sorted((folder/brand).iterdir()):
            if not batch.is_dir() or not batch.name.isdecimal():
                continue
            header,*lines=(batch/'录款.txt').read_text('utf-8-sig').splitlines()
            by_sku={}
            for line in lines:
                by_sku.setdefault(line.split('\t')[0],[]).append(line)
            photos=[p for p in (batch/'原图').iterdir() if p.is_file()]
            if {p.name.split('@')[0] for p in photos}!=set(by_sku):
                raise ValueError('图片与款号清单不一致')
            rows,files,size=[header],[],0
            for sku,values in by_sku.items():
                group=sorted((p for p in photos if p.name.split('@')[0]==sku),
                             key=lambda p:int(p.stem.split('@')[1]))
                amount=sum(f.stat().st_size for f in group)
                if files and (size+amount>LIMIT-1024*1024 or len(files)+len(group)>100):
                    number+=1
                    pack(target/f'{brand}-{number:02}.zip',brand,rows,files)
                    rows,files,size=[header],[],0
                rows.extend(values)
                files.extend(group)
                size+=amount
                total+=len(group)
            if files:
                number+=1
                pack(target/f'{brand}-{number:02}.zip',brand,rows,files)
        print(brand,number,total)
    print(target.name)


if __name__=='__main__':
    if sys.argv[1:] == ['--sample']:
        base=ROOT/'output/device-test'
        sample=Path(tempfile.mkdtemp(dir=base,prefix='sample-'))/'StallLook-test.zip'
        pack(sample,'WELOVER',(base/'测试录款.txt').read_text('utf-8-sig').splitlines(),
             sorted((base/'numbered').glob('*.png')),True)
        print(sample.relative_to(ROOT))
    else:
        generate(Path(sys.argv[1]).resolve())
