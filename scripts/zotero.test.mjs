import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { unzipSync, strFromU8 } from "fflate";

const source = path => readFileSync(new URL("../" + path,import.meta.url));
const archive = unzipSync(source("public/pubbug-zotero.xpi"));
const code = strFromU8(archive["bootstrap.js"]);
const item = (doi,extra="")=>({ isRegularItem:()=>true, getField: name=>name === "DOI" ? doi : extra });
const rows = [
  {id:"PB-001",keys:["10.1000/a","pmid:12345678"],title:"A check"},
  {id:"D-89",keys:["10.1000/a"],reader:true,status:"published",title:"Which figure?"},
  {id:"D-90",keys:["10.1000/a"],reader:false,status:"published",title:"Assessment"},
  {id:"D-91",keys:["10.1000/a"],reader:true,status:"pending",title:"Hidden"},
];

test("Zotero package uses the checked source and the shared icon",()=>{
  for (const path of ["bootstrap.js","manifest.json","locale/en-US/pubbug.ftl"])
    assert.ok(source("zotero/"+path).equals(archive[path]));
  assert.ok(source("extension/icon32.png").equals(archive["icon.png"]));
  assert.equal(Object.keys(archive).length,4);
  const manifest = JSON.parse(strFromU8(archive["manifest.json"]));
  const app = manifest.applications.zotero;
  assert.equal(app.update_url,"https://pubbug.org/pubbug-zotero.json");
  const release = JSON.parse(source("public/pubbug-zotero.json")).addons[app.id].updates[0];
  assert.equal(release.version,manifest.version);
  assert.equal(release.update_link,"https://pubbug.org/pubbug-zotero.xpi");
  assert.equal(release.update_hash,"sha256:"+createHash("sha256").update(source("public/pubbug-zotero.xpi")).digest("hex"));
});

test("Zotero matches offline, separates posts from checks, never sends library data to refresh and preserves a good snapshot on failure",async()=>{
  const requests = [];
  const opened = [];
  const Zotero = {
    HTTP:{request:async(...args)=>{requests.push(args);return {response:rows};}},
    ItemTreeManager:{refreshColumns:()=>{}},
    launchURL:href=>opened.push(href),
  };
  const plugin=runInNewContext(code+"\nPubBug",{Zotero});
  plugin.active=true;
  await plugin.load();
  assert.equal(plugin.badge(item("https://doi.org/10.1000/A")),"1 post · 2 checks");
  assert.equal(plugin.badge(item("","Author: Private\nPMID: 12345678")),"1 check");
  assert.equal(plugin.badge(item("10.1000/missing")),"");
  assert.equal(plugin.paper(item("","arXiv: 2402.01000v2")),"10.48550/arxiv.2402.01000");
  assert.deepEqual(requests.map(r=>r.slice(0,2)),[["GET","https://pubbug.org/api/extension"]]);
  assert.equal(requests[0][2].anonymous,true);
  assert.equal(requests[0][2].body,undefined);
  assert.deepEqual(opened,[]);
  const buttons = [];
  const body={
    replaceChildren:()=>{},
    ownerDocument:{createElementNS:()=>({style:{},addEventListener(_,fn){this.click=fn;}})},
    append:node=>buttons.push(node),
  };
  plugin.render(body,"10.1000/a");
  assert.equal(buttons.some(b=>b.textContent==="Hidden"),false);
  buttons.find(b=>b.textContent==="Which figure?").click();
  buttons.find(b=>b.textContent==="Ask about this paper").click();
  assert.deepEqual(opened,["https://pubbug.org/records/89","https://pubbug.org/paper/10.1000%2Fa?ask=1#compose-comment"]);
  Zotero.HTTP.request=async()=>({response:[]});
  await plugin.load();
  assert.equal(plugin.failed,true);
  assert.equal(plugin.badge(item("10.1000/a")),"1 post · 2 checks");
});
