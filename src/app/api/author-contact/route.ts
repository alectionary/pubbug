import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { getProcessMap, setBoundedLru } from "@/lib/process-cache";
import { normalizeIdentifier } from "@/lib/proof";

const MAX_RATE_BUCKETS = 2_000;
const contactBuckets = getProcessMap<string, { count: number; reset: number }>(
  "api:author-contact:buckets",
);

function allowContactLookup(req: NextRequest): boolean {
  const key =
    req.headers.get("x-real-ip") ||
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "local";
  if (key === "local") return true;
  const now = Date.now();
  const current = contactBuckets.get(key);
  if (!current || current.reset <= now) {
    setBoundedLru(contactBuckets, key, { count: 1, reset: now + 300_000 }, MAX_RATE_BUCKETS);
    return true;
  }
  if (current.count >= 40) return false;
  current.count += 1;
  return true;
}

type AuthorContact = {
  name: string;
  email?: string | undefined;
  orcid?: string | undefined;
  corresponding: boolean;
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;

async function fetchJson(url: string, timeoutMs = 4500): Promise<Record<string, unknown> | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: {
        "User-Agent": "PubBug/1 (https://github.com/dnncha/pubbug)",
        Accept: "application/json",
      },
      cache: "no-store",
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function GET(req: NextRequest) {
  if (!allowContactLookup(req)) {
    return NextResponse.json(
      { error: "Too many author lookups from this network. Try again shortly." },
      { status: 429 },
    );
  }
  const raw = req.nextUrl.searchParams.get("doi")?.trim() || "";
  if (!raw || raw.length > 180) {
    return NextResponse.json({ error: "Provide a DOI or PMID." }, { status: 400 });
  }
  const id = normalizeIdentifier(raw);
  if (process.env.PUBBUG_LIVE === "0") {
    return NextResponse.json(
      { doi: id, title: "", journal: "", authors: [] },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const epmcQuery = id.startsWith("PMID:")
    ? `EXT_ID:${id.slice(5)} AND SRC:MED`
    : `DOI:"${id}"`;
  const [epmc, crossref] = await Promise.all([
    fetchJson(
      "https://www.ebi.ac.uk/europepmc/webservices/rest/search?format=json&resultType=core&pageSize=1&query=" +
        encodeURIComponent(epmcQuery),
    ),
    id.startsWith("10.")
      ? fetchJson("https://api.crossref.org/works/" + encodeURIComponent(id))
      : Promise.resolve(null),
  ]);

  const epmcItem = (
    epmc?.resultList as { result?: Array<Record<string, unknown>> } | undefined
  )?.result?.[0];
  const crMsg = crossref?.message as Record<string, unknown> | undefined;

  const title =
    (typeof epmcItem?.title === "string" && epmcItem.title.replace(/<[^>]+>/g, "").trim()) ||
    (Array.isArray(crMsg?.title) && typeof crMsg.title[0] === "string"
      ? crMsg.title[0].replace(/<[^>]+>/g, "").trim()
      : "") ||
    "";
  const journal =
    (typeof epmcItem?.journalTitle === "string" && epmcItem.journalTitle.trim()) ||
    (Array.isArray(crMsg?.["container-title"]) && typeof crMsg["container-title"][0] === "string"
      ? crMsg["container-title"][0].trim()
      : "") ||
    "";

  const contacts: AuthorContact[] = [];
  const epmcAuthors = (
    epmcItem?.authorList as { author?: Array<Record<string, unknown>> } | undefined
  )?.author;
  if (Array.isArray(epmcAuthors)) {
    for (const a of epmcAuthors) {
      const name =
        (typeof a.fullName === "string" && a.fullName.trim()) ||
        [a.firstName, a.lastName].filter((v): v is string => typeof v === "string").join(" ").trim();
      if (!name) continue;
      const affs = (
        a.authorAffiliationDetailsList as {
          authorAffiliation?: Array<{ affiliation?: string }>;
        } | undefined
      )?.authorAffiliation;
      const affText = Array.isArray(affs)
        ? affs.map((x) => x.affiliation || "").join(" ")
        : "";
      const email = affText.match(EMAIL_RE)?.[0];
      const orcid =
        (a.authorId as { type?: string; value?: string } | undefined)?.type === "ORCID"
          ? (a.authorId as { value?: string }).value
          : undefined;
      contacts.push({
        name,
        email,
        orcid,
        corresponding: Boolean(email),
      });
    }
  }

  if (contacts.length === 0 && Array.isArray(crMsg?.author)) {
    for (const a of crMsg.author as Array<{ given?: string; family?: string; ORCID?: string }>) {
      const name = [a.given, a.family].filter(Boolean).join(" ").trim();
      if (!name) continue;
      const orcid =
        typeof a.ORCID === "string"
          ? a.ORCID.replace(/^https?:\/\/orcid\.org\//i, "")
          : undefined;
      contacts.push({ name, orcid, corresponding: false });
    }
  }

  const ordered = [
    ...contacts.filter((c) => c.corresponding),
    ...contacts.filter((c) => !c.corresponding).slice(0, 4),
  ].slice(0, 6);

  return NextResponse.json(
    { doi: id, title, journal, authors: ordered },
    { headers: { "Cache-Control": "public, s-maxage=3600" } },
  );
}
