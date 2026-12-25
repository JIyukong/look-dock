import unittest
from tools.backup_test import records,verify_fixture,check_refs,root


class IsolatedBackup(unittest.TestCase):
    def test_pages(self):
        data=[dict(_id=f'key{i:04}',value={'i':i}) for i in range(245)]
        def fetch(tool,collectionName,limit,offset,sort):
            self.assertEqual(collectionName,'sl2test_audit')
            self.assertEqual(sort,[{'key':'_id','direction':1}])
            return dict(total=len(data),data=data[offset:offset+limit])
        self.assertEqual(records('audit',fetch),data)
        for fault in ['short','duplicate','changed']:
            def bad(tool,**params):
                r=fetch(tool,**params)
                if params['offset']:
                    if fault=='short':r['data'].pop()
                    if fault=='duplicate':r['data'][0]=data[0]
                    if fault=='changed':r['total']+=1
                return r
            with self.assertRaises(RuntimeError):
                records('audit',bad)

    def test_media(self):
        prefix='cloud://example/sl2test/'
        files={'sl2test/WELOVER/a.png'}
        check_refs({'rows':[{'image':prefix+'WELOVER/a.png'}]},prefix,files)
        for ref in [prefix+'WELOVER/b.png','cloud://other/sl2test/WELOVER/a.png']:
            with self.assertRaises(RuntimeError):
                check_refs({'rows':[{'image':ref}]},prefix,files)

    def test_numbered_samples(self):
        for name in ['00123@1.png','00123@2.png','T207@1.png']:
            content=(root/'output/device-test/numbered'/name).read_bytes()
            verify_fixture('WELOVER',content)
            with self.assertRaises(RuntimeError):
                verify_fixture('APECTA',content)
            with self.assertRaises(RuntimeError):
                verify_fixture('WELOVER',content[:-1]+bytes([content[-1]^1]))
