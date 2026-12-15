import { notFound } from "next/navigation";
import { calculators } from "@/lib/tools";
import { findCase } from "@/lib/registry";
import { Calculator } from "@/components/Calculator";
type Props = { params: Promise<{ slug: string }> };
export function generateStaticParams() {
  return calculators.map(({ slug }) => ({ slug }));
}
export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = calculators.find((c) => c.slug === slug);
  if (t)
    return {
      title: t.title,
      description: t.summary,
      alternates: { canonical: "/tools/" + slug },
      openGraph: {
        title: t.title,
        description: t.summary,
        url: "/tools/" + slug,
        images: [{ url: "/og.jpg?v=badde13d", width: 1200, height: 630, type: "image/jpeg" }],
      },
      twitter: {
        card: "summary_large_image",
        title: t.title,
        description: t.summary,
        images: ["/og.jpg?v=badde13d"],
      },
    };
}
export default async function Page({ params }: Props) {
  const { slug } = await params;
  const t = calculators.find((c) => c.slug === slug);
  if (!t) notFound();
  const record = findCase(t.caseId)!;
  return (
    <div className="narrow">
      <div className="tool-links">
        {calculators.map((c) => (
          <a
            key={c.slug}
            aria-current={c.slug === slug ? "page" : undefined}
            href={"/tools/" + c.slug}
          >
            {c.label}
          </a>
        ))}
      </div>
      <h1>{t.title}</h1>
      <p>{t.summary}</p>
      <Calculator slug={slug} />
      <h2>Worked example</h2>
      <p>{t.example}</p>
      <h2>What to check in the paper</h2>
      <p>{t.limits}</p>
      <article>
        <small>
          {t.method === "grim"
            ? "Related rounding check"
            : "Check the published example"}{" "}
          · {record.journal}
        </small>
        <h3>
          <a href={"/pcve/" + record.id}>{record.title} →</a>
        </h3>
        <a href="/audit">Check a whole paper or paste a results section →</a>
      </article>
    </div>
  );
}
