import concurrent.futures
import json
import os
import re
import sqlite3
import time
from http.client import HTTPException
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

OPENALEX = "https://api.openalex.org/works"
PMC = "https://pmc-oa-opendata.s3.amazonaws.com/"
LIMIT = 16 * 1024 * 1024
DAY = 86400
LABEL = re.compile(r"\b(fig(?:ure)?|table|panel|eq(?:uation)?)\.?\s*(s?\d+[a-z]?)\b", re.I)
REUSE = re.compile(r"\b(?:used|using|applied|adopted|incorporated|extracted|obtained|derived|downloaded|pooled|reanalysed|reanalyzed|calculated|estimated|adapted|taken from|sourced from|drawn from|computed|reproduced|retrieved|combined|reused)\b",re.I)
OBJECT = re.compile(r"\b(data(?:sets?)?|estimates?|parameters?|rates?|values?|results?|scores?|coefficients?|weights?|thresholds?|samples?|measurements?|outcomes?|risks?|equations?|prevalence|probabilities|sensitivity|specificity|effect sizes?|ratios?|means?|counts?|incidence|classifiers?|algorithms?|prediction models?|cutoffs?|odds|probability|criteria|baseline hazards?|hazard ratios?)\b",re.I)
NEGATIVE = re.compile(r"\b(no|not|never|unlike|without|failed|exclud(?:e[ds]?|ing)|remov(?:e[ds]?|ing|al)|omit(?:s|ted|ting)?|omission|dropp(?:ed|ing)|left out|leav(?:e|ing) out|discard(?:ed|ing)?|rather than|instead of|didn.t|cannot|couldn.t)\b",re.I)
IGNORE = set("their these those other section figure table result results report reported source supplementary supplemental patients sample study studies based where which methods method paper analysis values between groups group using calculated compared primary trial outcome effect relative risk confidence interval".split())

def request(url, binary=False, timeout=15):
    req = urllib.request.Request(url, headers={"User-Agent":"PubBug/1.0 (https://pubbug.org)"})
    with urllib.request.urlopen(req,timeout=timeout) as response:
        payload = response.read(LIMIT+1)
        if len(payload)>LIMIT:
            raise ValueError("response too large")
        return payload if binary else json.loads(payload)

def pmcid(work):
    match = re.search(r"/(?:PMC)?(\d+)/?$", (work.get("ids") or {}).get("pmcid") or "",re.I)
    return "PMC"+match[1] if match else ""

def identifiers(work):
    ids=work.get("ids") or {}
    return {"doi":(work.get("doi") or "").lower().removeprefix("https://doi.org/"),
            "pmid":(ids.get("pmid") or "").rstrip("/").split("/")[-1],"pmcid":pmcid(work).lower()}

def markers(text):
    return {(name.lower()[:2],num.lower()) for name,num in LABEL.findall(text)}

def terms(text):
    return set(re.findall(r"\b[a-z][a-z-]{4,}\b",text.lower()))-IGNORE

def passages(xml, target):
    if b"<!ENTITY" in xml:
        raise ValueError("unexpected entity")
    return passages_from(ET.fromstring(xml),target)

def passages_from(root,target):
    refs=set()
    for ref in root.findall(".//ref-list/ref"):
        for pub in ref.iter("pub-id"):
            kind=pub.get("pub-id-type","").lower()
            value="".join(pub.itertext()).strip().lower().removeprefix("https://doi.org/")
            if value and target.get(kind)==value and ref.get("id"):
                refs.add(ref.get("id"))
    found=[]
    for p in root.findall("./body//p"):
        links=p.findall(".//xref[@ref-type='bibr']")
        if not any(set(x.get("rid","").split()) & refs for x in links):
            continue
        for x in links:
            ids=set(x.get("rid","").split())
            direct=len(ids)==1 and ids <= refs and not re.search(r"[-–,]", "".join(x.itertext()))
            for nested in list(x):
                x.remove(nested)
            x.text=" PUBBUGTARGET " if direct else " PUBBUGOTHER "
        text=" ".join("".join(p.itertext()).split())
        for sentence in re.split(r"(?<=[.!?])\s+(?!PUBBUGTARGET|PUBBUGOTHER)(?=[A-Z])", text):
            if "PUBBUGTARGET" not in sentence or "PUBBUGOTHER" in sentence:
                continue
            if re.search(r"\[?\d+\s*[-–,]\s*PUBBUGTARGET|PUBBUGTARGET\s*[-–,]\s*\d+",sentence):
                continue
            found.append(sentence[:1200])
    return found

def classify(sentences,case):
    location=case["location"]
    labels=markers(location)
    keywords=terms(location+" "+case["question"])
    numbers=set(re.findall(r"(?<![\w.])\d+\.\d+%?",case["summary"]+" "+location))
    best=None
    for sentence in sentences:
        sentence=sentence.split(r"\documentclass")[0].strip()
        if "PUBBUGTARGET" not in sentence or NEGATIVE.search(sentence):
            continue
        attribution=re.sub(r"[\[(]?\s*PUBBUGTARGET\s*[\])]?", " ",sentence)
        if re.search(r"[.!?]\s*[\[(]?\s*PUBBUGTARGET\s*[\])]?\s+[A-Z]",sentence):
            continue
        direct=re.search(r"\b(?:we|our|in this (?:paper|study|work|analysis|review|model|trial))\b",sentence,re.I)
        extracted=re.search(r"\b(?:extracted|obtained|adopted|downloaded|taken|retrieved|derived|adapted|sourced|drawn) from\b",sentence,re.I)
        if re.search(r"\b(?:higher|lower|greater|less|better|worse) than\b|\bcompared (?:with|to)\b",sentence,re.I):
            continue
        if not (direct or extracted):
            continue
        action=REUSE.search(sentence)
        obj=OBJECT.search(sentence)
        if re.search(r"\b(?:can|may|could|might|should) be (?:used|calculated|derived|estimated)|\b(?:they|their investigation|previously)\b",sentence,re.I):
            continue
        if not action or not obj or re.search(r"\b(?:they|et al\.?|the authors|previous studies)\s+(?:also\s+)?"+re.escape(action[0])+r"\b",attribution,re.I):
            continue
        pos=sentence.index("PUBBUGTARGET")
        if max(abs(action.start()-pos),abs(obj.start()-pos))>150:
            continue
        clause=re.split(r"[;!?]",sentence)
        if not any("PUBBUGTARGET" in part and REUSE.search(part) and OBJECT.search(part) for part in clause):
            continue
        overlap=sorted(keywords & terms(sentence))
        anchors=sorted({"ta":"Table ","fi":"Figure ","pa":"Panel ","eq":"Equation "}[a]+b for a,b in labels & markers(sentence))
        numeric=sorted(numbers & set(re.findall(r"(?<![\w.])\d+\.\d+%?",sentence)))
        specific=bool((numeric or anchors) and overlap or len(overlap)>=3)
        if action[0].lower()=="using" and not specific and not re.search(r"\b(we|our|this study|this paper)\b",sentence[:action.start()],re.I):
            continue
        score=(2 if specific else 1,len(overlap),-len(sentence))
        text=re.sub(r"[\[(]\s*PUBBUGTARGET\s*[\])]", " [source] ", sentence).replace("PUBBUGTARGET","[source]")
        words=text.split()
        index=next(i for i,word in enumerate(words) if "[source]" in word)
        start=max(0,min(index-13,len(words)-23))
        selected=" ".join(words[start:start+23]).lower()
        if action[0].lower() not in selected or obj[0].lower() not in selected:
            continue
        quote=("… " if start else "")+" ".join(words[start:start+23])+(" …" if start+23<len(words) else "")
        if not best or score>best[0]:
            best=(score,dict(kind="result_candidate" if specific else "paper_candidate",excerpt=quote,
                             signals=[action[0],obj[0]],matches=overlap[:5]+numeric[:3]+anchors[:3]))
    return best[1] if best else None

def read_article(job):
    from article_xml import extract
    pmc,target=job
    try:
        index=ET.fromstring(request(PMC+"?list-type=2&delimiter=/&prefix="+pmc+".",True))
        versions=[int(m[1]) for item in index.findall(".//{*}CommonPrefixes/{*}Prefix")
                  if (m:=re.fullmatch(pmc+r"\.(\d+)/",item.text or ""))]
        if not versions:
            return ("unavailable",[],None,None)
        path=pmc+"."+str(max(versions))
        url=PMC+path+"/"+path+".xml"
        root,frame=extract(request(url,True),path,[target])
        return ("checked",passages_from(root,target),url,frame)
    except (OSError,ValueError,ET.ParseError,LookupError,HTTPException):
        return ("retry",[],None,None)

def is_lock_error(err):
    msg = str(err).lower()
    return "locked" in msg or "busy" in msg

def write_tx(db, fn, retries=5, base_delay=0.25):
    for attempt in range(retries + 1):
        try:
            result = fn()
            db.commit()
            return result
        except sqlite3.OperationalError as err:
            if db.in_transaction:
                db.rollback()
            if not is_lock_error(err) or attempt >= retries:
                raise
            time.sleep(min(base_delay * (2 ** attempt), 5.0))

def open_db(path):
    db=sqlite3.connect(path,timeout=60)
    db.execute("PRAGMA busy_timeout=60000")
    db.executescript("""
    PRAGMA journal_mode=DELETE;
    PRAGMA synchronous=NORMAL;
    CREATE TABLE IF NOT EXISTS papers(doi TEXT PRIMARY KEY,work TEXT,cursor TEXT,total INTEGER,updated INTEGER DEFAULT 0,due INTEGER DEFAULT 0,error TEXT);
    CREATE TABLE IF NOT EXISTS links(doi TEXT,wid TEXT,pmc TEXT,title TEXT,year INTEGER,state TEXT,checked INTEGER DEFAULT 0,contexts TEXT,xml TEXT,PRIMARY KEY(doi,wid));
    CREATE INDEX IF NOT EXISTS by_xml ON links(xml) WHERE xml IS NOT NULL;
    CREATE TABLE IF NOT EXISTS extracted(doi TEXT,wid TEXT,xml TEXT,digest TEXT,citing TEXT,refs TEXT,rows TEXT,PRIMARY KEY(doi,wid));
    CREATE TRIGGER IF NOT EXISTS discard_extract AFTER DELETE ON links
    BEGIN DELETE FROM extracted WHERE doi=old.doi AND wid=old.wid; END;
    CREATE INDEX IF NOT EXISTS recent ON links(doi,year DESC,wid);
    CREATE INDEX IF NOT EXISTS queue ON links(state,checked,doi);
    """)
    if "generation" not in {row[1] for row in db.execute("pragma table_info(links)")}:
        db.execute("ALTER TABLE links ADD COLUMN generation INTEGER DEFAULT 0")
    if "generation" not in {row[1] for row in db.execute("pragma table_info(papers)")}:
        db.execute("ALTER TABLE papers ADD COLUMN generation INTEGER DEFAULT 0")
    db.execute("UPDATE papers SET cursor=NULL,due=0 WHERE cursor IS NOT NULL AND cursor NOT LIKE '{%'")
    db.commit()
    return db

def citation_fallback(doi):
    rows=request("https://api.opencitations.net/index/v2/citations/doi:"+urllib.parse.quote(doi,safe="/"))
    works={}
    for entry in rows:
        if "doi:"+doi not in entry["cited"].lower().split():
            continue
        tokens=dict(t.split(":",1) for t in entry["citing"].split() if ":" in t)
        key=tokens.get("openalex","")
        if not re.fullmatch(r"W\d+",key):
            key=tokens.get("omid","")
        if not re.fullmatch(r"W\d+|br/\d+",key):
            continue
        year=entry.get("creation","")[:4]
        works[key]=dict(id=key,title=tokens.get("doi") or key,publication_year=int(year) if year.isdigit() else None)
    lookup=[key for key in works if key.startswith("W")]
    for start in range(0,len(lookup),50):
        params={"filter":"openalex_id:"+"|".join(lookup[start:start+50]),"select":"id,doi,ids,title,publication_year","per_page":50}
        for item in request(OPENALEX+"?"+urllib.parse.urlencode(params))["results"]:
            key=item["id"].split("/")[-1]
            if key in works:
                works[key]=item
    return list(works.values())

def citation_page(wid,cursor):
    state=json.loads(cursor) if cursor else {"page":1}
    base="cites:"+wid
    years=state.get("years",[])
    query=base+(",publication_year:"+years[0] if years else "")
    params={"filter":query,"per_page":200,"page":state["page"],"select":"id,doi,ids,title,publication_year"}
    page=request(OPENALEX+"?"+urllib.parse.urlencode(params))
    count=page["meta"]["count"]
    total=state.get("total",count)
    nxt=None
    if count>10000 and not years:
        groups=request(OPENALEX+"?"+urllib.parse.urlencode({"filter":base,"group_by":"publication_year","per_page":200}))
        years=[g["key"] for g in groups["group_by"] if re.fullmatch(r"\d{4}",g["key"])]
        if years:
            nxt={"page":1,"years":years,"total":total}
    elif state["page"]*200<count and state["page"]<50 and page["results"]:
        nxt=dict(state,page=state["page"]+1)
    elif len(years)>1:
        nxt=dict(state,page=1,years=years[1:])
    return page["results"],total,json.dumps(nxt) if nxt else None

def update(db,doi,work,cursor,now):
    if not work:
        lookup=("pmid:"+doi[5:] if doi.startswith("pmid:") else "https://doi.org/"+doi)
        work=request(OPENALEX+"/"+urllib.parse.quote(lookup,safe="/:")+"?select=id,doi,ids")
        ids=identifiers(work)
        if doi not in (ids["doi"],"pmid:"+ids["pmid"]):
            if not doi.startswith("10."):
                raise ValueError("identity mismatch")
            work=dict(id="OpenCitations",doi=doi)
        work_json=json.dumps(work)
        write_tx(db,lambda:db.execute("UPDATE papers SET work=? WHERE doi=?",(work_json,doi)))
    else:
        work=json.loads(work)
    wid=work["id"].split("/")[-1]
    if wid=="OpenCitations":
        rows=citation_fallback(doi)
        if not rows:
            raise ValueError("no exact citation record")
        total,nxt=len(rows),None
    elif re.fullmatch("W[0-9]+",wid):
        rows,total,nxt=citation_page(wid,cursor)
    else:
        raise ValueError("invalid work")
    def apply_updates():
        generation=db.execute("SELECT generation FROM papers WHERE doi=?",(doi,)).fetchone()[0]
        if not cursor:
            generation=now
        for row in rows:
            key=row["id"] if row["id"].startswith("br/") else row["id"].split("/")[-1]
            if not re.fullmatch(r"W[0-9]+|br/\d+",key) or key==wid:
                continue
            pmc=pmcid(row)
            db.execute("""INSERT INTO links(doi,wid,pmc,title,year,state,generation) VALUES(?,?,?,?,?,?,?)
            ON CONFLICT(doi,wid) DO UPDATE SET generation=excluded.generation,title=excluded.title,year=excluded.year,pmc=excluded.pmc,
            state=CASE WHEN links.pmc<>excluded.pmc THEN excluded.state ELSE links.state END""",
            (doi,key,pmc,(row.get("title") or key)[:360],row.get("publication_year"),"pending" if pmc else "metadata",generation))
        if not nxt and generation and db.execute("SELECT count(*) FROM links WHERE doi=? AND generation=?",(doi,generation)).fetchone()[0]>=total:
            db.execute("DELETE FROM links WHERE doi=? AND generation<>?",(doi,generation))
        db.execute("UPDATE papers SET cursor=?,total=?,updated=?,due=?,error=NULL,generation=? WHERE doi=?",
                   (nxt,total,now,now+(0 if nxt else DAY*7),generation,doi))
    write_tx(db,apply_updates)

def publish(path, data):
    tmp=path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data,ensure_ascii=False))
    tmp.replace(path)

def export(db,cases,root):
    summaries=[]
    monitoring=[]
    for case in cases:
        doi=case["doi"].lower()
        source=db.execute("SELECT total,updated,cursor,error,work FROM papers WHERE doi=?",(doi,)).fetchone()
        if not source or not source[1]:
            continue
        total,updated,cursor,error,work=source
        entries=[]
        counts=dict(db.execute("SELECT state,count(*) FROM links WHERE doi=? GROUP BY state",(doi,)))
        for wid,pmc,title,year,state,contexts,xml in db.execute("""SELECT wid,pmc,title,year,state,contexts,xml FROM links
            WHERE doi=? AND (length(contexts)>2 OR wid IN (SELECT wid FROM links WHERE doi=? ORDER BY year DESC,wid LIMIT 12))
            ORDER BY year DESC,wid""",(doi,doi)) :
            evidence=classify(json.loads(contexts),case) if contexts and state=="checked" else None
            item=dict(title=title,year=year,work=wid,pmc=pmc)
            if evidence:
                item.update(evidence,xml=xml)
                entries.append(item)
            elif len(entries)<12:
                entries.append(dict(item,kind="citation"))
        entries.sort(key=lambda i:{"result_candidate":0,"paper_candidate":1,"citation":2}[i["kind"]])
        output=dict(provider="OpenCitations" if json.loads(work)["id"]=="OpenCitations" else "OpenAlex",caseId=case["caseId"],doi=doi,revision=case.get("claimRevisionHash"),total=total,indexed=sum(counts.values()),
          checked=counts.get("checked",0),pending=counts.get("pending",0)+counts.get("retry",0),partial=bool(cursor or error or total!=sum(counts.values())),
          updated=datetime.fromtimestamp(updated,timezone.utc).isoformat(),candidates=sum(i["kind"]!="citation" for i in entries),
          examples=entries[:30])
        dest=root/(case["caseId"]+".json")
        publish(dest,output)
        summaries.append(dict(output,examples=entries[:1] if output["candidates"] else []))
        monitoring.append(dict(output,examples=[row for row in output["examples"] if row["kind"]!="citation"]))
    publish(root/"monitoring.json",monitoring)
    publish(root/"index.json",summaries)

def save_article_batch(db,jobs,results,now):
    def apply_batch():
        for job,result in zip(jobs,results):
            state,contexts,url,frame=result
            if frame:
                digest,citing,refs,rows=frame
                db.execute("INSERT OR REPLACE INTO extracted VALUES(?,?,?,?,?,?,?)",(job[0],job[1],url,digest,citing,json.dumps(refs),json.dumps(rows[0])))
            db.execute("UPDATE links SET state=?,checked=?,contexts=?,xml=? WHERE doi=? AND wid=?",(state,now,json.dumps(contexts),url,job[0],job[1]))
    write_tx(db,apply_batch)

def run():
    db=open_db("literature.db")
    try:
        root=Path("public")
        root.mkdir(exist_ok=True)
        records=request("https://pubbug.org/api/cases",timeout=60)["cases"]
        cases=[c for c in records if re.fullmatch(r"[a-zA-Z0-9_-]+",c["caseId"]) and re.match(r"^(10\.\d+/|pmid:\d+$)",c["doi"],re.I)]
        sources=sorted({c["doi"].lower() for c in cases})
        write_tx(db,lambda:db.executemany("INSERT OR IGNORE INTO papers(doi) VALUES(?)",[(d,) for d in sources]))
        db.execute("CREATE TEMP TABLE active(doi TEXT PRIMARY KEY)")
        db.executemany("INSERT INTO active VALUES(?)",[(d,) for d in sources])
        db.commit()
        export(db,cases,root)
        deadline=time.monotonic()+int(os.getenv("RUN_SECONDS","780"))
        paused=False
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            while time.monotonic()<deadline:
                now=int(time.time())
                rows=[] if paused else db.execute("SELECT doi,work,cursor FROM papers JOIN active USING(doi) WHERE due<=? ORDER BY updated,doi LIMIT 20",(now,)).fetchall()
                for doi,work,cursor in rows:
                    try:
                        update(db,doi,work,cursor,now)
                    except (OSError,ValueError,KeyError,HTTPException) as err:
                        code=getattr(err,"code",0)
                        write_tx(db,lambda code=code,doi=doi:db.execute("UPDATE papers SET error=?,due=?,cursor=CASE WHEN ?=400 THEN NULL ELSE cursor END WHERE doi=?",(str(code),now+(DAY if code==404 else 1800),code,doi)))
                        if code in (401,429,403):
                            paused=True
                            break
                jobs=db.execute("""SELECT doi,wid,pmc,work FROM (
                SELECT doi,wid,pmc,work,prior.last_seen,row_number() OVER (PARTITION BY doi ORDER BY checked,year DESC,wid) AS rank
                FROM links JOIN (SELECT doi,max(checked) AS last_seen FROM links GROUP BY doi) prior USING(doi) JOIN papers USING(doi) JOIN active USING(doi) WHERE state='pending' OR (state='retry' AND checked<?) OR (state IN ('checked','unavailable') AND checked<?))
                ORDER BY rank,last_seen,doi LIMIT 60""",(now-DAY,now-30*DAY)).fetchall()
                results=list(pool.map(read_article,[(pmc,identifiers(json.loads(work))) for _,_,pmc,work in jobs]))
                if jobs:
                    save_article_batch(db,jobs,results,now)
                export(db,cases,root)
                print("indexed",db.execute("SELECT count(*) FROM papers WHERE updated>0").fetchone()[0],db.execute("SELECT state,count(*) FROM links GROUP BY state").fetchall(),flush=True)
                if not rows and not jobs:
                    break
    finally:
        db.close()

if __name__=="__main__":
    run()
