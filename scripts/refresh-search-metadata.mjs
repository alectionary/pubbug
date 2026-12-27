import { readFile, rename, writeFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";

const file = process.env.PUBBUG_SEARCH_METADATA || "data/search-metadata.json";
const snapshot = await fetch("https://pubbug.org/api/home-data?part=rows", { signal: AbortSignal.timeout(30000) });
if (!snapshot.ok) throw Error("Directory unavailable");
const { rows } = await snapshot.json();
const saved = JSON.parse(await readFile(file, "utf8"));
const keys = new Set([...Object.keys(saved), ...rows.map(row => row.id.toLowerCase())]);
const missing = [...keys].filter(key => !saved[key] && /^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/i.test(key));
const clean = values => [...new Set(values.filter(Boolean).map(value => value.trim()).filter(Boolean))];

const throttled = new Set();
async function read(url) {
  const host = new URL(url).hostname;
  if (throttled.has(host)) throw Error("Provider throttled");
  await pause(350);
  const response = await fetch(url, { signal: AbortSignal.timeout(25000), headers: { "User-Agent": "PubBug/1.0 (https://pubbug.org)" } });
  if (response.status === 429) throttled.add(host);
  if (!response.ok) throw Error(String(response.status));
  return response.json();
}
let previous = Object.keys(saved).length;
async function save() {
  const entries = [...keys].toSorted().filter(key => saved[key]).map(key => [key, saved[key]]);
  if (entries.length > previous) {
    const next = file + ".next";
    await writeFile(next, JSON.stringify(Object.fromEntries(entries))+"\n");
    await rename(next, file);
    previous = entries.length;
  }
  console.log(entries.length, "of", keys.size);
}

for (let i = 0; i < missing.length; i += 28) {
  const batch = missing.slice(i,i+28);
  const url = new URL("https://www.ebi.ac.uk/europepmc/webservices/rest/search");
  url.search = new URLSearchParams({query:batch.map(key => 'DOI:"'+key+'"').join(" OR "),format:"json",resultType:"core",pageSize:"100"}).toString();
  try {
    const data = await read(url);
    for (const work of data.resultList.result) {
      const key = work.doi?.toLowerCase();
      if (!batch.includes(key) || saved[key]) continue;
      const authors = clean((work.authorList?.author ?? []).map(a => [a.firstName,a.lastName].filter(Boolean).join(" ") || a.fullName || a.collectiveName));
      const topics = clean([...(work.keywordList?.keyword ?? []), ...(work.meshHeadingList?.meshHeading ?? []).map(m => m.descriptorName)]);
      if (authors.length) saved[key] = {authors,topics,source:"Europe PMC"};
    }
  } catch (error) { console.log("Batch",i,error.message); }
  if (i % 280 === 0) await save();
}
await save();
const remaining = missing.filter(key => !saved[key]);
if (remaining.length > 300) throw Error("Check batch availability before fallback");
for (const key of remaining) {
  try {
    const { message } = await read("https://api.crossref.org/works/" + encodeURIComponent(key));
    if (message.DOI.toLowerCase() !== key) continue;
    const authors = clean((message.author ?? []).map(a => [a.given,a.family].filter(Boolean).join(" ") || a.name));
    if (authors.length) saved[key] = {authors,topics:[],source:"Crossref"};
  } catch (error) { console.log(key,error.message); }
}
await save();
const unresolved = missing.filter(key => !saved[key]);
for (const key of unresolved) {
  try {
    const { data } = await read("https://api.datacite.org/dois/" + encodeURIComponent(key));
    if (data.id.toLowerCase() !== key) continue;
    const authors = clean((data.attributes.creators ?? []).map(a => [a.givenName,a.familyName].filter(Boolean).join(" ") || a.name));
    if (authors.length) saved[key] = {authors,topics:[],source:"DataCite"};
  } catch (error) { console.log(key,error.message); }
}
await save();
for (const key of unresolved.filter(doi => !saved[doi])) {
  try {
    const { data } = await read("https://api.japanlinkcenter.org/v2/dois/" + key);
    if (data.doi.toLowerCase() !== key) continue;
    const authors = clean((data.creator_list ?? []).map(creator => {
      const names = creator.names ?? [];
      const name = names.find(item => item.lang === "en") ?? names[0];
      if (!name) return "";
      const parts = name.lang === "ja" ? [name.last_name,name.first_name] : [name.first_name,name.last_name];
      return parts.filter(Boolean).join(" ") || name.name;
    }));
    if (authors.length) saved[key] = {authors,topics:[],source:"JaLC"};
  } catch (error) { console.log(key,error.message); }
}
await save();
const finalKeys = unresolved.filter(key => !saved[key]);
for (let i=0; i<finalKeys.length; i+=20) {
  const batch = finalKeys.slice(i,i+20);
  const url = new URL("https://api.openalex.org/works");
  url.search = new URLSearchParams({filter:"doi:"+batch.join("|"),select:"doi,authorships","per-page":"50"}).toString();
  const response = await read(url).catch(error => {
    console.log("OpenAlex unavailable, retrying on the next refresh",error.message);
    return null;
  });
  if (!response) break;
  for (const work of response.results) {
    const key = work.doi?.replace(/^https:\/\/doi.org\//,"").toLowerCase();
    if (!batch.includes(key)) continue;
    const authors = clean(work.authorships.map(a=>a.author.display_name));
    if (authors.length) saved[key] = {authors,topics:[],source:"OpenAlex"};
  }
}
await save();
