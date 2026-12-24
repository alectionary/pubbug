import csv
import io
import pathlib
import statistics
import subprocess
import hashlib

hashes = {
    "qbcsk": "7fba68c006acd4f781d9c4dbc7045fdac986a7df662dbb9160bd0e1661240f40",
    "3ymzq": "2b8731bb6b6da8f783d774eb24d5bbafddfb905d131183dbd94e9aac2f3c4e33",
    "wz43q": "a2f67a081b1fac0e7f549d93dc55c2186313d92adcbaaa1709936f028a918a7f",
    "cj5tg": "0ad59855d690ffe7ae9661e3134b0aae2a4587c4a677030ab0eeef228aaa5ecc",
}

def rows(key):
    path = pathlib.Path(key + ".csv")
    data = path.read_bytes() if path.exists() else subprocess.check_output([
        "curl", "-fsSL", "--retry", "3", "--max-time", "30", f"https://osf.io/download/{key}/"
    ])
    if hashlib.sha256(data).hexdigest() != hashes[key]:
        raise ValueError(f"{key}.csv differs from the archived file used in this report")
    return list(csv.DictReader(io.StringIO(data.decode("utf-8-sig"))))

studies = rows("qbcsk")[:27]
outcomes = [int(s["RS outcome"]) for s in studies]
answers = []
people = 0
for key in ["3ymzq", "wz43q", "cj5tg"]:
    for row in rows(key):
        if row["DistributionChannel"] != "anonymous" or row["knowledge"] != "5":
            continue
        arm = "des" if row["Conditie"] == "1" else "bf"
        suffix = "NL" if row.get("language") == "2" else ""
        def field(i, name):
            return row[f"{i}_{arm}.{name}{suffix}" + ("_1" if name == "conf" else "")]
        if field(28, "belief") != "2" or not 70 <= int(field(28, "conf")) <= 80:
            continue
        people += 1
        for i in range(1, 28):
            if field(i, "0") == "1":
                continue
            assert field(i, "belief") in ("1", "2")
            yes = field(i, "belief") == "1"
            score = 0.5 + (1 if yes else -1) * int(field(i, "conf")) / 200
            answers.append((i-1, arm, yes, score))

mean = statistics.mean
print("People, responses, successful replications", people, len(answers), sum(outcomes))
for group in ["all", "des", "bf"]:
    subset = [a for a in answers if group in ("all", a[1])]
    scores = [mean(a[3] for a in subset if a[0] == i) for i in range(27)]
    print(group, "yes, total, accuracy, mean study score, actual", sum(a[2] for a in subset), len(subset), mean(a[2] == outcomes[a[0]] for a in subset), mean(scores), mean(outcomes))
    if group == "all":
        for i in sorted(range(27), key=scores.__getitem__, reverse=True):
            print(studies[i]["StudyID"], round(scores[i], 4), outcomes[i])
    if group == "all":
        order = sorted(range(27), key=scores.__getitem__, reverse=True)
        print("Above midpoint", sum(s > .5 for s in scores))
        for start in range(0, 27, 9):
            indices = order[start:start+9]
            print("Mean score and replications", mean(scores[i] for i in indices), sum(outcomes[i] for i in indices))
