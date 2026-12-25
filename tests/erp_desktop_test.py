"""Two input layouts, one validation path; never use an owner's documents."""
from datetime import datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
import os, shutil, contextlib, io
from unittest import TestCase
from openpyxl import load_workbook
from erp.daily import collect,convert,CN,EXPORTS,SOURCES,SourceError
from tests.daily_fixture import create

def mapping(brand,sku):
    return {'brand':brand,'revision':'test-revision','products':[{
        'sku':sku,'priceFen':12800,'variants':[
            {'id':sku+str(i)+s,'color':c,'size':s}
            for i,c in enumerate(('米白','米灰','深咖')) for s in 'SML']}]}

class DesktopImport(TestCase):
    def setUp(self):
        tmp=TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base=Path(tmp.name)
        self.auto=self.base/'auto'
        self.flat=self.base/'flat'
        self.flat.mkdir()
        self.now=datetime(2026,12,22,11,30,tzinfo=CN)
        self.mappings=[mapping('WELOVER','25195'),mapping('APECTA','A001')]
        with contextlib.redirect_stdout(io.StringIO()):
            create(self.auto,self.now)
        for label,name in zip(SOURCES,EXPORTS):
            shutil.copy2(next((self.auto/label).glob('*/*.xlsx')),self.flat/name)

    def test_equivalent(self):
        original={p:p.read_bytes() for p in self.flat.iterdir()}
        self.assertEqual(convert(self.auto,self.mappings,self.now),convert(self.flat,self.mappings,self.now))
        self.assertEqual(original,{p:p.read_bytes() for p in self.flat.iterdir()})

    def test_unstable_and_mixed(self):
        with self.assertRaises(SourceError):
            collect(self.flat,self.now+timedelta(days=1))
        lock=self.flat/('~$'+EXPORTS[0])
        lock.touch()
        with self.assertRaisesRegex(SourceError,'正在编辑'):
            collect(self.flat,self.now)
        lock.unlink()
        (self.flat/EXPORTS[0]).unlink()
        with self.assertRaisesRegex(SourceError,'缺少'):
            collect(self.flat,self.now)
        (self.flat/SOURCES[0]).mkdir()
        with self.assertRaisesRegex(SourceError,'分开'):
            collect(self.flat,self.now)

    def test_different_batches(self):
        file=self.flat/EXPORTS[0]
        stamp=file.stat().st_mtime
        book=load_workbook(file)
        book.active['D1']='库存'
        book.active['D2']=12345
        book.save(file)
        book.close()
        os.utime(file,(stamp,stamp))
        with self.assertRaisesRegex(SourceError,'数量不一致'):
            convert(self.flat,self.mappings,self.now)
