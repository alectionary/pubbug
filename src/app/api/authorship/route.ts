import { community } from "@/lib/store";
import { matchesAuthor } from "@/lib/domain/authorship";
import { getProcessMap, setBoundedLru, touchBoundedLru } from "@/lib/process-cache";

const CACHE_TTL_MS = 300_000;
const MAX_CACHE = 128;
const MAX_BYTES = 5_000_000;

type CrossrefWorkPayload = {
  message?: { DOI?: string; author?: Array<{ ORCID?: string }> };
};
type OrcidProfilePayload = {
  "researcher-url"?: Array<{ url?: { value?: string } }>;
};

const fetchCache = getProcessMap<string, { value: unknown; expires: number }>("authorship:fetchCache");
const fetchLoads = getProcessMap<string, Promise<unknown>>("authorship:fetchLoads");

function projectPayload(url: string, raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  if (url.startsWith("https://api.crossref.org/")) {
    const msg = (raw as CrossrefWorkPayload).message;
    return {
      message: {
        DOI: typeof msg?.DOI === "string" ? msg.DOI : "",
        author: Array.isArray(msg?.author)
          ? msg.author
              .filter((a): a is { ORCID?: string } => Boolean(a && typeof a === "object"))
              .map((a) => (typeof a.ORCID === "string" ? { ORCID: a.ORCID } : {}))
          : [],
      },
    };
  }
  const profile = raw as OrcidProfilePayload;
  return {
    "researcher-url": Array.isArray(profile["researcher-url"])
      ? profile["researcher-url"]
      : [],
  };
}

async function get(url: string) {
  if (process.env.PUBBUG_LIVE === "0") throw Error("Offline");
  const now = Date.now();
  const cached = touchBoundedLru(fetchCache, url);
  if (cached && cached.expires > now) return cached.value;
  if (cached) fetchCache.delete(url);
  const pending = fetchLoads.get(url);
  if (pending) return pending;
  const task = (async () => {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(6000),
      cache: "no-store",
    });
    const contentLength = Number(res.headers.get("content-length"));
    if (!res.ok || (Number.isFinite(contentLength) && contentLength > MAX_BYTES)) {
      await res.body?.cancel().catch(() => {});
      throw Error();
    }
    const projected = projectPayload(url, await res.json());
    setBoundedLru(fetchCache, url, { value: projected, expires: Date.now() + CACHE_TTL_MS }, MAX_CACHE);
    return projected;
  })().finally(() => {
    fetchLoads.delete(url);
  });
  fetchLoads.set(url, task);
  return task;
}

export async function GET(req: Request) {
  const number = Number(new URL(req.url).searchParams.get("record"));
  const data = await community().catch(() => null);
  if (!data) return Response.json({ message: "Reviews unavailable." }, { status: 503 });
  const row = data.comments.find(
    (r) =>
      r.number === number &&
      !r.anonymous &&
      r.status === "published" &&
      (r.comment.authorDeclared || r.comment.kind === "author-response"),
  );
  const id = row?.comment.body.match(/https:\/\/orcid\.org\/(\d{4}-\d{4}-\d{4}-\d{3}[\dX])\b/)?.[1];
  if (!row || !id || !/^10\.\d+\//.test(row.comment.doi))
    return Response.json({ message: "No public ORCID and DOI pair supplied." });

  try {
    const [work, profile] = (await Promise.all([
      get("https://api.crossref.org/works/" + encodeURIComponent(row.comment.doi)),
      get("https://pub.orcid.org/v3.0/" + id + "/researcher-urls"),
    ])) as [CrossrefWorkPayload, OrcidProfilePayload];
    const matched =
      (work.message?.DOI ?? "").toLowerCase() === row.comment.doi.toLowerCase() &&
      matchesAuthor(id, number, work.message?.author || [], profile["researcher-url"] || []);
    return Response.json({
      id,
      matched,
      message: matched
        ? "The paper lists this ORCID and its public profile links to this response."
        : "Could not confirm both links. Authorship remains self-declared.",
    });
  } catch {
    return Response.json(
      { message: "Registry unavailable. Authorship remains self-declared." },
      { status: 503 },
    );
  }
}
