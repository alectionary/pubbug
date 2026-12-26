var PubBug = {
  index: null,
  active: false,
  panels: new Map(),
  column: null,
  section: null,
  timers: new Map(),
  lastRead: null,
  failed: false,
  busy: false,

  paper(item) {
    if (!item || !item.isRegularItem()) return "";
    const doi = (item.getField("DOI") || "").trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "");
    if (/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi)) return doi.toLowerCase();
    const extra = item.getField("extra") || "";
    const pmid = extra.match(/^PMID:\s*(\d{5,9})\s*$/im);
    if (pmid) return "pmid:" + pmid[1];
    const pmc = extra.match(/^PMCID:\s*(PMC\d{4,10})\s*$/im);
    if (pmc) return pmc[1].toLowerCase();
    const preprint = extra.match(/^arXiv:\s*(\d{4}\.\d{4,5})(?:v\d+)?\s*$/im);
    return preprint ? "10.48550/arxiv." + preprint[1] : "";
  },

  build(rows) {
    if (!Array.isArray(rows) || !rows.length) throw Error("Index unavailable");
    const index = new Map();
    for (const row of rows) {
      if (!Array.isArray(row?.keys) || typeof row.id !== "string" || typeof row.title !== "string") continue;
      const post = /^D-\d+$/.test(row.id);
      if (post && row.status !== "published") continue;
      const kind = post && row.reader ? "discussion" : "check";
      for (const id of row.keys) {
        if (typeof id !== "string" || !id) continue;
        const key = id.toLowerCase();
        if (!index.has(key)) index.set(key,{discussion:[],check:[]});
        index.get(key)[kind].push({label:row.title.slice(0,200),number:post ? Number(row.id.slice(2)) : 0});
      }
    }
    if (!index.size) throw Error("No records");
    return index;
  },

  async load() {
    if (this.busy || !this.active) return;
    this.busy = true;
    try {
      const result = await Zotero.HTTP.request("GET","https://pubbug.org/api/extension",{
        responseType:"json",timeout:15000,anonymous:true,
      });
      if (!this.active) return;
      this.index = this.build(result.response);
      this.lastRead = new Date();
      this.failed = false;
    } catch {
      this.failed = true;
    } finally {
      this.busy = false;
      if (this.active) {
        for (const [body,id] of this.panels) {
          if (!body.isConnected) this.panels.delete(body);
          else this.render(body,id);
        }
        Zotero.ItemTreeManager.refreshColumns();
      }
    }
  },

  badge(item) {
    const id = this.paper(item);
    const group = id && this.index?.get(id);
    return group ? [group.discussion.length && group.discussion.length + (group.discussion.length===1?" post":" posts"),
      group.check.length && group.check.length + (group.check.length===1?" check":" checks")].filter(Boolean).join(" · ") : "";
  },

  render(body,id) {
    body.replaceChildren();
    const make = (tag,text)=>{
      const el = body.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml",tag);
      el.style.cssText = "display:block;max-width:100%;margin:5px 0;white-space:normal;overflow-wrap:anywhere;line-height:1.45;text-align:start;font:inherit";
      el.textContent = text;
      body.append(el);
      return el;
    };
    const action = (label,fn)=>{
      const button = make("button",label);
      button.style.padding = "5px 8px";
      button.addEventListener("click",fn);
    };
    if (!id) {
      make("p","Add a DOI, PubMed ID or arXiv ID to match this paper.");
      return;
    }
    const group = this.index?.get(id);
    const page = "https://pubbug.org/paper/" + encodeURIComponent(id);
    if (this.failed) make("p",this.index ? "Couldn’t refresh. Showing the previous matches." : "PubBug is unavailable.");
    if (!this.index && !this.failed) make("p","Loading the public index…");
    if (this.index && !group) make("p","No indexed posts or checks for this ID.");
    if (group) {
      const list = group.discussion.toSorted((a,b)=>b.number-a.number);
      if (list.length) {
        make("strong",list.length + (list.length===1?" discussion post":" discussion posts"));
        for (const post of list.slice(0,3)) action(post.label,()=>Zotero.launchURL("https://pubbug.org/records/"+post.number));
      }
      if (group.check.length) make("p",group.check.length + (group.check.length===1?" check":" checks") + " · " + group.check[0].label);
    }
    if (group) action("Read on PubBug",()=>Zotero.launchURL(page+"#discussion"));
    action("Ask about this paper",()=>Zotero.launchURL(page+"?ask=1#compose-comment"));
    if (this.lastRead) make("small","Index updated " + this.lastRead.toLocaleString());
    action("Refresh public index",()=>this.load());
  }
};

function onMainWindowLoad({window}) {
  window.MozXULElement.insertFTLIfNeeded("pubbug.ftl");
  if (PubBug.timers.has(window)) return;
  const timer = window.setInterval(()=>{
    if (PubBug.active && Date.now() - (PubBug.lastRead?.getTime() || 0) > 3500000) void PubBug.load();
  },3600000);
  PubBug.timers.set(window,timer);
}

function onMainWindowUnload({window}) {
  window.clearInterval(PubBug.timers.get(window));
  PubBug.timers.delete(window);
}

async function startup({id, rootURI}) {
  for (const window of Zotero.getMainWindows()) onMainWindowLoad({window});
  PubBug.active = true;
  PubBug.column = await Zotero.ItemTreeManager.registerColumn({
    pluginID:id, dataKey:"pubbug-discussion", label:"PubBug",
    dataProvider:item=>PubBug.badge(item),
  });
  const label = {l10nID:"pubbug-discussion",icon:rootURI+"icon.png"};
  PubBug.section = Zotero.ItemPaneManager.registerSection({
    pluginID:id, paneID:"pubbug-discussion", header:label, sidenav:label,
    onRender:({body,item})=>{
      const key = PubBug.paper(item);
      PubBug.panels.set(body,key);
      PubBug.render(body,key);
    },
    onDestroy:({body})=>PubBug.panels.delete(body),
  });
  void PubBug.load();
}

async function shutdown() {
  PubBug.active = false;
  PubBug.panels.clear();
  for (const window of PubBug.timers.keys()) onMainWindowUnload({window});
  if (PubBug.section) Zotero.ItemPaneManager.unregisterSection(PubBug.section);
  if (PubBug.column) await Zotero.ItemTreeManager.unregisterColumn(PubBug.column);
}

function install() {}
function uninstall() {}
