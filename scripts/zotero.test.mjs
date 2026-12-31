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
  for (const path of ["manifest.json","locale/en-US/pubbug.ftl"])
    assert.ok(source("zotero/"+path).equals(archive[path]));
  assert.ok(code.startsWith(source("zotero/match.mjs").toString().replaceAll("export function ","function ")+"\nvar PubBugSnapshot = "));
  assert.ok(code.endsWith(source("zotero/bootstrap.js").toString()));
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

test("Bundled Zotero sample flags retractions and corrections offline and sends checks to canonical evidence",()=>{
  const {PubBug,matchReferences}=runInNewContext(code+"\n;({PubBug,matchReferences})");
  const check=(doi,extra)=>matchReferences(PubBug.index,PubBug.ids(item(doi,extra)));
  const trial=check("https://doi.org/10.1016%2FS0140-6736(07)60669-2","PMID: 17467513");
  assert.equal(trial.checks.length,1);
  assert.equal(trial.label,"Retracted");
  assert.equal(trial.checks[0].path,"/cases/mochizuki-2007-jikei-heart");
  assert.equal(check("","PMCID: PMC7573523").label,"Correction");
  assert.equal(check("","DOI: 10.1055/A-2870-7457").checks[0].path,"/cases/PB-003");
  assert.equal(check("10.1038/s41591-020-1124-9","PMID: 17467513").label,"Check identifiers");
  assert.equal(check("","").label,"Missing ID");
  assert.equal(check("10.1000/unmatched").label,"No match");
});

test("A partial response cannot replace a complete index and matches are deduplicated across aliases",async()=>{
  const Zotero={
    HTTP:{request:async()=>({response:rows})},
    ItemTreeManager:{refreshColumns:()=>{}},
  };
  const plugin=runInNewContext(code+"\nPubBug",{Zotero});
  plugin.active=true;
  await plugin.load();
  const index=plugin.index;
  Zotero.HTTP.request=async()=>({response:rows.slice(0,1),getResponseHeader:()=> "partial"});
  await plugin.load();
  assert.equal(plugin.failed,true);
  assert.equal(plugin.index,index);
  assert.equal(plugin.badge(item("10.1000/a","PMID: 12345678")),"1 post · 2 checks");
});

test("Zotero menu receives the event first and collects only regular items",async()=>{
  let menu;
  const Zotero={
    getMainWindows:()=>[],
    MenuManager:{registerMenu:options=>{menu=options.menus[0];}},
    ItemPaneManager:{registerSection:()=>{}},
    ItemTreeManager:{registerColumn:()=>{}},
  };
  const {PubBug,startup}=runInNewContext(code+"\n;({PubBug,startup})",{Zotero});
  PubBug.load=()=>{};
  await startup({id:"discussion@pubbug.org",rootURI:""});
  const win={};
  const event={target:{ownerDocument:{defaultView:win}}};
  let visible,selected;
  const context={items:[{isRegularItem:()=>false}],setVisible:value=>{visible=value;}};
  menu.onShowing(event,context);
  assert.equal(visible,false);
  const paper=item("10.1000/a");
  context.items.push(paper);
  menu.onShowing(event,context);
  assert.equal(visible,true);
  PubBug.selection=(window,items)=>{assert.equal(window,win);selected=items;};
  menu.onCommand(event,context);
  assert.deepEqual(selected,[paper]);
});

test("Cross-paper checks retain the evidence and identity of each cited paper",()=>{
  const {PubBug,matchReferences}=runInNewContext(code+"\n;({PubBug,matchReferences})");
  const check=(...ids)=>matchReferences(PubBug.index,ids);
  const copper=check("10.1038/s41467-019-08653-9");
  assert.equal(copper.checks[0].path,"/cases/zhu-2019-copper-auger-cross-paper-duplication");
  assert.equal(copper.checks[0].paperTitle,"");
  const ages=check("10.2147/ott.s262661","pmid:32904666","pmc7457553");
  assert.equal(ages.checks.length,1);
  assert.equal(ages.checks[0].doi,"10.2147/ott.s262661");
  assert.equal(check("10.2147/ott.s262661","pmid:33061446").conflict,true);
});

test("Clipboard review includes only deduplicated public evidence for confirmed matches",()=>{
  const {buildIndex,matchReferences,reviewText}=runInNewContext(code+"\n;({buildIndex,matchReferences,reviewText})");
  const index=buildIndex(rows);
  const a=matchReferences(index,["10.1000/a"]);
  const b=matchReferences(index,["PMID:12345678"]);
  const privateItem=matchReferences(index,["10.1000/private"]);
  const conflict=matchReferences(index,["10.1000/a","10.1000/private"]);
  const report=reviewText([{...a,title:"Personal library title"},b,privateItem,conflict],"Limited bundled index");
  assert.equal(report.match(/https:\/\/pubbug.org\/cases\/PB-001/g)?.length,1);
  assert.match(report,/Limited bundled index/);
  assert.ok(report.includes("Discussion — 10.1000/a\nWhich figure?\nhttps://pubbug.org/records/89"));
  assert.match(report,/records\/89/);
  assert.doesNotMatch(report,/Hidden|private|Personal library title/);
  assert.equal(reviewText([privateItem,conflict],"Public index"),"");
});
