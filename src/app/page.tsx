import questions from "../../data/checks.json";
import { Explorer } from "@/components/Explorer";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Super Paper Validator for Science",
  absoluteTitle: true,
  description:
    "Validate any research paper, collaborator, or unpublished draft for math, statistical, spreadsheet, code, and logical errors. Pay per shot or connect your own AI agent.",
  path: "/",
});

export default function Page() {
  return <Explorer questionCount={questions.length} />;
}
