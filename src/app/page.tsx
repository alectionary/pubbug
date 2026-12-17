import questions from "../../data/checks.json";
import { Explorer } from "@/components/Explorer";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Catch Bugs in Research Papers",
  absoluteTitle: true,
  description:
    "Open bug tracker for published science and private browser checker for manuscripts. Check math, p-values, spreadsheets, figures, and code locally.",
  path: "/",
});

export default function Page() {
  return <Explorer questionCount={questions.length} />;
}
