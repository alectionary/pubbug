import { ArrowRight, Rss, Search } from "lucide-react";
import { Copy } from "@/components/CopyButton";
import { paperLink } from "@/lib/community-meta";
import { discussionResults } from "@/lib/discussion-results";
import { excerpt, filters, searchOptions, searchPath, searchPosts } from "@/lib/domain/discussion-search";
import { sourceHost } from "@/lib/domain/discussion";
import { buildMetadata } from "@/lib/seo";
import styles from "./search.module.css";

export const dynamic = "force-dynamic";
export const metadata = buildMetadata({
  title: "Search paper discussions",
  description:
    "Search public discussions, author replies, sources and formal checks by phrase, figure, paper, DOI or contributor handle.",
  path: "/discussions/search",
  ogImage: "/api/og/page-discussions",
  robots: { index: false, follow: true },
});
const dates = new Intl.DateTimeFormat("en-GB",{ day:"numeric", month:"short", year:"numeric", timeZone:"UTC" });
const pageSize = 15;

function SourceLink({ url }: { url?: string | undefined }) {
  const host = sourceHost(url);
  if (!host || !url) return null;
  return (
    <a href={url} target="_blank" rel="noreferrer nofollow ugc">
      Source · {host} ↗
    </a>
  );
}

function Mark({text, terms}: {text:string; terms:string[]}) {
  if (!terms.length) return text;
  const tokens = terms.toSorted((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));
  const parts = [];
  let offset = 0;
  for (const match of text.matchAll(new RegExp(tokens.join("|"), "giu"))) {
    parts.push(text.slice(offset,match.index), <mark key={match.index}>{match[0]}</mark>);
    offset = match.index + match[0].length;
  }
  return [...parts, text.slice(offset)];
}

export default async function Page({searchParams}: {
  searchParams: Promise<{q?:string;type?:string;page?:string}>;
}) {
  const params = await searchParams;
  const options = searchOptions(params.q,params.type);
  const {query,filter,terms} = options;
  const index = await discussionResults().catch(()=>null);
  const all = searchPosts(index || [],{...options,filter:"all"});
  const results = searchPosts(all,{...options,terms:[],query:""});
  const total = results.length;
  const pages = Math.ceil(total / pageSize);
  const page = Math.max(1,Math.min(pages,Math.floor(Number(params.page)) || 1));
  const feed = searchPath(options,1,true);
  return <section className={styles.wrap}>
    <a className={styles.back} href="/discussions">← Paper discussions</a>
    <h1>Search discussions</h1>
    <form action="/discussions/search" role="search">
      <label htmlFor="find-posts">Search by phrase, figure, paper, DOI or @name</label>
      <div className={styles.field}>
        <Search size={20} aria-hidden="true"/>
        {filter !== "all" && <input type="hidden" name="type" value={filter}/>}
        <input id="find-posts" key={query} type="search" name="q" maxLength={240} placeholder={'Try “Table 2”'} defaultValue={query}/>
        <button type="submit">Search</button>
      </div>
    </form>
    <nav aria-label="Filter results" className={styles.filters}>
      {Object.entries(filters).map(([key,name])=>{
        const choice = searchOptions(query,key);
        const count = searchPosts(all,{...choice,terms:[],query:""}).length;
        return <a key={key} href={searchPath(choice)} aria-current={key===filter?"page":undefined}>{name} {index && <span>{count}</span>}</a>;
      })}
    </nav>
    <div className={styles.info}>
      <span>{index && <b>{total} {total===1?"post":"posts"}</b>}{query && <> matching “{query}” · <a href={searchPath({...options,query:""})}>Clear</a></>}</span>
      <details>
        <summary><Rss size={15} aria-hidden="true"/> Follow this search</summary>
        <p>Paste into your RSS reader for new public matches. The URL includes your search terms.</p>
        <div className={styles.links}><a href={feed}>Open RSS</a><Copy label="Copy feed link" value={"https://pubbug.org"+feed}/></div>
      </details>
    </div>
    {!index ? <p role="status">Discussions are unavailable. <a href={searchPath(options,page)}>Retry</a></p> : total === 0 && <div className={styles.empty}>
      <h2>No matches here</h2>
      <p>{all.length ? <a href={searchPath({...options,filter:"all"})}>See all matching posts</a> : "Try fewer words, or look up a paper to start the discussion."}</p>
      <a href={"/?papers=1" + (query ? "&q=" + encodeURIComponent(query) : "")}>Find a paper →</a>
    </div>}
    {results.slice((page-1)*pageSize,page*pageSize).map(post=><article key={post.number}>
      <div className={styles.meta}>
        <strong>{post.type}</strong>
        {post.hasFigure && <span>Annotated figure</span>}
        {post.hasMath && <span>Verified math</span>}
        {post.disclosure && <span>{post.disclosure}</span>}
        {post.name.startsWith("@") ? <a href={searchPath(searchOptions(post.name,"all"))}>{post.name}</a> : <span>Anonymous</span>}
        <time dateTime={new Date(post.date).toISOString()}>{dates.format(post.date)}</time>
      </div>
      <h2><a href={"/records/" + post.number}><Mark text={excerpt(post.body,terms)} terms={terms}/></a></h2>
      {post.quote && <blockquote><Mark text={excerpt(post.quote,terms,160)} terms={terms}/></blockquote>}
      <p className={styles.paper}>
        {post.location && post.location !== "Paper" && <b><Mark text={post.location} terms={terms}/> · </b>}
        <a href={paperLink(post.doi)}><Mark text={post.title} terms={terms}/></a>
        <span>{[post.journal,post.year,post.doi !== post.title && post.doi].filter(Boolean).join(" · ")}</span>
      </p>
      <div className={styles.links}>
        <a href={post.target}>Read in context <ArrowRight size={15} aria-hidden="true"/></a>
        {post.replies > 0 && <a href={"/records/"+post.number+"#discussion"}>{post.replies} {post.replies===1?"reply":"replies"}</a>}
        <SourceLink url={post.source} />
        <a href={"/records/"+post.number+"/citation"}>Cite</a>
        <Copy label="Copy link" value={post.url}/>
      </div>
    </article>)}
    {pages>1 && <nav aria-label="Search pages" className={styles.pager}>
      {page>1 && <a rel="prev" href={searchPath(options,page-1)}>← Previous</a>}
      <span>Page {page} of {pages}</span>
      {page<pages && <a rel="next" href={searchPath(options,page+1)}>Next →</a>}
    </nav>}
    <p className={styles.note}>Searches public posts and checks. Author labels are self-declared; Checks &amp; tools covers agent and tool-disclosed posts.</p>
  </section>;
}
