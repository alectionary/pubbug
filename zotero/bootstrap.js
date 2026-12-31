var PubBug = {
  index: buildIndex(PubBugSnapshot),
  active: false,
  panels: new Map(),
  column: null,
  section: null,
  timers: new Map(),
  lastRead: null,
  failed: false,
  busy: false,

  menu: null,
  dialogs: new Map(),
  ids(item) {
    if (!item?.isRegularItem()) return [];
    const extra = item.getField("extra") || "";
    const keys = new Set();
    const raw = item.getField("DOI") || extra.match(/^DOI:[ \t]*(\S+)[ \t]*$/im)?.[1] || "";
    const doi = raw.trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)/i, "").replace(/%2f/ig,"/");
    if (/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(doi)) keys.add(doi.toLowerCase());
    const pmid = extra.match(/^PMID:[ \t]*(\d{5,9})\s*$/im);
    if (pmid) keys.add("pmid:" + pmid[1]);
    const pmc = extra.match(/^PMCID:[ \t]*(PMC\d{4,10})\s*$/im);
    if (pmc) keys.add(pmc[1].toLowerCase());
    const preprint = extra.match(/^arXiv:[ \t]*(\d{4}\.\d{4,5})(?:v\d+)?(?:\s+\[[^\]]+\])?\s*$/im);
    if (preprint && !keys.size) keys.add("10.48550/arxiv." + preprint[1]);
    return [...keys];
  },

  paper(item) {
    return this.ids(item)[0] || "";
  },

  refresh() {
    for (const [body,ids] of this.panels) {
      if (!body.isConnected) this.panels.delete(body);
      else this.render(body,ids);
    }
    for (const [win,view] of this.dialogs) {
      if (win.closed || !view.dialog.isConnected) this.dialogs.delete(win);
      else this.drawList(view);
    }
  },

  async load() {
    if (this.busy || !this.active) return;
    this.busy = true;
    this.refresh();
    try {
      const result = await Zotero.HTTP.request("GET","https://pubbug.org/api/extension",{
        responseType:"json",timeout:15000,anonymous:true,
      });
      if (!this.active) return;
      if (result.getResponseHeader?.("X-PubBug-Index")==="partial") throw Error("Incomplete index");
      this.index = buildIndex(result.response);
      this.lastRead = new Date();
      this.failed = false;
    } catch {
      this.failed = true;
    } finally {
      this.busy = false;
      if (this.active) {
        this.refresh();
        Zotero.ItemTreeManager.refreshColumns();
      }
    }
  },

  badge(item) {
    if (!this.index) return "";
    const {label,priority,posts,checks} = matchReferences(this.index,this.ids(item));
    if (priority < 3 || label === "Check identifiers") return label;
    return [posts.length && posts.length + (posts.length===1?" post":" posts"),
      checks.length && checks.length + (checks.length===1?" check":" checks")].filter(Boolean).join(" · ");
  },

  make(body,tag,text,style="") {
    const el = body.ownerDocument.createElementNS("http://www.w3.org/1999/xhtml",tag);
    el.style.cssText = "display:block;max-width:100%;margin:5px 0;white-space:normal;overflow-wrap:anywhere;font:inherit;line-height:1.45;text-align:start;" + style;
    el.textContent = text;
    body.append(el);
    return el;
  },

  action(body,label,fn) {
    const button = this.make(body,"button",label,"padding:5px 9px;border-radius:5px;cursor:pointer");
    button.addEventListener("click",fn);
    return button;
  },

  freshness(body) {
    const status = this.busy ? "Refreshing public index…" : this.failed ?
      this.index ? "Couldn’t refresh. Showing previous matches." : "Index unavailable. No references checked." : "";
    if (!this.lastRead) this.make(body,"small","Using the bundled index. Community records are missing.");
    if (status) this.make(body,"strong",status);
    if (this.lastRead) this.make(body,"small","Index updated " + this.lastRead.toLocaleString(),"font-size:0.9em");
    this.action(body,"Refresh public index",()=>this.load()).disabled=this.busy;
  },

  render(body,keys) {
    body.replaceChildren();
    const ids = typeof keys === "string" ? [keys].filter(Boolean) : keys;
    if (!ids.length) {
      this.make(body,"p","Add a DOI, or put PMID, PMCID or arXiv in Extra to match this paper.");
      return;
    }
    const group = this.index && matchReferences(this.index,ids);
    if (group) {
      this.make(body,"strong",group.label,"font-weight:650");
      if (group.conflict) {
        this.make(body,"p","These IDs point to different papers. Review the DOI and Extra fields.");
        this.freshness(body);
        return;
      }
      if (group.priority===5) this.make(body,"p","No public record matched. This paper may never have been checked.");
      if (group.checks.length) {
        this.make(body,"p","Open a check to see its scope and evidence.");
        for (const row of group.checks.slice(0,3)) this.action(body,row.status==="retracted"?"Inspect retraction evidence ↗":row.title,()=>Zotero.launchURL("https://pubbug.org"+row.path));
      }
      if (group.posts.length) this.make(body,"strong","Reader discussion");
      for (const row of group.posts.slice(0,3)) this.action(body,row.title,()=>Zotero.launchURL("https://pubbug.org"+row.path));
    }
    const paper = group?.checks[0]?.doi || group?.posts[0]?.doi || ids[0];
    const page = "https://pubbug.org/paper/" + encodeURIComponent(paper);
    if (group?.priority < 5) this.action(body,"All records for this paper",()=>Zotero.launchURL(page));
    this.action(body,"Ask about this paper",()=>Zotero.launchURL(page+"?ask=1#compose-comment"));
    this.make(body,"small","Opening a link sends that ID to PubBug.","font-size:0.9em");
    this.freshness(body);
  },

  selection(win,items) {
    this.dialogs.get(win)?.dialog.close();
    const doc = win.document;
    const dialog = doc.createElementNS("http://www.w3.org/1999/xhtml","dialog");
    dialog.style.cssText="position:fixed;inset:0;margin:auto;box-sizing:border-box;font:menu;color:CanvasText;background:Canvas;border:1px solid GrayText;border-radius:10px;padding:22px 26px;width:min(720px,88vw);max-height:80vh;overflow:auto;box-shadow:0 12px 50px #0004";
    dialog.setAttribute("aria-label","PubBug reference check");
    doc.documentElement.append(dialog);
    this.action(dialog,"Close",()=>dialog.close()).style.float="right";
    this.make(dialog,"h2","PubBug reference check","font-size:1.4em;font-weight:650");
    const body = this.make(dialog,"div","");
    const view={dialog,body,items,onlyMatches:false,limit:50};
    this.dialogs.set(win,view);
    dialog.addEventListener("close",()=>{
      if (this.dialogs.get(win)===view) this.dialogs.delete(win);
      dialog.remove();
    },{once:true});
    this.drawList(view);
    dialog.showModal();
  },

  drawList(view) {
    const {body,items}=view;
    body.replaceChildren();
    if (!this.index) return this.freshness(body);
    const rows = items.map(item=>({
      title:item.getField("title") || "Untitled item",
      ...matchReferences(this.index,this.ids(item))
    })).sort((a,b)=>a.priority-b.priority);
    const matched = rows.filter(row=>row.priority<5);
    const skipped = rows.filter(row=>row.priority===6).length;
    const summary=[rows.length+" selected",matched.length+" matched",(rows.length-matched.length-skipped)+" no match"];
    if (skipped) summary.push(skipped+(skipped===1?" needs":" need")+" an ID check");
    this.make(body,"strong",summary.join(" · "),"font-weight:600;clear:both");
    this.make(body,"p","Matching stays in Zotero. Opening a link sends its ID to PubBug. A paper with no match may never have been checked.");
    if (!this.lastRead || this.failed) this.freshness(body);
    if (matched.length) {
      const actions=this.make(body,"div","","display:flex;align-items:center;gap:8px;flex-wrap:wrap");
      if (matched.length<rows.length) this.action(actions,view.onlyMatches?"Show all references":"Show matches only",()=>{
        view.onlyMatches=!view.onlyMatches;
        this.drawList(view);
      });
      const copy=this.action(actions,"Copy public matches",()=>{
        const source=this.lastRead ? "Index updated " + this.lastRead.toISOString().slice(0,10) : "Limited bundled index";
        try {
          Zotero.Utilities.Internal.copyTextToClipboard(reviewText(matched,source));
          feedback.textContent="Copied evidence links and public titles.";
        } catch {
          feedback.textContent="Couldn’t copy. Open the evidence to copy a link.";
        }
      });
      copy.title="Copy public titles and evidence links. Your notes and library fields stay private.";
      const feedback=this.make(body,"small","");
      feedback.setAttribute("role","status");
    }
    const visible=view.onlyMatches?matched:rows;
    for (const row of visible.slice(0,view.limit)) {
      const section=this.make(body,"div","","border-top:1px solid GrayText;padding:8px 0");
      const color=["#b12525","#935200","#935200","#00645e","#00645e"][row.priority];
      this.make(section,"strong",row.label,"font-weight:650;"+(color?"color:light-dark("+color+",#ffdcac)":""));
      this.make(section,"p",row.title,"font-weight:500");
      const first=row.checks[0] || row.posts[0];
      if (first) {
        const open=this.action(section,first.discussion?"Read discussion ↗":"Inspect evidence ↗",()=>Zotero.launchURL("https://pubbug.org"+first.path));
        open.title=first.title;
        open.setAttribute("aria-label",open.textContent+" — "+row.title);
      }
      if (row.conflict) this.make(section,"p","Review conflicting DOI and Extra fields.");
    }
    if (visible.length>view.limit) this.action(body,"Show more",()=>{
      view.limit+=50;
      this.drawList(view);
    });
    if (this.lastRead && !this.failed) this.freshness(body);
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
  PubBug.dialogs.get(window)?.dialog.remove();
  PubBug.dialogs.delete(window);
  window.clearInterval(PubBug.timers.get(window));
  PubBug.timers.delete(window);
}

async function startup({id, rootURI}) {
  for (const window of Zotero.getMainWindows()) onMainWindowLoad({window});
  PubBug.active = true;
  PubBug.menu = Zotero.MenuManager.registerMenu({
    pluginID:id, menuID:"pubbug-selection", target:"main/library/item",
    menus:[{
      menuType:"menuitem",l10nID:"pubbug-selection",icon:rootURI+"icon.png",
      onShowing:(_event,ctx)=>ctx.setVisible(ctx.items?.some(item=>item.isRegularItem()) || false),
      onCommand:(event,ctx)=>PubBug.selection(event.target.ownerDocument.defaultView || Zotero.getMainWindow(),ctx.items.filter(item=>item.isRegularItem()))
    }]
  });
  PubBug.column = await Zotero.ItemTreeManager.registerColumn({
    pluginID:id, dataKey:"pubbug-discussion", label:"PubBug",
    dataProvider:item=>PubBug.badge(item),
  });
  const label = {l10nID:"pubbug-discussion",icon:rootURI+"icon.png"};
  PubBug.section = Zotero.ItemPaneManager.registerSection({
    pluginID:id, paneID:"pubbug-discussion", header:label, sidenav:label,
    onRender:({body,item})=>{
      const key = PubBug.ids(item);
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
  if (PubBug.menu) Zotero.MenuManager.unregisterMenu(PubBug.menu);
  if (PubBug.section) Zotero.ItemPaneManager.unregisterSection(PubBug.section);
  if (PubBug.column) await Zotero.ItemTreeManager.unregisterColumn(PubBug.column);
}

function install() {}
function uninstall() {}
