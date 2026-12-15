import questions from "../../data/checks.json";
import { Explorer } from "@/components/Explorer";
export default function Page() {
  return <Explorer questionCount={questions.length} />;
}
