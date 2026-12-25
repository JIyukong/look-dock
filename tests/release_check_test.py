import unittest
import json
from tools.release_check import examine, initial_hold, INDEXES, TABLES


class Preflight(unittest.TestCase):
    def setUp(self):
        self.prefix='sl2_'
        self.public=False
        self.partial=False
        self.page_cut=False

    def read(self,tool,action,**kw):
        if tool=='queryEnv':
            if action=='usage':
                return dict(Credits=dict(total=100,used=1))
            return dict(EnvInfo=dict(EnvId='env',Status='NORMAL',RuntimeBackends={'nosql':True},Storages=[{'Bucket':'media'}]))
        if tool=='queryFunctions':
            return dict(data=dict(totalCount=2,functions=[
                dict(FunctionName=n,Status='Active',Namespace='env',Runtime='Nodejs20.19')
                for n in ['stallOperations','stallShowroom']]))
        if tool=='readNoSqlDatabaseStructure':
            if action=='listCollections':
                return dict(collections=[dict(TableName=self.prefix+t) for t in TABLES],
                            pager=dict(Total=len(TABLES)+int(self.page_cut)))
            keys=INDEXES[kw['collectionName'][4:]]
            return dict(indexes=[dict(Keys=[dict(Name=n,Direction=d) for n,d in keys],
                                      Unique=False,Sparse=self.partial)])
        self.assertEqual(tool,'queryPermissions')
        if kw['resourceType']=='function':
            return dict(data=dict(permissions=[dict(Permission='CUSTOM',SecurityRule=json.dumps({
                '*':{'invoke':"auth != null && auth.loginType != 'ANONYMOUS'"}}))]))
        if kw['resourceType']=='storage':
            return dict(data=dict(aclTag='PRIVATE'))
        return dict(data=dict(permissions=[dict(Resource=t,Permission='READONLY' if self.public else 'ADMINONLY')
                                          for t in kw['resourceIds']]))

    def check(self):
        return examine(self.read,'env','media',False)

    def test_distinguish_namespaces(self):
        self.assertEqual(self.check()['issues'],[])
        self.prefix='sl2test_'
        self.assertEqual(self.check()['collections'],0)
        self.assertTrue(self.check()['issues'])

    def test_permissions_indexes_and_incomplete_lists(self):
        self.public=True
        self.assertEqual(len(self.check()['issues']),12)
        self.public=False
        self.partial=True
        self.assertEqual(self.check()['indexes'],0)
        self.page_cut=True
        with self.assertRaises(ValueError):
            self.check()

    def test_initial_hold_requires_both_switches_and_empty_business_data(self):
        control=dict(paused=True,showroomPaused=True)
        counts={'sl2_'+t:int(t=='staff') for t in TABLES}
        config={'STALL_NAMESPACE':'sl2_'}
        def read(tool,**args):
            if tool=='readNoSqlDatabaseStructure':
                return dict(collections=[dict(TableName=k,Count=v) for k,v in counts.items()],pager=dict(Total=len(counts)))
            if tool=='readNoSqlDatabaseContent':
                self.assertEqual(args['query'],{'_id':'maintenance'})
                return dict(total=1,data=[dict(_id='maintenance',value=control)])
            self.assertEqual(tool,'queryFunctions')
            return dict(data=dict(triggers=[],functionDetail=dict(Namespace='e',Status='Active',Runtime='Nodejs20.19',
                MemorySize=256,Timeout=15,Environment=dict(Variables=[dict(Key=k,Value=v) for k,v in config.items()]))))
        def issues():
            return initial_hold(read,dict(env='e',variables={'STALL_NAMESPACE':'sl2_'}))
        self.assertFalse(issues())
        control['paused']=False
        self.assertTrue(issues())
        control['paused']=True
        control['showroomPaused']=1
        self.assertTrue(issues())
        control['showroomPaused']=True
        counts['sl2_staff']=2
        self.assertTrue(issues())
        counts['sl2_staff']=1
        counts['sl2_reports']=1
        self.assertTrue(issues())
        counts['sl2_reports']=0
        config['STALL_NAMESPACE']='sl2test_'
        self.assertEqual(len(issues()),2)
