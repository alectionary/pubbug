import { researchTools } from "@/lib/research-tools";
import { calculators } from "@/lib/tools";
import { WORKBENCH_TOOLS } from "@/lib/domain/surface-architecture";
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

const labels: Record<string, string> = {
  "participant-flow-checker": "Participant counts",
  "diagnostic-counts-checker": "Diagnostic test results",
  "f1-counts-checker": "F1, precision and recall",
  "overlap-checker": "Dice and Jaccard scores",
  "pooled-percentage-checker": "Combined percentages",
  "duplicate-spectrum-checker": "XPS and Raman spectra",
  "western-blot-duplication-checker": "Western blot images",
  "machine-learning-data-leakage-checker": "Data leakage in Python",
  "statistical-consistency-checker": "P-values in a passage",
  "meta-analysis-calculator": "Fixed-effect meta-analysis",
  "kaplan-meier-calculator": "Kaplan-Meier curves",
  "clinical-trial-registration-checker": "Trial registration and published outcomes",
};

const summaries: Record<string, string> = {
  "percentage-checker": "Test whether an integer group count can produce a reported percentage.",
  "grim-test": "Test whether an integer sample size can produce a reported mean.",
  "p-value-checker": "Recalculate a p-value from a test statistic and degrees of freedom.",
  "f1-score-checker": "Check an F1 score against reported precision and recall.",
  "accuracy-checker": "Check whether accuracy lies between sensitivity and specificity.",
  "ci-checker": "Check whether an estimate falls inside its confidence interval.",
  "table-2x2-checker": "Compute Fisher’s exact p-value and odds ratio from two-group counts.",
  "predictive-value-checker": "Compute predictive values from prevalence, sensitivity and specificity.",
};

export default function Tools() {
  const checks = researchTools.map((t) => ({
    slug: t.slug,
    href: "/tools/" + t.slug,
    title: labels[t.slug] ?? t.title,
    description: t.description,
    keywords: t.title,
  }));
  const files = WORKBENCH_TOOLS.map((t) => ({
    slug: t.id,
    href: t.href,
    title: t.title,
    description: t.summary,
    privacy: t.privacy,
    inputs: t.inputs,
  }));
  const stats = calculators.map((t) => ({
    slug: t.slug,
    href: "/tools/" + t.slug,
    title: t.label,
    description: summaries[t.slug] ?? t.summary,
    keywords: t.title + " " + t.summary,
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

      <h1 className={styles.title}>What do you want to check?</h1>
      <p className={styles.lead}>
        <a href="/validate">Look up a paper</a>, <a href="/author-review">check a draft</a> or <a href="/screen">screen a reference list</a>.
      </p>
      <ToolsCatalog groups={[
        { id: "calculators", title: "Statistical calculators", description: "Edit a worked example to update the result in your browser.", items: stats },
        { id: "specific-checks-heading", title: "Check a specific result", description: "Paste a table, passage or script, or compare images in your browser.", items: checks },
        { id: "workspaces-heading", title: "Files and manuscripts", description: "Check which tools keep files on this device and which call an online service.", items: files },
      ]} />
    </div>
  );
}
