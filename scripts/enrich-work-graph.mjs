#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const outPath = path.join(root, "data", "work-graph.json");
const headers = {
  "User-Agent": "PubBug/1 (https://pubbug.org; mailto:hello@pubbug.org)",
  Accept: "application/json",
};

function shortId(raw) {
  if (typeof raw !== "string" || !raw) return "";
  return raw
    .replace(/^https?:\/\/(?:openalex\.org|orcid\.org|ror\.org)\//i, "")
    .replace(/^(?:fields|subfields|domains|topics)\//i, "")
    .trim();
}

function cleanDoi(raw) {
  if (typeof raw !== "string") return "";
  const m = raw.trim().match(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi:\s*)?(10\.\d{4,9}\/\S+)$/i);
  return m ? m[1].replace(/[.,;)]+$/, "").toLowerCase() : "";
}

function collectDois() {
  const dois = new Set();
  const add = (raw) => {
    const d = cleanDoi(raw);
    if (d) dois.add(d);
  };
  const ledger = JSON.parse(fs.readFileSync(path.join(root, "data", "ledger.json"), "utf8"));
  for (const c of ledger.cases || []) {
    add(c.doi);
    for (const w of c.works || []) add(w.doi);
  }
  for (const file of ["cases.json", "checks.json", "paper-observations.json", "workbook-observations.json"]) {
    const full = path.join(root, "data", file);
    if (!fs.existsSync(full)) continue;
    const rows = JSON.parse(fs.readFileSync(full, "utf8"));
    for (const row of rows) add(row.doi);
  }
  return [...dois].toSorted();
}

async function fetchJson(url, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(15000) });
      if (res.status === 429 || res.status >= 500) {
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
          continue;
        }
        return null;
      }
      if (!res.ok) return null;
      return await res.json();
    } catch {
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
        continue;
      }
      return null;
    }
  }
  return null;
}

async function fetchOpenAlexWorks(dois) {
  const byDoi = new Map();
  const select = [
    "id",
    "doi",
    "title",
    "publication_year",
    "type",
    "cited_by_count",
    "is_retracted",
    "open_access",
    "primary_location",
    "primary_topic",
    "authorships",
    "awards",
    "funders",
    "ids",
  ].join(",");

  for (let i = 0; i < dois.length; i += 35) {
    const chunk = dois.slice(i, i + 35);
    const filter = "doi:" + chunk.map((d) => "https://doi.org/" + d).join("|");
    const url = `https://api.openalex.org/works?filter=${encodeURIComponent(filter)}&select=${select}&per-page=50&mailto=hello@pubbug.org`;
    const data = await fetchJson(url);
    for (const w of data?.results || []) {
      const d = cleanDoi(w.doi);
      if (d) byDoi.set(d, w);
    }
  }
  return byDoi;
}

async function fetchOpenAlexEntities(endpoint, ids, select) {
  const map = new Map();
  const unique = [...new Set(ids.filter(Boolean))].toSorted();
  for (let i = 0; i < unique.length; i += 40) {
    const chunk = unique.slice(i, i + 40);
    const filter = "openalex:" + chunk.join("|");
    const url = `https://api.openalex.org/${endpoint}?filter=${encodeURIComponent(filter)}&select=${select}&per-page=50&mailto=hello@pubbug.org`;
    const data = await fetchJson(url);
    for (const item of data?.results || []) {
      const id = shortId(item.id);
      if (id) map.set(id, item);
    }
  }
  return map;
}

async function fetchCrossrefExtras(dois) {
  const map = new Map();
  const concurrency = 4;
  let index = 0;

  async function worker() {
    while (index < dois.length) {
      const doi = dois[index++];
      const data = await fetchJson(
        `https://api.crossref.org/works/${encodeURIComponent(doi)}?mailto=hello@pubbug.org`,
        1,
      );
      const msg = data?.message;
      if (!msg) continue;
      const funders = [];
      for (const f of Array.isArray(msg.funder) ? msg.funder : []) {
        const name = typeof f.name === "string" ? f.name.trim() : "";
        if (!name) continue;
        const crossrefId = typeof f.DOI === "string" ? f.DOI.trim() : "";
        const awards = Array.isArray(f.award)
          ? f.award.filter((a) => typeof a === "string" && a.trim()).map((a) => a.trim())
          : [];
        funders.push({ name, crossrefId: crossrefId || null, awards });
      }
      const updates = [];
      const seen = new Set();
      for (const u of Array.isArray(msg["updated-by"]) ? msg["updated-by"] : []) {
        const uDoi = cleanDoi(u.DOI);
        if (!uDoi || seen.has(uDoi)) continue;
        seen.add(uDoi);
        const parts = u.updated?.["date-parts"]?.[0];
        updates.push({
          type: typeof u.type === "string" ? u.type : "update",
          label: typeof u.label === "string" ? u.label : "Update",
          doi: uDoi,
          date: Array.isArray(parts) ? parts.join("-") : null,
        });
      }
      const publisher = typeof msg.publisher === "string" ? msg.publisher.trim() : null;
      map.set(doi, { funders, updates, publisher });
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  return map;
}

function normalizeFunderKey(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function pickPublisher(rawSource, crPublisher) {
  const lineage = Array.isArray(rawSource?.host_organization_lineage_names)
    ? rawSource.host_organization_lineage_names.filter((x) => typeof x === "string" && x.trim())
    : [];
  if (lineage.length > 0) return lineage[lineage.length - 1];
  if (typeof rawSource?.host_organization_name === "string" && rawSource.host_organization_name.trim()) {
    return rawSource.host_organization_name.trim();
  }
  return crPublisher || null;
}

function sortRecord(obj) {
  return Object.fromEntries(
    Object.entries(obj).toSorted(([a], [b]) => a.localeCompare(b)),
  );
}

async function main() {
  const dois = collectDois();
  console.log(`Enriching ${dois.length} unique DOIs from OpenAlex + Crossref...`);

  const [oaWorks, crossrefMap] = await Promise.all([
    fetchOpenAlexWorks(dois),
    fetchCrossrefExtras(dois),
  ]);

  const sourceIds = [];
  const oaFunderIds = [];
  for (const w of oaWorks.values()) {
    const sId = shortId(w.primary_location?.source?.id);
    if (sId) sourceIds.push(sId);
    for (const a of w.awards || []) {
      const fId = shortId(a.funder_id);
      if (fId) oaFunderIds.push(fId);
    }
    for (const f of w.funders || []) {
      const fId = shortId(f.id);
      if (fId) oaFunderIds.push(fId);
    }
  }

  const [oaSources, oaFunders] = await Promise.all([
    fetchOpenAlexEntities(
      "sources",
      sourceIds,
      "id,display_name,issn_l,host_organization_name,works_count,type",
    ),
    fetchOpenAlexEntities("funders", oaFunderIds, "id,display_name,country_code,works_count,ids"),
  ]);

  const works = {};
  const researchers = {};
  const institutions = {};
  const funders = {};
  const funderByName = new Map();
  const funderByCrossref = new Map();
  const venues = {};
  const fields = {};
  const subfields = {};
  const topics = {};

  function registerFunder({ id, name, ror, crossrefId, countryCode, worksCount }) {
    if (!name) return null;
    const cleanName = name.trim();
    const norm = normalizeFunderKey(cleanName);
    const existingId =
      (id && funders[id] ? id : null) ||
      (crossrefId && funderByCrossref.get(crossrefId.toLowerCase())) ||
      funderByName.get(norm);
    const key = existingId || id || (crossrefId ? `cr:${crossrefId.toLowerCase()}` : `fn:${norm.replace(/\s+/g, "-")}`);
    const cur = funders[key] || {
      id: key,
      name: cleanName,
      ror: null,
      crossrefId: null,
      countryCode: null,
      worksCount: null,
    };
    if (ror && !cur.ror) cur.ror = ror;
    if (crossrefId && !cur.crossrefId) cur.crossrefId = crossrefId;
    if (countryCode && !cur.countryCode) cur.countryCode = countryCode;
    if (typeof worksCount === "number" && cur.worksCount === null) cur.worksCount = worksCount;
    funders[key] = cur;
    funderByName.set(norm, key);
    if (cur.crossrefId) funderByCrossref.set(cur.crossrefId.toLowerCase(), key);
    return key;
  }

  for (const [id, f] of oaFunders.entries()) {
    registerFunder({
      id,
      name: f.display_name || id,
      ror: shortId(f.ids?.ror) || null,
      crossrefId: cleanDoi(f.ids?.doi) || null,
      countryCode: f.country_code || null,
      worksCount: typeof f.works_count === "number" ? f.works_count : null,
    });
  }

  for (const [id, s] of oaSources.entries()) {
    venues[id] = {
      id,
      name: s.display_name || id,
      issn: s.issn_l || null,
      publisher: pickPublisher(s, null),
      imprint: s.host_organization_name || null,
      worksCount: typeof s.works_count === "number" ? s.works_count : null,
      type: s.type || null,
    };
  }

  for (const doi of dois) {
    const oa = oaWorks.get(doi);
    const cr = crossrefMap.get(doi);
    if (!oa && !cr) continue;

    let venueId = null;
    const rawSource = oa?.primary_location?.source;
    if (rawSource?.id) {
      venueId = shortId(rawSource.id);
      if (!venues[venueId]) {
        venues[venueId] = {
          id: venueId,
          name: rawSource.display_name || venueId,
          issn: rawSource.issn_l || null,
          publisher: pickPublisher(rawSource, cr?.publisher || null),
          imprint: rawSource.host_organization_name || null,
          worksCount: null,
          type: rawSource.type || null,
        };
      } else if (!venues[venueId].publisher && cr?.publisher) {
        venues[venueId].publisher = cr.publisher;
      }
    }

    let fieldId = null;
    let subfieldId = null;
    let topicId = null;
    const pt = oa?.primary_topic;
    if (pt) {
      const f = pt.field;
      const sf = pt.subfield;
      const dom = pt.domain;
      if (f?.id) {
        fieldId = shortId(f.id);
        fields[fieldId] = {
          id: fieldId,
          name: f.display_name || fieldId,
          domain: dom?.display_name || "Other",
        };
      }
      if (sf?.id) {
        subfieldId = shortId(sf.id);
        subfields[subfieldId] = {
          id: subfieldId,
          name: sf.display_name || subfieldId,
          fieldId,
        };
      }
      if (pt.id) {
        topicId = shortId(pt.id);
        topics[topicId] = {
          id: topicId,
          name: pt.display_name || topicId,
          subfieldId,
          fieldId,
        };
      }
    }

    const authorships = [];
    for (const a of oa?.authorships || []) {
      const rId = shortId(a.author?.id);
      if (!rId) continue;
      if (!researchers[rId]) {
        researchers[rId] = {
          id: rId,
          name: a.author?.display_name || a.raw_author_name || rId,
          orcid: shortId(a.author?.orcid) || null,
        };
      } else if (!researchers[rId].orcid && a.author?.orcid) {
        researchers[rId].orcid = shortId(a.author.orcid);
      }
      const instIds = [];
      for (const inst of a.institutions || []) {
        const iId = shortId(inst.id);
        if (!iId) continue;
        instIds.push(iId);
        if (!institutions[iId]) {
          institutions[iId] = {
            id: iId,
            name: inst.display_name || iId,
            ror: shortId(inst.ror) || null,
            countryCode: inst.country_code || null,
            type: inst.type || null,
          };
        }
      }
      authorships.push({
        researcherId: rId,
        position: a.author_position || "middle",
        isCorresponding: Boolean(a.is_corresponding),
        institutionIds: [...new Set(instIds)],
      });
    }

    const awards = [];
    const awardSeen = new Set();
    const pushAward = (funderId, awardId) => {
      if (!funderId) return;
      const cleanAward = typeof awardId === "string" && awardId.trim() ? awardId.trim() : null;
      const dedupeKey = `${funderId}::${(cleanAward || "").toLowerCase()}`;
      if (awardSeen.has(dedupeKey)) return;
      awardSeen.add(dedupeKey);
      awards.push({ funderId, awardId: cleanAward });
    };

    for (const a of oa?.awards || []) {
      const fId = registerFunder({
        id: shortId(a.funder_id) || null,
        name: a.funder_display_name || "",
        ror: null,
        crossrefId: null,
        countryCode: null,
        worksCount: null,
      });
      pushAward(fId, a.funder_award_id);
    }

    for (const f of oa?.funders || []) {
      const fId = registerFunder({
        id: shortId(f.id) || null,
        name: f.display_name || "",
        ror: shortId(f.ror) || null,
        crossrefId: null,
        countryCode: null,
        worksCount: null,
      });
      if (!awards.some((a) => a.funderId === fId)) {
        pushAward(fId, null);
      }
    }

    for (const cf of cr?.funders || []) {
      const fId = registerFunder({
        id: null,
        name: cf.name,
        ror: null,
        crossrefId: cf.crossrefId,
        countryCode: null,
        worksCount: null,
      });
      if (cf.awards.length) {
        for (const aw of cf.awards) pushAward(fId, aw);
      } else if (!awards.some((a) => a.funderId === fId)) {
        pushAward(fId, null);
      }
    }

    works[doi] = {
      doi,
      openAlexId: shortId(oa?.id) || null,
      year: typeof oa?.publication_year === "number" ? oa.publication_year : null,
      type: oa?.type || null,
      citedByCount: typeof oa?.cited_by_count === "number" ? oa.cited_by_count : null,
      isRetracted: Boolean(oa?.is_retracted),
      isOa: Boolean(oa?.open_access?.is_oa),
      oaStatus: oa?.open_access?.oa_status || null,
      venueId,
      publisher: (venueId && venues[venueId]?.publisher) || cr?.publisher || null,
      fieldId,
      subfieldId,
      topicId,
      authorships,
      awards,
      updates: cr?.updates || [],
    };
  }

  const payload = {
    schema: "pubbug.work-graph.v1",
    generatedAt: new Date().toISOString().slice(0, 10),
    sources: ["openalex", "crossref"],
    stats: {
      requestedDois: dois.length,
      enrichedWorks: Object.keys(works).length,
      researchers: Object.keys(researchers).length,
      institutions: Object.keys(institutions).length,
      funders: Object.keys(funders).length,
      venues: Object.keys(venues).length,
      fields: Object.keys(fields).length,
      topics: Object.keys(topics).length,
    },
    works: sortRecord(works),
    researchers: sortRecord(researchers),
    institutions: sortRecord(institutions),
    funders: sortRecord(funders),
    venues: sortRecord(venues),
    fields: sortRecord(fields),
    subfields: sortRecord(subfields),
    topics: sortRecord(topics),
  };

  fs.writeFileSync(outPath, JSON.stringify(payload) + "\n");
  console.log("Wrote", outPath, payload.stats);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
