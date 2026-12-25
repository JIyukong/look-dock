import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from tools import recover_materials as recovery
from tools.pack_materials import pack


class MaterialRecovery(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name).resolve()
        private = patch.object(recovery, 'PRIVATE', root)
        private.start()
        self.addCleanup(private.stop)
        self.root = root
        self.directory = root / 'input' / 'packs'
        self.directory.mkdir(parents=True)
        self.expected = {}
        for n, brand in enumerate(recovery.BRANDS):
            sku = '0012' + str(n)
            batch = self.directory.parent / brand / '01'
            (batch / '原图').mkdir(parents=True)
            photo = batch / '原图' / (sku+'@1.png')
            photo.write_bytes(b'test'+bytes([n]))
            rows = ['款号\t颜色', sku+'\t蓝']
            (batch / '录款.txt').write_bytes(('\r\n'.join(rows)+'\r\n').encode('utf-8-sig'))
            mapping = {'brand':brand, 'products':[{'sku':sku}]}
            (self.directory.parent / (brand+'-mapping.json')).write_text(json.dumps(mapping),'utf8')
            pack(self.directory / (brand+'-01.zip'),brand,rows,[photo])
        self.expected = {p.relative_to(self.directory.parent):p.read_bytes()
                         for p in self.directory.parent.rglob('*') if p.is_file() and p.parent != self.directory}
        _, self.sha = recovery.seal(self.directory)
        # Leave the recovery bundle with no sibling inputs.
        self.directory = self.directory.rename(root/'standalone')

    def test_standalone(self):
        outputs = []
        for _ in range(2):
            counts, name = recovery.restore(self.directory,self.sha)
            self.assertEqual(counts, {b:(1,1) for b in recovery.BRANDS})
            outputs.append(name)
            for f, raw in self.expected.items():
                self.assertEqual((self.root / name / f).read_bytes(),raw)
            self.assertEqual((self.root / name / '恢复完成.txt').read_text(),self.sha)
        self.assertNotEqual(*outputs)

    def reject(self):
        with self.assertRaises(ValueError):
            recovery.restore(self.directory,self.sha)
        self.assertEqual(list(self.root.glob('录款恢复-*')),[])

    def test_missing(self):
        (self.directory / 'WELOVER-01.zip').rename(self.root/'missing.zip')
        self.reject()

    def test_corruption(self):
        f = self.directory / 'APECTA-01.zip'
        f.write_bytes(f.read_bytes()[:-1])
        self.reject()

    def test_extra(self):
        (self.directory / 'unexpected.zip').write_bytes(b'extra')
        self.reject()

    def test_changed_index(self):
        with (self.directory / recovery.INDEX).open('ab') as f:
            f.write(b' ')
        self.reject()

    def test_invalid_filename(self):
        f = self.directory / recovery.INDEX
        meta = json.loads(f.read_bytes())
        meta['WELOVER']['batches'][0]['images'] = {'../00120@1.png':'unknown'}
        f.write_text(json.dumps(meta),'utf8')
        self.sha = recovery.digest(f)
        self.reject()
