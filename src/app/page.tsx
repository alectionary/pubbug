import questions from "../../data/checks.json";
import { Explorer } from "@/components/Explorer";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Free Scientific Paper Checker & Statistical Forensics",
  absoluteTitle: true,
  description:
    "Check scientific paper numbers, p-values, GRIM means, and source spreadsheets locally in your browser. Verify published research with reproducible math.",
  path: "/",
});

export default function Page() {
  return <Explorer questionCount={questions.length} />;
}
