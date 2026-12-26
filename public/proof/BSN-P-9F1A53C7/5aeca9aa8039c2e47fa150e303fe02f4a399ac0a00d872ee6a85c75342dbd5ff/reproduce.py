from collections import Counter
import csv
from hashlib import sha256
from io import BytesIO, TextIOWrapper
from statistics import mean
from urllib.request import urlopen
from zipfile import ZipFile

url = "https://pmc-oa-opendata.s3.amazonaws.com/PMC13105935.1/data_sheet_1.zip"
expected = "65328930131ea5f034a42c07ee2d42031867805f010ad2c765bf44e7db748b99"
with urlopen(url, timeout=60) as response:
    payload = response.read()
if sha256(payload).hexdigest() != expected:
    raise ValueError("The download differs from the checked archive.")

with ZipFile(BytesIO(payload)) as archive:
    with archive.open("Cleaned_Survey_Data_610.csv") as data:
        rows = list(csv.DictReader(TextIOWrapper(data, encoding="utf-8-sig")))

if len(rows) != 610 or len({row["ID"] for row in rows if row["ID"].strip()}) != 610:
    raise ValueError("Expected 610 rows with distinct, nonempty IDs.")

grades = [int(row["Grade"]) for row in rows]
counts = Counter(grades)
if set(counts) != {1, 2, 3}:
    raise ValueError("Unexpected grade codes.")
published = {1: 174, 2: 218, 3: 218}
table_mean = sum(k * n for k, n in published.items()) / sum(published.values())
print("Rows with distinct IDs:", len(rows))
print("School groups: lower primary / upper primary / junior high")
print("Table 1 counts:", *published.values())
print("CSV Grade counts:", *(counts[k] for k in published))
print("Table 2 mean grade code: 2.07")
print(f"Mean from Table 1: {table_mean:.6f}")
print(f"Mean from the CSV: {mean(grades):.6f}")
