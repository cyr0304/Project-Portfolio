import json,csv,datetime
from pathlib import Path
root=Path(__file__).parent
research=root/'sources'
def parse(path):
 d=json.loads(path.read_text(encoding='utf-8'))
 return {r.split(',')[0]:r.split(',') for r in d['data']['klines']}
qfq=parse(research/'eastmoney_qfq.json');raw=parse(research/'eastmoney.json')
qq=json.loads((research/'tencent.json').read_text(encoding='utf-8'))['data']['sh600487']['qfqday']
differences=[abs(float(r[2])-float(qfq[r[0]][2])) for r in qq if r[0] in qfq]
assert max(differences)<0.005
def point(r):
 return dict(open=float(r[1]),close=float(r[2]),high=float(r[3]),low=float(r[4]),volume=float(r[5]),amount=float(r[6]),change=float(r[8]),delta=float(r[9]),turnover=float(r[10]))
rows=[]
for date,r in qfq.items():
 if date<'2026-04-30':continue
 unadjusted=raw[date]
 # The newest session has no later corporate action; use the newer quote for both modes.
 if date=='2026-10-26':unadjusted=r
 adjusted=point(r);unadjusted=point(unadjusted)
 adjusted['change']=unadjusted['change'];adjusted['delta']=unadjusted['delta']
 rows.append(dict(date=date,qfq=adjusted,raw=unadjusted,partial=date=='2026-10-26'))
stamp=datetime.datetime.fromtimestamp((research/'eastmoney_qfq.json').stat().st_mtime,datetime.timezone(datetime.timedelta(hours=8))).strftime('%Y-%m-%d %H:%M:%S')
payload=dict(symbol='600487',name='亨通光电',start='2026-05-01',asOf=stamp,timeZone='Asia/Shanghai',source='东方财富日线接口',crossCheck='腾讯证券前复权日线；已收盘交易日收盘价差异小于0.005元',rows=rows)
(root/'dist'/'data.js').write_text('window.MARKET_DATA = '+json.dumps(payload,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf-8')
(root/'dist'/'data.json').write_text(json.dumps(payload,ensure_ascii=False,indent=2),encoding='utf-8')
with (root/'dist'/'hengtong-2026.csv').open('w',newline='',encoding='utf-8-sig') as f:
 w=csv.writer(f);w.writerow(['日期','开盘(前复权)','收盘或最新价(前复权)','最高(前复权)','最低(前复权)','日涨跌幅(%)','成交量(手)','成交额(元)','换手率(%)','数据状态'])
 for r in rows[1:]:
  p=r['qfq'];w.writerow([r['date'],p['open'],p['close'],p['high'],p['low'],p['change'],p['volume'],p['amount'],p['turnover'],'盘中' if r['partial'] else '收盘'])
print(json.dumps(dict(rows=len(rows)-1,asOf=stamp,base=rows[0]['qfq']['close'],latest=rows[-1]['qfq']['close'],maxCrossCheckDifference=max(differences)),ensure_ascii=False))
