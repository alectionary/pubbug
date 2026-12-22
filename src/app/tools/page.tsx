import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Calculator,
  FileSearch,
  FileSpreadsheet,
  FlaskConical,
  Hash,
  Percent,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Table2,
  Target,
} from "lucide-react";
import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import {
  WORKBENCH_TOOLS,
  type WorkbenchToolSpec,
} from "@/lib/domain/surface-architecture";
import { PrivacyBadge } from "@/components/SurfaceChrome";
import { ToolsCatalog } from "@/components/ToolsCatalog";
import { JsonLd } from "@/components/JsonLd";
import {
  breadcrumbJsonLd,
  buildMetadata,
  collectionListJsonLd,
} from "@/lib/seo";
import styles from "@/app/tools/tools.module.css";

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

function WorkbenchIcon({ icon }: { icon: WorkbenchToolSpec["icon"] }) {
  const props = { size: 16, strokeWidth: 1.75, "aria-hidden": true as const };
  switch (icon) {
    case "studio":
      return <Sparkles {...props} />;
    case "lab":
      return <FlaskConical {...props} />;
    case "preflight":
      return <ShieldCheck {...props} />;
    case "spreadsheet":
      return <FileSpreadsheet {...props} />;
    case "references":
      return <BookOpen {...props} />;
    case "workbench":
      return <SlidersHorizontal {...props} />;
    case "scan":
      return <FileSearch {...props} />;
    case "notebook":
      return <Calculator {...props} />;
  }
}

function CalculatorIcon({ slug }: { slug: string }) {
  const props = {
    size: 15,
    strokeWidth: 1.75,
    className: styles.calcIcon,
    "aria-hidden": true as const,
  };
  switch (slug) {
    case "percentage-checker":
      return <Percent {...props} />;
    case "grim-test":
      return <Hash {...props} />;
    case "p-value-checker":
      return <Activity {...props} />;
    case "f1-score-checker":
      return <Target {...props} />;
    case "accuracy-checker":
      return <ShieldCheck {...props} />;
    case "ci-checker":
      return <SlidersHorizontal {...props} />;
    case "table-2x2-checker":
      return <Table2 {...props} />;
    case "predictive-value-checker":
      return <Calculator {...props} />;
    default:
      return <Calculator {...props} />;
  }
}

export default function Tools() {
  const catalogItems = researchTools.map((tool) => ({
    slug: tool.slug,
    title: tool.title,
    description: tool.description,
  }));

  return (
    <div className={styles.page}>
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
              ...researchTools.map((t) => ({
                name: t.title,
                path: "/tools/" + t.slug,
                description: t.description,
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

      <div className={styles.hero}>
        <div className={styles.heroCopy}>
          <h1 className={styles.heroTitle}>What do you want to check?</h1>
          <p className={styles.heroLead}>
            Run deterministic checks in your browser, or open a full manuscript
            workspace.{" "}
            <a href="#calculators">Skip to the calculators</a> or{" "}
            <a href="/validate">look up a paper by ID</a>.
          </p>
        </div>
        <div className={styles.heroActions}>
          <a className={styles.btnSecondary} href="/preflight">
            Check submission files
          </a>
          <a className={styles.btnPrimary} href="/studio">
            Open Audit Studio
          </a>
        </div>
      </div>

      <ToolsCatalog tools={catalogItems} />

      <section
        className={styles.section}
        aria-labelledby="workspaces-heading"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="workspaces-heading" className={styles.sectionTitle}>
              Full workspaces &amp; file review
            </h2>
            <p className={styles.sectionMeta}>
              Inspect manuscripts, spreadsheets, figures, and reference lists end
              to end.
            </p>
          </div>
        </div>

        <div className={`tools-grid-polished ${styles.grid}`}>
          {WORKBENCH_TOOLS.map((t) => (
            <a href={t.href} key={t.id} className={styles.card}>
              <div className={`tool-tile-head ${styles.workbenchHead}`}>
                <span className={styles.iconTile}>
                  <WorkbenchIcon icon={t.icon} />
                </span>
                <PrivacyBadge boundary={t.privacy} compact />
              </div>
              <div className={styles.cardBody}>
                <h3 className={styles.cardTitle}>{t.title}</h3>
                <p className={styles.cardDesc}>{t.summary}</p>
              </div>
              <span className={`tool-tile-inputs ${styles.cardInputs}`}>
                {t.inputs}
              </span>
            </a>
          ))}
        </div>
      </section>

      <section
        className={styles.section}
        aria-labelledby="calculators"
      >
        <div className={styles.sectionHead}>
          <div>
            <h2 id="calculators" className={styles.sectionTitle}>
              Statistical calculators
            </h2>
            <p className={styles.sectionMeta}>
              Each calculator runs in your browser and opens with a worked
              example. Change any number to see the result update.
            </p>
          </div>
        </div>

        <div className={`calc-directory ${styles.calcGrid}`}>
          {calculators.map((t) => (
            <a
              href={"/tools/" + t.slug}
              key={t.slug}
              className={styles.calcCard}
            >
              <span className={styles.iconTile}>
                <CalculatorIcon slug={t.slug} />
              </span>
              <div className={styles.calcCopy}>
                <strong className={styles.calcLabel}>{t.label}</strong>
                <span className={styles.calcSummary}>{t.summary}</span>
              </div>
              <ArrowUpRight
                size={16}
                strokeWidth={1.75}
                className={styles.calcArrow}
                aria-hidden="true"
              />
            </a>
          ))}
        </div>
      </section>
    </div>
  );
}
