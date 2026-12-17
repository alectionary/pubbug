import { notFound } from "next/navigation";
import { calculators } from "@/lib/tools";
import { findCase } from "@/lib/registry";
import { Calculator } from "@/components/Calculator";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return calculators.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = calculators.find((c) => c.slug === slug);
  if (!t) return {};
  return buildMetadata({
    title: t.seoTitle,
    description: t.seoDescription,
    path: "/tools/" + slug,
    ogTitle: `${t.title} · PubBug`,
    ogDescription: t.summary,
    ogImage: {
      url: "/api/og/tool-" + slug,
      width: 1200,
      height: 630,
      type: "image/png",
      alt: t.title,
    },
  });
}

export default async function Page({ params }: Props) {
  const { slug } = await params;
  const t = calculators.find((c) => c.slug === slug);
  if (!t) notFound();
  const record = findCase(t.caseId);
  if (!record) notFound();
  const path = "/tools/" + slug;
  return (
    <div className="narrow">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: t.title,
            description: t.seoDescription,
            path,
            category: "EducationalApplication",
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Tools", path: "/tools" },
            { name: t.title, path },
          ]),
        ]}
      />
      <div className="tool-links">
        <a href="/tools/source-data-checker">Source Data checker</a>
        {calculators.map((c) => (
          <a
            key={c.slug}
            href={"/tools/" + c.slug}
            aria-current={c.slug === slug ? "page" : undefined}
          >
            {c.label}
          </a>
        ))}
      </div>
      <a className="back-link" href="/tools#calculators">← All calculators</a>
      <h1>{t.title}</h1>
      <p>{t.summary}</p>
      <Calculator slug={slug} />
      <div className="info-grid">
        <section>
          <h2>Worked example</h2>
          <p>{t.example}</p>
        </section>
        <section>
          <h2>What to check in the paper</h2>
          <p>{t.limits}</p>
        </section>
      </div>
      <section className="card">
        <h2>How the calculation works</h2>
        <p>{t.formula}</p>
      </section>
      <article className="card">
        <div className="meta">
          <span className="pill">
            {t.method === "grim"
              ? "Related rounding check"
              : "Check the published example"}
          </span>
          <span>{record.journal}</span>
        </div>
        <h3>
          <a href={"/cases/" + record.id}>{record.title} →</a>
        </h3>
        <a href="/audit">Check a whole paper or paste a results section →</a>
      </article>
    </div>
  );
}
