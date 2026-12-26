from collections import Counter
import csv
from hashlib import sha256
from io import BytesIO, TextIOWrapper
from statistics import correlation, mean
from urllib.request import urlopen
from zipfile import ZipFile

url = "https://pmc-oa-opendata.s3.amazonaws.com/PMC13223158.1/Data_Sheet_1.ZIP"
expected = "3d676e6e878d4beafa8551d41c7d769e14fa8244a56d47ac9249cb2ab08a0135"
with urlopen(url, timeout=60) as response:
    payload = response.read()
if sha256(payload).hexdigest() != expected:
    raise ValueError("The download differs from the checked archive.")

with ZipFile(BytesIO(payload)) as archive:
    with archive.open("Main_Study_Data.csv") as data:
        rows = list(csv.DictReader(TextIOWrapper(data, encoding="utf-8-sig")))

if len(rows) != 709 or len({row["ID"] for row in rows if row["ID"].strip()}) != 709:
    raise ValueError("Expected 709 rows with distinct, nonempty IDs.")

gender = Counter(row["Gender"] for row in rows)
if set(gender) != {"1", "2", "3"}:
    raise ValueError("Unexpected gender codes.")


def averages(prefix, indices):
    scores = []
    for row in rows:
        values = [int(row[f"{prefix}_{i}"]) for i in indices]
        if not all(1 <= value <= 5 for value in values):
            raise ValueError("Expected a complete set of 1 to 5 ratings.")
        scores.append(mean(values))
    return scores


mas = averages("MAS", range(1, 23))
ccc = averages("CCC", range(23, 43))
print("Rows with distinct IDs:", len(rows))
print("Table 3, male / female / other: 272 / 432 / 5")
print("CSV Gender codes 1 / 2 / 3:", *(gender[k] for k in ("1", "2", "3")))
print("Table 5, Pearson r: 0.739")
print(f"Unweighted item averages, Pearson r: {correlation(mas, ccc):.6f}")
