import { ArrowUpRight } from "lucide-react";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import { WORKBENCH_TOOLS } from "@/lib/domain/surface-architecture";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Paper-checking tools and statistical calculators",
  description:
    "Free tools that run in your browser: GRIM test, p-value checker, 2×2 Fisher & OR, PPV/NPV, spreadsheet checks, and retraction screening.",
  path: "/tools",
  ogImage: {
    url: "/api/og/page-tools",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Tools and Statistical Calculators",
  },
});

export default function Tools() {
  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug paper-checking tools and calculators",
            description:
              "Browser tools and calculators for checking published research.",
            path: "/tools",
            items: [
              ...WORKBENCH_TOOLS.map((t) => ({
                name: t.title,
                path: t.href,
                description: t.summary,
              })),
              ...researchTools.map(t=>({name:t.title,path:"/tools/"+t.slug,description:t.description})),
              ...calculators.map((t) => ({
                name: t.title,
                path: "/tools/" + t.slug,
                description: t.summary,
              })),
            ],
          }),
          breadcrumbJsonLd([
            { name: "PubBug", path: "/" },
            { name: "Tools", path: "/tools" },
          ]),
        ]}
      />

      <div className="page-head">
        <div>
          <h1>What do you want to check?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Choose a check below or{" "}
            <a href="#calculators">skip to the calculators</a>.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/preflight">
            Check submission files
          </a>
          <a className="cta" href="/studio">
            Open Audit Studio
          </a>
        </div>
      </div>

      <h2>Check a specific result</h2>
      <p>Have a paper instead? <a href="/validate">Look up its ID</a>, <a href="/validate?mode=pdf">open a PDF</a> or <a href="/validate?mode=text">paste a result</a>.</p>
      <div className="tools-grid-polished">
        {researchTools.map(t=><a key={t.slug} className="tool-tile" href={"/tools/"+t.slug}><h3>{t.title}</h3><p>{t.description}</p></a>)}
      </div>
      <h2>Review a paper or file</h2>
      <div className="tools-grid-polished">
        {WORKBENCH_TOOLS.map((t) => (
          <a href={t.href} key={t.id} className="tool-tile">
            <div className="tool-tile-head">
              <h3>{t.title}</h3>
              <PrivacyBadge boundary={t.privacy} compact />
            </div>
            <p>{t.summary}</p>
            <span className="tool-tile-inputs">{t.inputs}</span>
          </a>
        ))}
      </div>

      <h2 id="calculators">Statistical calculators</h2>
      <p>
        Each calculator runs in your browser and opens with a worked example. Change any number to see the result update.
      </p>
      <div className="calc-directory">
        {calculators.map((t) => (
          <a href={"/tools/" + t.slug} key={t.slug}>
            <strong>{t.label}</strong>
            <span>{t.summary}</span>
            <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        ))}
      </div>
    </div>
  );
}
