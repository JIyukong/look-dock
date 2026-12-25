"""Simulate the three source tables in SQLite memory. Never opens a network connection."""
import json
import sqlite3
import sys
from datetime import datetime
from erp.rds import CN, GOODS, INVENTORY, ORDERS, FIELDS, inspect, preview


class Reader:
    def __init__(self,db):
        self.db=db

    def execute(self,sql,args=()):
        if sql.startswith('SHOW COLUMNS'):
            table=sql.split('`')[1]
            self.rows=[{'Field':r[1]} for r in self.db.execute(f'PRAGMA table_info({table})')]
        else:
            assert sql.startswith('SELECT ')
            params=tuple(v.isoformat() if hasattr(v,'isoformat') else v for v in args)
            self.rows=[dict(row) for row in self.db.execute(sql.replace('%s','?'),params)]

    def fetchall(self):
        return self.rows

    def fetchone(self):
        row=self.rows[0]
        for field in ('earliest','latest','stamp'):
            if row.get(field):
                date=datetime.fromisoformat(row[field])
                row[field]=date.date() if len(row[field])==10 else date
        return row


def run(mappings,at):
    now=datetime.fromtimestamp(at/1000,CN)
    stamp=now.replace(tzinfo=None).isoformat(' ')
    date=now.date().isoformat()
    db=sqlite3.connect(':memory:')
    db.row_factory=sqlite3.Row
    cur=Reader(db)
    try:
        for table,fields in FIELDS.items():
            cols=fields+(() if table==INVENTORY else ('更新时间',))
            db.execute(f'CREATE TABLE {table} ({",".join(cols)})')
        for i,mapping in enumerate(mappings):
            brand=mapping['brand']
            for j,p in enumerate(mapping['products']):
                sku=p['sku']
                db.execute(f'INSERT INTO {GOODS} VALUES(?,?,?,?,?)',
                           (sku,brand,p['priceFen']/100,5*len(p['variants']),stamp))
                for v in p['variants']:
                    pending=3 if i==0 else 1
                    db.execute(f'INSERT INTO {INVENTORY} VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                               (brand,sku,brand,v['color'],v['size'],5,pending,20,25-pending,date,stamp))
                sent=8 if i==j else 2
                db.execute(f'INSERT INTO {ORDERS} VALUES(?,?,?,?,?,?,?,?)',
                           (sku,date,'销售',sent,10,10-sent,brand,stamp))
        # The ERP replaces only today's inventory and retains earlier snapshots.
        db.execute(f"""INSERT INTO {INVENTORY}
            SELECT 仓库,款号,品牌,颜色,尺码,999,0,0,999,date(当前日期,'-1 day'),更新时间
            FROM {INVENTORY}""")
        db.execute('PRAGMA query_only=ON')
        info=inspect(cur,now)
        first=preview(cur,info,mappings,now)
        db.execute('PRAGMA reverse_unordered_selects=ON')
        return [first,preview(cur,info,mappings,now)]
    finally:
        db.close()


if __name__=='__main__':
    print(json.dumps(run(**json.load(sys.stdin))))
