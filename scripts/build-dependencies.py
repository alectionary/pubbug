import csv
import hashlib
from pathlib import Path
import sqlite3
import subprocess
import tempfile
import urllib.request

base="https://raw.githubusercontent.com/wwiecek/BEAR_data/94ef495c692de805f38c954b7d4bfe0263d077d3/"
files=[
    ("MetaLab.rds",base+"MetaLab.rds","46d33546910a7d8ce2534fb40e77b73d1aec5c2ff74f93ac9c827283a0fa5969"),
    ("ArelBundock.rds",base+"ArelBundock.rds","6aa039b96c2ecd2bdd4c77cc0d047d7ba86ca0f7475c31913e1ef1708490382b"),
    ("writing.txt","https://raw.githubusercontent.com/wviechtb/metadat/87ece4b2d335865fb99f25d790c39fb8ce0ac16f/data-raw/dat.bangertdrowns2004.txt","f2054192181c0209926c99adb00453e85b5a57552b41d34bbe4d56eb552fb879")
]
with tempfile.TemporaryDirectory() as folder:
    for name,url,digest in files:
        with urllib.request.urlopen(url,timeout=45) as response:
            data=response.read(1000000)
        if hashlib.sha256(data).hexdigest()!=digest:
            raise ValueError(name)
        (Path(folder)/name).write_bytes(data)
    subprocess.run(["Rscript","--vanilla","scripts/build-dependencies.R",folder],check=True)
    db=sqlite3.connect(Path(folder)/"inputs.db")
    db.executescript("""
    CREATE TABLE inputs(id TEXT PRIMARY KEY,series TEXT,title TEXT,collection TEXT,study TEXT,doi TEXT,detail TEXT,b REAL,se REAL,z REAL,locator TEXT,source TEXT,groupName TEXT);
    CREATE INDEX by_study ON inputs(doi);
    CREATE INDEX by_series ON inputs(series);
    CREATE INDEX by_collection ON inputs(collection);
    """)
    for source in ("writing","politics","language"):
        with (Path(folder)/(source+".csv")).open() as f:
            for n,row in enumerate(csv.DictReader(f),1):
                group=row["group"]
                key=source+"-"+hashlib.sha256(group.encode()).hexdigest()[:12]
                b,se,z=map(float,(row["b"],row["se"],row["z"]))
                if abs(b/se-z)>1e-8:
                    raise ValueError("could not reproduce row")
                db.execute("INSERT INTO inputs VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",(source+"-"+str(n),key,row["title"],row["collection"].lower(),row["study"] or "Unlabelled",row["doi"].lower(),row["detail"],b,se,z,row["locator"],source,group))
    db.execute("CREATE INDEX by_locator ON inputs(source,locator)")
    db.execute("""CREATE TABLE means(locator TEXT PRIMARY KEY, n REAL,first REAL,second REAL,sd REAL,pairedSD REAL,correlation REAL,imputed INTEGER)""")
    with (Path(folder)/"means.csv").open() as f:
        for record in csv.DictReader(f):
            n=float(record["n_1"])
            x,y,s=map(float,(record["x_1"],record["x_2"],record["SD_1"]))
            t=float(record["SD_2"]) if record["es_method"]=="group_means_two" else None
            corr=record["corr"] or record["imputed_corr"]
            r=float(corr) if corr else None
            k=record["estimate_id"]
            j=1-3/(4*(n-2))
            d=(x-y)/(((s*s+t*t)/2)**.5 if t is not None else s)
            b,se=db.execute("SELECT b,se FROM inputs WHERE source='language' AND locator=?",(k,)).fetchone()
            if abs(b-j*d)>1e-10:
                raise ValueError(k)
            if t is None or r is not None:
                expected=j*(((1 if t is None else 2*(1-r))+d*d/2)/n)**.5
                if abs(expected-se)>1e-10:
                    raise ValueError(k)
            db.execute("INSERT INTO means VALUES(?,?,?,?,?,?,?,?)",(k,n,x,y,s,t,r,int(not record["corr"] and bool(corr))))
    print(db.execute("SELECT count(*),sum(pairedSD IS NULL OR correlation IS NOT NULL) FROM means").fetchone())
    db.execute("""CREATE TABLE groups AS SELECT series,title,collection,source,groupName,count(*) AS size,sum(abs(z)>=1.96) AS above FROM inputs GROUP BY series""")
    db.execute("CREATE UNIQUE INDEX groups_key ON groups(series)")
    db.execute("""CREATE TABLE coverage AS SELECT COUNT(*) AS inputs,COUNT(DISTINCT series) AS series,COUNT(NULLIF(doi,'')) AS linked,COUNT(DISTINCT NULLIF(doi,'')) AS studies FROM inputs""")
    db.commit()
    print(db.execute("SELECT * FROM coverage").fetchone())
    if db.execute("SELECT count(*) FROM groups").fetchone()[0]!=384:
        raise ValueError("unexpected number of groups")
    db.close()
    subprocess.run(["scp",folder+"/inputs.db","root@atlas:/opt/pubbug/map/inputs.next"],check=True)
    subprocess.run(["ssh","root@atlas","cd /opt/pubbug/map && chmod 644 inputs.next && mv inputs.next inputs.db"],check=True)
