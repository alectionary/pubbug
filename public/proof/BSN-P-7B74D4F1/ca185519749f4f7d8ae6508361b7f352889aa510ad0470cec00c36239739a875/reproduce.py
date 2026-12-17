from pathlib import Path
from decimal import Decimal
import hashlib,json,zipfile,xml.etree.ElementTree as ET
import sys
xlsx=Path(sys.argv[1])
if hashlib.sha256(xlsx.read_bytes()).hexdigest()!='14233c07b3e4cb43894abcf278c65d261d1bd06e05326cf6830b35dd475fbc62':
 raise SystemExit("Workbook differs from the reviewed file")
with zipfile.ZipFile(xlsx) as z:
 sheets=ET.fromstring(z.read('xl/workbook.xml'))
 rid=next(s for s in sheets.iterfind('.//{*}sheet') if s.get('name')=='Supplementary Figure 21').get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
 target=next(s for s in ET.fromstring(z.read('xl/_rels/workbook.xml.rels')) if s.get('Id')==rid).get('Target')
 sheet=ET.fromstring(z.read('xl/'+target if not target.startswith('/') else target[1:]))
 strings=[''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml'))]
 cells={c.get('r'):c for c in sheet.iterfind('.//{*}c')}
 def read(coord):
  c=cells[coord]
  assert c.find('{*}f') is None
  value=c.findtext('{*}v')
  return strings[int(value)] if c.get('t')=='s' else Decimal(value)
 rows=range(4,2355)
 assert all(read(f'B{i}').quantize(Decimal('0.01'))==Decimal(3)+Decimal('0.02')*(i-4) for i in rows)
 assert not [r for r in sheet.findall('.//{*}row') if r.get('hidden')=='1' and 4<=int(r.get('r'))<=2354]
 assert not [r for r in sheet.findall('.//{*}col') if r.get('hidden')=='1' and int(r.get('min'))<=8 and int(r.get('max'))>=2]
 assert all(read(f'C{i}')!=read(f'E{i+1}') for i in range(4,2354))
 changed=[read(f'E{i}') for i in rows]
 changed[0]+=Decimal('0.00001')
 assert sum(read(f'C{i}')==x for i,x in zip(rows,changed))==2350
 results={}
 for col in 'CDEFGH':
  delta=[read(f'{col}{i}')-read(f'C{i}') for i in rows]
  results[col]={'label':read(col+'3'),'exact':delta.count(0),'first_max_row':4+list(map(abs,delta)).index(max(map(abs,delta))),'max_absolute_difference':str(max(map(abs,delta)))}
 assert results['E']['exact']==2351
 assert len({read(f'C{i}') for i in rows})==2351
 print(json.dumps(results,indent=2))
 print("Matches after shifting one row",sum(read(f"C{i}")==read(f"E{i+1}") for i in range(4,2354)))
