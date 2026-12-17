import {
  ArrowUpRight,
  FileSearch,
  FolderSearch,
  GitCompareArrows,
  Images,
  Library,
  Lock,
  Sheet,
  ShieldCheck,
} from "lucide-react";
import { calculators } from "@/lib/tools";
import {
  WORKBENCH_TOOLS,
  type WorkbenchToolSpec,
} from "@/lib/domain/surface-architecture";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Scientific paper forensics tools and statistical calculators",
  description:
    "Free browser-local tools for checking scientific papers: GRIM test, p-value checker, 2×2 Fisher & OR, PPV/NPV, source data spreadsheets, and retraction screening.",
  path: "/tools",
  ogImage: {
    url: "/api/og/page-tools",
    width: 1200,
    height: 630,
    type: "image/png",
    alt: "PubBug Tools and Statistical Calculators",
  },
});

function ToolIcon({ kind }: { kind: WorkbenchToolSpec["icon"] }) {
  if (kind === "studio") return <FolderSearch size={16} aria-hidden="true" />;
  if (kind === "lab") return <Images size={16} aria-hidden="true" />;
  if (kind === "preflight") return <ShieldCheck size={16} aria-hidden="true" />;
  if (kind === "notebook") return <Lock size={16} aria-hidden="true" />;
  if (kind === "spreadsheet") return <Sheet size={16} aria-hidden="true" />;
  if (kind === "references") return <Library size={16} aria-hidden="true" />;
  if (kind === "workbench") return <GitCompareArrows size={16} aria-hidden="true" />;
  return <FileSearch size={16} aria-hidden="true" />;
}

export default function Tools() {
  return (
    <div className="narrow-wide">
      <JsonLd
        data={[
          collectionListJsonLd({
            name: "PubBug Scientific Forensics Tools & Statistical Calculators",
            description:
              "Browser-local calculators and paper checking tools for verifying published research.",
            path: "/tools",
            items: [
              ...WORKBENCH_TOOLS.map((t) => ({
                name: t.title,
                path: t.href,
                description: t.summary,
              })),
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
          <div className="eyebrow-row">
            <PrivacyBadge boundary="local-browser" />
            <span className="pill">No account required</span>
          </div>
          <h1>What do you want to check?</h1>
          <p className="page-lead" style={{ marginBottom: 0 }}>
            Every tool declares its exact privacy boundary up front. Pick a workflow below, or{" "}
            <a href="#calculators">jump to statistical calculators</a>.
          </p>
        </div>
        <div className="actions">
          <a className="run" href="/preflight">
            Pre-Publication Gate
          </a>
          <a className="cta" href="/studio">
            Open Audit Studio →
          </a>
        </div>
      </div>

      <div className="tools-grid-polished">
        {WORKBENCH_TOOLS.map((t) => (
          <a href={t.href} key={t.id} className="tool-tile">
            <div className="tool-tile-head">
              <span className="tool-tile-icon">
                <ToolIcon kind={t.icon} />
              </span>
              <PrivacyBadge boundary={t.privacy} compact />
            </div>
            <h3>{t.title}</h3>
            <p>{t.summary}</p>
            <span className="tool-tile-inputs">{t.inputs}</span>
          </a>
        ))}
      </div>

      <h2 id="calculators">Statistical calculators</h2>
      <p>
        Each calculator runs locally in your browser with a real worked example. Edit any input to test an assumption live.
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
