"""Build a standalone, offline historical reference. No game runtime imports."""
import csv, io, json, pathlib, urllib.request
root = pathlib.Path(__file__).resolve().parents[1]
records = []
for publisher in ['Marvel','DC']:
    filename=publisher.lower()+'-wikia-data.csv'
    path=root/'.context'/'tmp'/'reference'/filename
    raw=path.read_bytes() if path.exists() else urllib.request.urlopen(
        'https://raw.githubusercontent.com/fivethirtyeight/data/master/comic-characters/'+filename,timeout=30).read()
    for row in csv.DictReader(io.StringIO(raw.decode('utf8'))):
        if row['name']=='GenderTest': continue
        name=row['name'].replace(r'\"','"').strip()
        year=row.get('Year') or row.get('YEAR') or ''
        records.append([publisher,name,year,int(row['APPEARANCES'] or 0),int(row['page_id'])])
records.sort(key=lambda r:-r[3])
html=(root/'scripts'/'reference.html').read_text()
data=json.dumps(records,separators=(',',':')).replace('<',r'\u003c')
(root/'docs'/'characters.html').write_text(html.replace('/*DATA*/[]',data))
print(len(records),'records')
