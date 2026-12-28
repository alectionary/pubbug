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
import s from "@/components/Calculator.module.css";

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
    <div className={s.page}>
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
      <nav className={s.breadcrumb} aria-label="Breadcrumb">
        <a href="/tools#calculators">Tools</a>
        <span aria-hidden="true">/</span>
        <span className={s.breadcrumbId}>{t.label}</span>
      </nav>
      <div className={s.eyebrow}>
        <PrivacyBadge boundary="local-browser" />
      </div>
      <h1 className={s.title}>{t.title}</h1>
      <p className={s.lead}>{t.summary}</p>
      <Calculator slug={slug} />
      <div className={s.infoGrid}>
        <section className={s.infoCard}>
          <h2>Worked example</h2>
          <p>{t.example}</p>
        </section>
        <section className={s.infoCard}>
          <h2>What to check in the paper</h2>
          <p>{t.limits}</p>
        </section>
      </div>
      <section className={s.infoCard}>
        <h2>How the calculation works</h2>
        <p>{t.formula}</p>
      </section>
      <article className={s.caseCard}>
        <div className={s.caseMeta}>
          <span className={s.metaPill}>
            {t.method === "grim"
              ? "Related rounding check"
              : "Check the published example"}
          </span>
          <span>{record.journal}</span>
        </div>
        <h3>
          <a href={"/cases/" + record.id}>{record.title}</a>
        </h3>
        <a className={s.caseLink} href="/audit">Scan a whole paper or paste results</a>
      </article>
      <h2 className={s.sectionHeading}>Other tools</h2>
      <nav className={s.toolLinks} aria-label="Switch calculator">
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
