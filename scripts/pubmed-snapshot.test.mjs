import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { require } from "./load-engine.mjs";
const {pubmedSnapshot}=require("../src/lib/pubmed-snapshot.ts");

test("PubMed XML to packed, paged, reciprocal reference lists with ambiguous IDs withheld",()=>{
  const dir=mkdtempSync(join(tmpdir(),"baseline-"));
  const file=join(dir,"snapshot.next");
  try{
    execFileSync("python3",["-B","-c",`
import gzip,hashlib,io,pathlib,runpy,sqlite3,sys
module=runpy.run_path("scripts/pubmed-snapshot.py")
db=sqlite3.connect(sys.argv[1])
db.executescript("""
CREATE TABLE papers(pmid INTEGER PRIMARY KEY,title TEXT,doi TEXT,journal TEXT,year TEXT,refs BLOB,part INTEGER);
CREATE TABLE parts(part INTEGER PRIMARY KEY,file TEXT,md5 TEXT,sha256 TEXT,bytes INTEGER);
INSERT INTO parts VALUES(7,'file','stamp','digest',123);
""")
def key(n):
    return f'<ArticleId IdType="pubmed">{n}</ArticleId>'
def entry(n,doi):
    refs=["",key(258)+key(259),key(n),key(256),key(257),key(511)]
    body=f'<PMID Version="1">{n}</PMID><ArticleTitle>Sample &amp; title</ArticleTitle><PublicationType UI="x">Journal Article</PublicationType><PubmedData><ArticleIdList>{key(n)}<ArticleId IdType="doi">{doi}</ArticleId></ArticleIdList><ReferenceList>'
    return module["record"]((body+"".join("<Reference>"+v+"</Reference>" for v in refs)+"</ReferenceList></PubmedData>").encode())
for i in range(28):
    db.execute("INSERT INTO papers VALUES(?,?,?,?,?,?,7)",entry(1000+i,"10.1234/ONE" if i==0 else "10.1234/many"))
db.commit()
runpy.run_path("scripts/pack-pubmed.py")["pack"](db,28)
db.close()
target=pathlib.Path(sys.argv[1]).with_name("live.db")
target.write_bytes(b"old")
payload=pathlib.Path(sys.argv[1]).read_bytes()
install=runpy.run_path("scripts/install-pubmed.py")["install"]
for digest,floor,goal in [("0"*64,0,28),(hashlib.sha256(payload).hexdigest(),0,29),(hashlib.sha256(payload).hexdigest(),2**60,28)]:
    try:
        install(io.BytesIO(gzip.compress(payload)),digest,len(payload),target,floor,goal)
        raise AssertionError("invalid promotion")
    except (ValueError,OSError):
        assert target.read_bytes()==b"old"
install(io.BytesIO(gzip.compress(payload)),hashlib.sha256(payload).hexdigest(),len(payload),target,0,28)
assert target.read_bytes()==payload
`,file]);
    const one=pubmedSnapshot("10.1234/one",0,0,file,true);
    assert.equal(one.paper.title,"Sample & title");
    assert.equal(one.files.length,1);
    assert.equal(one.coverage.papers,28);
    assert.equal(one.coverage.positions,84);
    assert.equal(one.coverage.targets,3);
    assert.deepEqual(one.outgoing.links.map(r=>[r.pmid,r.ordinal]),[[256,4],[257,5],[511,6]]);
    for(const {pmid,ordinal} of one.outgoing.links){
      const reverse=pubmedSnapshot("",pmid,0,file);
      assert.equal(reverse.incoming.count,28);
      assert.equal(reverse.incoming.links.length,25);
      assert.equal(reverse.incoming.links[0].ordinal,ordinal);
      assert.equal(reverse.incoming.links[0].paper.sha256,"digest");
      assert.deepEqual(pubmedSnapshot("",pmid,25,file).incoming.links.map(r=>r.pmid),[1025,1026,1027]);
    }
    assert.equal(pubmedSnapshot("10.1234/many",0,0,file).pmid,null);
    assert.equal(pubmedSnapshot("10.1234/one",1001,0,file).conflict,true);
    assert.equal(pubmedSnapshot("",512,0,file).incoming.count,0);
  }finally{rmSync(dir,{recursive:true,force:true});}
});
