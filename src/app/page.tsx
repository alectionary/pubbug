import { community } from "@/lib/store";
import { redirect } from "next/navigation";
import { SuperValidator } from "@/components/SuperValidator";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Check a paper and review the evidence",
  absoluteTitle: true,
  description:
    "Look up a paper, check a result or examine the evidence behind a public case. Reproduce a finding or share an alternative explanation.",
  path: "/",
});

export default async function Page({ searchParams }: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const filters = new URLSearchParams();
  for (const key of ["q", "group", "journal", "status", "impact", "sort", "preset"]) {
    const value = params[key];
    if (typeof value === "string" && value) filters.set(key, value);
  }
  if (filters.size) redirect("/cases?" + filters);
  const snapshot = await community().catch(() => null);
  return (
    <>
      <SuperValidator snapshot={snapshot} />
      <section id="findings" className="workflow-band">
        <h2>Review a published result</h2>
        <p>Each case follows one question about a paper. Read the source, repeat the check and share what you found.</p>
        <div className="actions">
          <a className="cta" href="/cases">Browse cases</a>
          <span className="author-link"><a href="/notebook">Check a private draft</a></span>
          <a href="/contribute">Report a calculation</a>
        </div>
      </section>
    </>
  );
}
