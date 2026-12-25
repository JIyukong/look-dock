"""Local read-only RDS adapter. No writes, scheduling, or CloudBase credentials."""
import json
import ssl
import sys
from datetime import datetime, timedelta
from pathlib import Path
from contextlib import contextmanager
import pymysql
from dotenv import dotenv_values
from .bridge import CN, PRODUCT, SALES, STOCK, BRANDS, text, quantity
from .daily import SourceError, convert_rows

ROOT = Path(__file__).resolve().parents[1]
GOODS = 'ods_store_product'
INVENTORY = 'ods_store_current_inventory'
ORDERS = 'ods_store_order_details'
FIELDS = {GOODS: PRODUCT+('库存',), INVENTORY: STOCK+('当前日期','更新时间'), ORDERS: SALES}


class EncryptedConnection(pymysql.connections.Connection):
    def _request_authentication(self):
        if not self.ssl or not self.server_capabilities & pymysql.constants.CLIENT.SSL:
            raise SourceError('数据库未提供加密连接','SOURCE')
        return super()._request_authentication()


def context(host):
    # This RDS public endpoint has a "co" suffix. Its certificate names the same
    # instance's internal endpoint. Pin that exact DNS name before authentication.
    suffix='co.mysql.rds.aliyuncs.com'
    if not host.startswith('rm-') or not host.endswith(suffix):
        raise SourceError('请重新核对实例与证书名称','SOURCE')
    name=host[:-len(suffix)]+'.mysql.rds.aliyuncs.com'
    ctx=ssl.create_default_context(cafile=str(ROOT/'erp/private/ApsaraDB-CA-Chain.pem'))
    # Older Alibaba CA certificates omit the critical flag on Basic Constraints.
    ctx.verify_flags &= ~ssl.VERIFY_X509_STRICT
    wrap=ctx.wrap_socket
    def verified(sock,**kwargs):
        kwargs['server_hostname']=name
        return wrap(sock,**kwargs)
    ctx.wrap_socket=verified
    return ctx


@contextmanager
def reader():
    cfg=dotenv_values(ROOT/'.env',interpolate=False)
    host=cfg['ERP_DB_HOST']
    expected=ROOT/'erp/private/expected-database.txt'
    if not expected.is_file() or not cfg['ERP_DB_DATABASE'] or cfg['ERP_DB_DATABASE']!=expected.read_text(encoding='utf8').strip():
        raise SourceError('库名与预期不符','SOURCE')
    db=EncryptedConnection(host=host,port=int(cfg['ERP_DB_PORT']),database=cfg['ERP_DB_DATABASE'],
        user=cfg['ERP_DB_USERNAME'],password=cfg['ERP_DB_PASSWORD'],charset='utf8mb4',
        ssl=context(host),cursorclass=pymysql.cursors.DictCursor,connect_timeout=8,
        read_timeout=35,write_timeout=8,autocommit=False)
    try:
        with db.cursor() as cur:
            cur.execute("SET SESSION time_zone = '+08:00'")
            cur.execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            cur.execute("START TRANSACTION WITH CONSISTENT SNAPSHOT, READ ONLY")
            yield cur
    finally:
        try:
            db.rollback()
        finally:
            db.close()


def catalog_counts(cur):
    cur.execute("""SELECT UPPER(TRIM(品牌)) AS brand, COUNT(*) AS styles,
                  COUNT(CASE WHEN 批发价 IS NULL OR 批发价<=0 THEN 1 END) AS invalid_prices
                  FROM ods_store_product WHERE UPPER(TRIM(品牌)) IN (%s,%s)
                  GROUP BY UPPER(TRIM(品牌)) ORDER BY brand""",BRANDS)
    return list(cur.fetchall())


def inspect(cur,now):
    for table,fields in FIELDS.items():
        cur.execute(f'SHOW COLUMNS FROM `{table}`')
        if set(fields)-{r['Field'] for r in cur.fetchall()}:
            raise SourceError(table+' 缺少必需字段','SOURCE')
    result={}
    for table,extra in [(GOODS,'MAX(更新时间) AS latest'),(INVENTORY,
            'MIN(当前日期) AS earliest, MAX(当前日期) AS latest, MAX(更新时间) AS stamp, COUNT(当前日期) AS dated'),
            (ORDERS,'MAX(日期) AS latest')]:
        sql=f'SELECT COUNT(*) AS n,{extra} FROM `{table}`'
        if table==INVENTORY:
            # Historical days are retained. Keep null/future dates visible to validate().
            cur.execute(sql+' WHERE 当前日期 >= %s OR 当前日期 IS NULL',(now.date(),))
        else:
            cur.execute(sql)
        result[table]=cur.fetchone()
    return result


def validate(info,now):
    stock=info[INVENTORY]
    if not stock['n']:
        raise SourceError('当前库存为空，等待采集完成','STOCK')
    if not info[GOODS]['n']:
        raise SourceError('款号表为空','PRODUCTS')
    if not info[ORDERS]['n']:
        raise SourceError('销售表为空','SALES')
    if stock['dated']!=stock['n'] or stock['earliest']!=now.date() or stock['latest']!=now.date():
        raise SourceError('库存日期缺失、混批或非当天')
    stamp=stock['stamp']
    if not stamp or not timedelta(0)<=now-stamp.replace(tzinfo=CN)<=timedelta(hours=12):
        raise SourceError('库存更新时间过期或异常')
    last=info[ORDERS]['latest']
    if not last or not now.date()-timedelta(days=1)<=last<=now.date():
        raise SourceError('销售日期未更新或异常','PERIOD')
    return stamp.replace(tzinfo=CN)


def active_goods(rows,mappings):
    wanted={}
    for mapping in mappings:
        for product in mapping['products']:
            sku=product['sku']
            if not sku or sku in wanted:
                raise SourceError('展厅对照表款号为空或重复','PRODUCTS')
            wanted[sku]=mapping['brand']
    found={}
    for row in rows:
        sku=text(row['款号'])
        if sku not in wanted:
            continue
        if sku in found:
            raise SourceError('在售款号重复，请核对商品档案','PRODUCTS')
        if text(row['品牌']).upper()!=wanted[sku]:
            raise SourceError('在售款号品牌与商品档案不符','PRODUCTS')
        try:
            valid=quantity(row['批发价'],100)>0
        except ValueError:
            valid=False
        if not valid:
            raise SourceError('在售款批发价缺失或无效，请核对商品档案','PRODUCTS')
        found[sku]=row
    if not wanted or wanted.keys()!=found.keys():
        raise SourceError('商品档案缺少在售款号，请核对前导零与大小写','PRODUCTS')
    return found


def preview(cur,info,mappings,now):
    stamp=validate(info,now)
    def read(table):
        cols=','.join(f'`{k}`' for k in FIELDS[table])
        sql=f'SELECT {cols} FROM `{table}`'
        if table==ORDERS:
            cur.execute(sql+' WHERE 日期 >= %s',(now.date()-timedelta(days=7),))
        elif table==INVENTORY:
            cur.execute(sql+' WHERE 当前日期 = %s',(now.date(),))
        else:
            cur.execute(sql)
        return list(cur.fetchall())
    goods=active_goods(read(GOODS),mappings)
    stock=[r for r in read(INVENTORY) if text(r['款号']) in goods]
    # Keep all sales dates for coverage checks, even days with no active SKU sales.
    result=convert_rows(list(goods.values()),read(ORDERS),stock,mappings,stamp,now)
    # Unordered SQL reads of the same snapshot must produce an identical retry.
    for output in result['outputs']:
        output['snapshot']['stock'].sort(key=lambda row:row['id'])
    return result


def main():
    now=datetime.now(CN)
    try:
        with reader() as cur:
            info=inspect(cur,now)
            if sys.argv[1:]==['--preview']:
                result=preview(cur,info,json.load(sys.stdin),now)
            else:
                result={'tables':info,'mode':'只读核对','catalog':catalog_counts(cur)}
                try:
                    validate(info,now)
                    result['status']='可试算，尚未核对双品牌规格及采集完整性'
                except SourceError as exc:
                    result['status']=str(exc)
        print(json.dumps(result,ensure_ascii=False,default=str))
    except Exception as exc:
        safe=isinstance(exc,SourceError)
        print(json.dumps({'error':str(exc) if safe else '数据库连接、证书或数据校验失败',
                          'code':exc.code if safe else 'SOURCE'},ensure_ascii=False))
        return 1


if __name__=='__main__':
    sys.exit(main())
