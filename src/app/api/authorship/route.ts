import { community } from "@/lib/store";
import { matchesAuthor } from "@/lib/domain/authorship";
async function get(url: string) {
  if (process.env.PUBBUG_LIVE === "0") throw Error("Offline");
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    redirect: "error",
    signal: AbortSignal.timeout(6000),
    next: { revalidate: 300 },
  });
  if (!res.ok) throw Error();
  return res.json();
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
    const [work, profile] = await Promise.all([
      get("https://api.crossref.org/works/" + encodeURIComponent(row.comment.doi)),
      get("https://pub.orcid.org/v3.0/" + id + "/researcher-urls"),
    ]);
    const matched =
      work.message.DOI.toLowerCase() === row.comment.doi.toLowerCase() &&
      matchesAuthor(id, number, work.message.author || [], profile["researcher-url"] || []);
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
