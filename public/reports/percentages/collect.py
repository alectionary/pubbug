import json,subprocess,re,html,time,pathlib
out=pathlib.Path('frame.jsonl')
query='JOURNAL:"PLoS One" AND PUB_YEAR:2024 AND SRC:MED AND HAS_ABSTRACT:Y'
cursor='*'
seen=set()
with out.open('x') as f:
 while True:
  cmd=['curl','-fsSG','--compressed','--retry','2','--max-time','90','https://www.ebi.ac.uk/europepmc/webservices/rest/search','--data-urlencode','query='+query,'--data-urlencode','cursorMark='+cursor,'-d','format=json&resultType=core&pageSize=500']
  response=json.loads(subprocess.check_output(cmd))
  for record in response['resultList']['result']:
   doi=record.get('doi','').lower()
   if not re.fullmatch(r'10\.1371/journal\.pone\.\d+',doi) or doi in seen: continue
   seen.add(doi)
   abstract=' '.join(html.unescape(re.sub('<[^>]+>',' ',record.get('abstractText',''))).split())
   print(json.dumps([doi,record['id'],abstract]),file=f)
  f.flush()
  print(len(seen),flush=True)
  if not response.get('nextCursorMark') or cursor==response['nextCursorMark']:break
  cursor=response['nextCursorMark']
  time.sleep(.25)
