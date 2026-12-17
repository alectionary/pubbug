from pathlib import Path
from decimal import Decimal
import hashlib,json,zipfile,xml.etree.ElementTree as ET
import sys
xlsx=Path(sys.argv[1])
if hashlib.sha256(xlsx.read_bytes()).hexdigest()!='9e896af5d6d42ca798304054ebb0833822c8ed80fa3aa8f7f9f76174b2b5aade':
 raise SystemExit("Workbook differs from the reviewed file")
with zipfile.ZipFile(xlsx) as z:
 sheets=ET.fromstring(z.read('xl/workbook.xml'))
 rid=next(s for s in sheets.iterfind('.//{*}sheet') if s.get('name')=='Fig S7a').get('{http://schemas.openxmlformats.org/officeDocument/2006/relationships}id')
 target=next(s for s in ET.fromstring(z.read('xl/_rels/workbook.xml.rels')) if s.get('Id')==rid).get('Target')
 sheet=ET.fromstring(z.read('xl/'+target if not target.startswith('/') else target[1:]))
 strings=[''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml'))]
 cells={c.get('r'):c for c in sheet.iterfind('.//{*}c')}
 def read(coord):
  c=cells[coord]
  assert c.find('{*}f') is None
  value=c.findtext('{*}v')
  return strings[int(value)] if c.get('t')=='s' else Decimal(value)

 rows=range(3,324)
 assert not [r for r in sheet.findall('.//{*}row') if r.get('hidden')=='1' and 3<=int(r.get('r'))<=323]
 assert not [r for r in sheet.findall('.//{*}col') if r.get('hidden')=='1' and int(r.get('min'))<=14 and int(r.get('max'))>=7]
 assert read('H1')=='PtCo@Pt/C' and read('N1')=='PtNi@Pt/C'
 def series(col):
  return [read(f'{col}{i}') for i in rows]
 def count(a,b):
  return sum(x==y for x,y in zip(a,b))
 g,h,m,n=map(series,'GHMN')
 assert g==m and h==n and len(set(g))==321
 assert count(h,n[1:])<320
 changed=n.copy()
 changed[0]+=Decimal('0.00001')
 assert count(h,changed)==320
 print(json.dumps({'energy_equal':count(g,m),'intensity_equal':count(h,n),'one_row_shift':count(h,n[1:]),'control_PtNi_C':count(h,series('J')),'unique_intensities':len(set(h))},indent=2))
