import unittest
from tools.owner_relock import close

class Fake:
    def __init__(self):
        self.control=dict(tag='owner-review-1798104392386',paused=False,showroomPaused=True,desktopRelease='rc-test')
        self.writes=[]
    def initialize(self):
        return dict(auth_status='READY',current_env_id='env')
    def call(self,i,method,**kw):
        assert kw['collectionName']=='sl2_staff'
        if method=='readNoSqlDatabaseContent':
            return dict(data=[dict(value=self.control.copy())])
        assert method=='writeNoSqlDatabaseContent' and not kw['upsert'] and not kw['isMulti']
        key=kw['query']['_id']
        self.writes.append(key)
        if key=='maintenance':
            assert kw['query']['value.tag']==self.control['tag']
            self.control['paused']=kw['update']['$set']['value.paused']
        else:
            assert self.control['paused'] and kw['update']['$set']['value.expires']==0
        return dict(success=True)

class RelockTest(unittest.TestCase):
    def test_guards_and_order(self):
        c=Fake()
        tag=c.control['tag']
        self.assertFalse(close(c,'env','owner-review-1798104392387'))
        with self.assertRaises(ValueError):
            close(c,'other',tag)
        self.assertFalse(c.writes)
        self.assertTrue(close(c,'env',tag))
        self.assertEqual(c.writes,['maintenance','desktopPending','desktop'])
