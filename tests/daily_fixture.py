"""Synthetic Excel files with the same folders, headers and date conventions as StallBrain."""
from datetime import datetime, timedelta
from pathlib import Path
import sys
import os
from openpyxl import Workbook
from erp.bridge import CN, PRODUCT, SALES, STOCK

def create(path,now):
    source=now-timedelta(minutes=5)
    products=[]
    sales=[['25195',(source.date()-timedelta(days=i)).isoformat(),'销售',0,1,1,'WELOVER']
           for i in range(1,7)]
    inventory=[]
    for brand,sku in [('WELOVER','25195'),('APECTA','A001')]:
        for code in [sku]+[brand[0]+str(i) for i in range(3)]:
            products.append([code,brand,128])
            sales.append([code,source.date().isoformat(),'销售',8,10,2,brand])
            sales.append([code,(source.date()-timedelta(days=7)).isoformat(),'销售',11,11,0,brand])
            if code==sku:
                for color in ['米白','米灰','深咖']:
                    for size in 'SML':
                        on_hand=0 if color=='深咖' else 8
                        inventory.append([brand,code,brand,color,size,on_hand,6,20,on_hand+14])
            else:
                inventory.append([brand,code,brand,'白色','均码',10,0,0,10])
    for label,columns,rows in [('商品款号',PRODUCT,products),('销售明细',SALES,sales),('当前库存',STOCK,inventory)]:
        folder=path/label/source.date().isoformat()
        folder.mkdir(parents=True,exist_ok=True)
        target=folder/(label+'_'+source.strftime('%H%M%S')+'.xlsx')
        wb=Workbook()
        wb.active.append(columns)
        for row in rows:
            wb.active.append(row)
        wb.save(target)
        os.utime(target,(source.timestamp(),source.timestamp()))
    print(source.date().isoformat())

if __name__=='__main__':
    create(Path(sys.argv[1]),datetime.fromisoformat(sys.argv[2]).astimezone(CN))
