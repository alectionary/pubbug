import hashlib
import json
import re
import sqlite3
import sys

replication = re.compile(r"\b(?:replicat(?:e[ds]?|ing|ion) (?:of )?(?:the |a |one of the |an |this |these |their |our )?(?:(?:original|prior|previous|main|first|treatment|key|reported|laboratory|initial|earlier) )*(?:findings?|stud(?:y|ies)|results?|effects?|experiment|analysis|association)|(?:direct|conceptual|independent|successful|unsuccessful|failed) replication|(?:fail(?:ed|ure)|unable) to (?:replicate|reproduce))\b", re.I)
contrast = re.compile(r"\b(?:in contrast (?:to|with)|contrary to|contradicts?|disagree(?:d|s)? with|inconsistent with)\b", re.I)
study = re.compile(r"\b(?:findings?|results?|stud(?:y|ies)|reports?|prior|previous|earlier|et al|research|conclusions?|data|observations?)\b", re.I)

def classify(passage):
    if passage.count("PUBBUGTARGET") != 1:
        return None
    target = passage.index("PUBBUGTARGET")
    nearby = passage[max(0, target-130):target+40]
    if replication.search(nearby) and not re.search(r"replicates of|trials that failed to replicate", nearby, re.I):
        return "Replication"
    if contrast.search(nearby) and study.search(nearby) and not re.search(r"model developed by|broad patterns|study cited above", nearby, re.I):
        return "Contrast"
    return None

if __name__ == "__main__":
    db = sqlite3.connect("file:" + sys.argv[1] + "?mode=ro", uri=True)
    records = {}
    for doi, wid, pmc, title, contexts in db.execute("SELECT doi,wid,pmc,title,contexts FROM links WHERE state='checked' AND length(contexts)>2 AND pmc<>'' ORDER BY doi,wid"):
        for i, passage in enumerate(json.loads(contexts)):
            kind = classify(passage)
            if kind:
                digest = hashlib.sha256(passage.encode()).hexdigest()
                records.setdefault(doi, []).append(dict(wid=wid, pmc=pmc, title=title, kind=kind, index=i, digest=digest))
                break
    print(json.dumps(records, ensure_ascii=False))
