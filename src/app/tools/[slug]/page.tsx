import { notFound } from "next/navigation";
import { ResearchPage } from "@/components/ResearchPage";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import { findCase } from "@/lib/registry";
import { Calculator } from "@/components/Calculator";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  webApplicationJsonLd,
} from "@/lib/seo";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return [...researchTools,...calculators].map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const t = calculators.find((c) => c.slug === slug);
  const extra=researchTools.find(c=>c.slug===slug);
  if (extra)
    return buildMetadata({
      title: extra.title,
      description: extra.description,
      path: "/tools/" + slug,
      ogTitle: `${extra.title} · PubBug`,
      ogDescription: extra.description,
      ogImage: {
        url: "/api/og/tool-" + slug,
        width: 1200,
        height: 630,
        type: "image/png",
        alt: extra.title,
      },
    });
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
  const extra=researchTools.find(c=>c.slug===slug);
  if(extra) return <ResearchPage tool={extra}/>;
  if (!t) notFound();
  const record = findCase(t.caseId);
  if (!record) notFound();
  const path = "/tools/" + slug;
  return (
    <div className="narrow tool-page">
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
      <nav className="breadcrumb-bar" aria-label="Breadcrumb">
        <a href="/tools#calculators">Tools</a>
        <span aria-hidden="true">/</span>
        <span className="breadcrumb-id">{t.label}</span>
      </nav>
      <div className="eyebrow-row">
        <PrivacyBadge boundary="local-browser" />
      </div>
      <h1>{t.title}</h1>
      <p className="page-lead">{t.summary}</p>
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
          <a href={"/cases/" + record.id}>{record.title}</a>
        </h3>
        <a href="/audit">Scan a whole paper or paste results</a>
      </article>
      <h2>Other tools</h2>
      <nav className="tool-links" aria-label="Switch calculator">
        {calculators.map((c) => (
          <a
            key={c.slug}
            href={"/tools/" + c.slug}
            aria-current={c.slug === slug ? "page" : undefined}
          >
            {c.label}
          </a>
        ))}
        <a href="/tools/source-data-checker">Source Data</a>
      </nav>
    </div>
  );
}
