import { Explorer } from "@/components/Explorer";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "PubBug · Paper validator for science",
  absoluteTitle: true,
  description:
    "Check any research paper, collaborator, or unpublished draft for math, statistical, spreadsheet, code, and logic errors. Pay per run or connect your own AI agent.",
  path: "/",
});

export default function Page() {
  return <Explorer />;
}
