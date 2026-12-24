import json
import pathlib
import re
import subprocess
import time
import xml.etree.ElementTree as ET


def compact(text):
    return re.sub(r'\s+', '', text).casefold()


rows = json.loads(pathlib.Path(__file__).with_name('results.json').read_text())['sample']
missing = []
for row in rows:
    doi = row['doi']
    if not re.fullmatch(r'10\.1371/journal\.pone\.\d+', doi):
        raise ValueError(doi)
    url = 'https://journals.plos.org/plosone/article/file?id=' + doi + '&type=manuscript'
    try:
        raw = subprocess.check_output(['curl', '-fsSL', '--max-time', '20', url])
        abstracts = ET.fromstring(raw).findall('.//article-meta/abstract')
        matched = any(compact(row['excerpt']) in compact(''.join(a.itertext())) for a in abstracts)
        print(doi, 'found' if matched else 'check text', flush=True)
    except (subprocess.CalledProcessError, ET.ParseError):
        print(doi, 'source unavailable', flush=True)
        matched = False
    if not matched:
        missing.append(doi)
    time.sleep(.35)
print(len(rows) - len(missing), 'of', len(rows), 'found in publisher abstracts')
raise SystemExit(bool(missing))
