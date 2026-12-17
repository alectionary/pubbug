from pathlib import Path
import xml.etree.ElementTree as ET
import json
from urllib.request import urlopen

def read(name, url):
    local = Path("evidence")/name
    return local.read_bytes() if local.exists() else urlopen(url,timeout=60).read()

review = ET.fromstring(read("PMC2667420.xml","https://pmc-oa-opendata.s3.amazonaws.com/PMC2667420.1/PMC2667420.1.xml"))
def cells(row):
    return ["".join(cell.itertext()).strip() for cell in row]
table = review.find('.//table-wrap[@id="T2"]')
assert cells(table.findall(".//thead/tr")[-1])[2:] == ["Male","Female"]*2
row, = [cells(r) for r in table.findall(".//tbody/tr") if cells(r)[0]=="Pulmonary Embolism"]
print(row)
assert row == ['Pulmonary Embolism', 'BMI', '1.91 (1.39–2.64)', '1.91 (1.39–2.64)', '3.51 (2.61–4.73)', '3.51 (2.61–4.73)']
paragraph, = [p for p in review.findall(".//body//p") if "for pulmonary embolism [111]" in "".join(p.itertext())]
print("".join(paragraph.itertext()))
ref, = paragraph.findall(".//xref")
pmid = review.find('.//ref[@id="'+ref.get("rid")+'"]//pub-id[@pub-id-type="pmid"]').text
assert pmid == "9039882"
data = read("goldhaber.json","https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=EXT_ID:"+pmid+"%20AND%20SRC:MED&format=json&resultType=core")
study = json.loads(data)["resultList"]["result"][0]
assert study["id"] == pmid and "112822 women" in study["abstractText"]
print(study["title"], "112,822 women")
