import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createServer} from "node:http";
import {front,load,publicCache} from "../ops/pubbug-front.mjs";

async function listen(server,t) {
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  return server.address().port;
}

test("only fixed anonymous public inputs reach the snapshot origin",async t=>{
  const requests=[];
  const origin=createServer((req,res)=>{
    requests.push({url:req.url,headers:req.headers});
    if (req.url==="/") {
      res.writeHead(200,{"content-type":"text/html","link":"</info>; rel=help","x-frame-options":"SAMEORIGIN"});
      res.end('<html><section aria-label="Findings">Public</section></html>');
    } else {
      res.writeHead(200,{"content-type":"application/json","x-robots-tag":"noindex"});
      res.end('{"rows":[{"id":"public"}]}');
    }
  });
  const port=await listen(origin,t);
  const base="http://127.0.0.1:"+await listen(front(publicCache(()=>({port,sha:"a"}))),t);
  const html=await fetch(base,{headers:{cookie:"test=draft","X-Forwarded-For":"test"}});
  assert.ok(html.headers.get("link").includes("</info>; rel=help"));
  assert.equal(html.headers.get("x-frame-options"),"SAMEORIGIN");
  assert.match(await html.text(),/Public/);
  const path="/api/home-data?part=rows";
  const rows=await fetch(base+path);
  assert.deepEqual(await rows.json(),{rows:[{id:"public"}]});
  assert.equal(rows.headers.get("x-robots-tag"),"noindex");
  const tag=rows.headers.get("etag");
  assert.ok(tag);
  assert.equal((await fetch(base+path,{headers:{"if-none-match":tag}})).status,304);
  for (const other of ["/?q=test",path+"&extra=1","/api/community","/?following=1"]) {
    assert.equal((await fetch(base+other)).status,404);
  }
  assert.equal((await fetch(base,{headers:{RSC:"1"}})).status,404);
  assert.equal((await fetch(base,{method:"POST"})).status,404);
  assert.deepEqual(requests.map(r=>r.url),["/",path]);
  assert.ok(requests.every(r=>!r.headers.cookie && !r.headers["x-forwarded-for"]));
});

test("incomplete responses or origin cookies never enter snapshots",async t=>{
  for (const headers of [{"set-cookie":"sample=test"},{}]) {
    const port=await listen(createServer((req,res)=>{
      res.writeHead(200,{"content-type":"text/html",...headers});
      res.end(headers["set-cookie"] ? '<html aria-label="Findings"></html>' : '<html aria-label="Findings">');
    }),t);
    await assert.rejects(load({port},"/"));
  }
});

test("concurrent loads share work, expire on failure and invalidate across deploys",async()=>{
  let sha="one";
  let now=0;
  let loads=0;
  const wait=Promise.withResolvers();
  const read=publicCache(()=>({sha}),async()=>{
    loads++;
    if (loads===2) await wait.promise;
    return {body:sha};
  },()=>now);
  const [a,b]=await Promise.all([read("/"),read("/")]);
  assert.equal(a,b);
  assert.equal(loads,1);
  now=16000;
  assert.equal(await read("/"),a);
  assert.equal(loads,2);
  now=61000;
  const pending=read("/");
  wait.reject(Error("Offline fixture"));
  assert.equal(await pending,undefined);
  sha="two";
  assert.equal((await read("/")).body,sha);
  assert.equal(loads,3);
  sha="three";
  assert.equal((await read("/")).body,sha);
});

test("every public proxy to a web slot bounds simultaneous requests to Next",()=>{
  const file="ops/pubbug-web.caddy";
  const config=readFileSync(file,"utf8").split("http://127.0.0.1:3278")[0];
  const lines=config.split("\n");
  assert.ok(lines.some(line=>line.includes("import /opt/pubbug-web/active/upstream.caddy")));
  const missing=[];
  for (const [i,line] of lines.entries()) {
    if (!line.includes("import /opt/pubbug-web/active/upstream.caddy")) continue;
    const indent=line.match(/^\s*/)[0];
    const end=lines.findIndex((text,j)=>j>i && text.startsWith(indent.slice(1)+"}"));
    const direct=lines.slice(i+1,end).filter(text=>text.startsWith(indent) && !text.startsWith(indent+"\t"));
    const transport=direct.find(text=>text.includes("transport http"));
    const next=lines.indexOf(transport,i+1);
    if (!transport || !/^\s*max_conns_per_host [1-9]\d*\s*$/.test(lines[next+1])) missing.push(file+":"+(i+1));
  }
  assert.deepEqual(missing,[],"Unbounded public app proxy at "+missing.join(", "));
});

test("the public audit directory is shared only for the bare URL and current release",async t=>{
  let sha="one";
  let loads=0;
  let time=0;
  const path="/investigations/rechecks";
  const port=await listen(createServer((req,res)=>{
    loads++;
    res.writeHead(200,{"content-type":"text/html"});
    res.end('<html><div id="directory">'+sha+'</div></html>');
  }),t);
  const read=publicCache(()=>({port,sha}),load,()=>time);
  const base="http://127.0.0.1:"+await listen(front(read),t);
  assert.match(await (await fetch(base+path)).text(),/one/);
  time+=120000;
  assert.match(await (await fetch(base+path)).text(),/one/);
  assert.equal((await fetch(base+path+"?q=wood")).status,404);
  assert.equal((await fetch(base+path,{headers:{RSC:"1"}})).status,404);
  assert.equal(loads,1);
  sha="two";
  assert.match(await (await fetch(base+path)).text(),/two/);
  assert.equal(loads,2);
});
