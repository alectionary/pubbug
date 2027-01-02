import { readFileSync, realpathSync } from "node:fs";
import { createServer, get } from "node:http";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const home = "/";
const directory = "/api/home-data?part=rows";
const audits = "/investigations/rechecks";
const paths = [home,directory,audits];

export function active() {
  const slot = realpathSync("/opt/pubbug-web/active");
  const port = Number(slot.split("/").at(-1));
  const sha = readFileSync(slot+"/release/revision","utf8").trim();
  if (![3279,3280].includes(port) || !/^[a-f0-9]{40}$/.test(sha)) throw Error("No active release");
  return {port,sha};
}

export function load({port},path) {
  return new Promise((resolve,reject)=>{
    const req=get({hostname:"127.0.0.1",port,path,headers:{Host:"pubbug.org","X-Forwarded-Proto":"https"},
      signal:AbortSignal.timeout(15000)},res=>{
      const type=res.headers["content-type"] ?? "";
      if (res.statusCode!==200 || res.headers["set-cookie"] || res.headers["content-encoding"] ||
          !type.startsWith(path===directory ? "application/json" : "text/html")) {
        res.resume();
        reject(Error("Unexpected public response"));
        return;
      }
      const chunks=[];
      let bytes=0;
      res.on("error",reject);
      res.on("data",chunk=>{
        bytes+=chunk.length;
        if (bytes>8000000) res.destroy(Error("Oversized public response"));
        else chunks.push(chunk);
      });
      res.on("end",()=>{
        const body=Buffer.concat(chunks);
        try {
          const valid=path===directory ? JSON.parse(body).rows?.length :
            body.includes(path===home ? 'aria-label="Findings"' : 'id="directory"') &&
            body.includes("</html>") && !body.includes('id="__next_error__"');
          if (!res.complete || !valid) throw Error("Incomplete public response");
          const headers={};
          for (const key of ["content-type","link","referrer-policy","permissions-policy","x-frame-options","x-content-type-options","x-robots-tag"]) {
            if (res.headers[key]) headers[key]=res.headers[key];
          }
          headers["cache-control"]=path===directory ? "public, max-age=0, must-revalidate" : "private, no-store";
          headers.vary="RSC, Next-Router-State-Tree, Next-Router-Prefetch, Next-Router-Segment-Prefetch, Accept-Encoding";
          if (path===directory) headers.etag='W/"'+createHash("sha256").update(body).digest("hex")+'"';
          resolve({headers,body,gzip:gzipSync(body,{level:4})});
        } catch (error) { reject(error); }
      });
    });
    req.on("error",reject);
  });
}

export function publicCache(release=active,fetchPage=load,now=Date.now) {
  const entries=new Map();
  return async function read(path) {
    if (!paths.includes(path)) return;
    const target=release();
    let entry=entries.get(path);
    if (entry?.sha!==target.sha) {
      entry={sha:target.sha};
      entries.set(path,entry);
    }
    const age=entry.value ? now()-entry.value.at : Infinity;
    if (path===audits && entry.value) return entry.value;
    if (age>=15000 && !entry.pending && (!entry.retry || now()>=entry.retry)) {
      entry.pending=fetchPage(target,path).then(data=>{
        if (release().sha!==target.sha) throw Error("Release changed");
        entry.value={...data,at:now(),sha:target.sha};
        return entry.value;
      }).catch(error=>{
        console.warn("Public refresh",path,error.message);
        entry.retry=now()+3000;
      }).finally(()=>{entry.pending=undefined;});
    }
    return age<60000 ? entry.value : entry.pending;
  };
}

export function front(read=publicCache(),clock=()=>performance.now()) {
  const refillMs=5000;
  let credits=3;
  let updated=clock();
  return createServer(async(req,res)=>{
    const path=req.url;
    if (req.method==="GET" && path.split("?",1)[0]==="/crawl-budget") {
      const now=clock();
      credits=Math.min(3,credits+(now-updated)/refillMs);
      updated=now;
      res.setHeader("Cache-Control","no-store");
      if (credits<1) {
        res.writeHead(429,{"Retry-After":String(Math.ceil((1-credits)*refillMs/1000))}).end();
        return;
      }
      credits--;
      res.writeHead(204).end();
      return;
    }
    if (!paths.includes(path) || !["GET","HEAD"].includes(req.method) || req.headers.rsc || req.headers["next-router-state-tree"]) {
      res.writeHead(404).end();
      return;
    }
    try {
      const value=await read(path);
      if (!value) throw Error("No snapshot");
      const headers={...value.headers,"X-PubBug-Release":value.sha,"X-PubBug-Snapshot-Age":String(Math.floor((Date.now()-value.at)/1000))};
      if (headers.etag && req.headers["if-none-match"]===headers.etag) {
        res.writeHead(304,headers).end();
        return;
      }
      const gzip=/(^|,)\s*gzip\s*(,|$)/i.test(req.headers["accept-encoding"] ?? "");
      const data=gzip ? value.gzip : value.body;
      if (gzip) headers["content-encoding"]="gzip";
      res.writeHead(200,{...headers,"content-length":data.length}).end(req.method==="HEAD" ? undefined : data);
    } catch { res.writeHead(503).end(); }
  });
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const read=publicCache();
  front(read).listen(3281,"127.0.0.1");
  const warm=()=>Promise.all(paths.map(read)).catch(error=>console.warn(error.message));
  void warm();
  setInterval(warm,10000).unref();
}
