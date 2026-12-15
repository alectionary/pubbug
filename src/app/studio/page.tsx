import { Studio } from "@/components/Studio";
export const metadata = {
  title: "Agent Studio · Multi-agent IDE for auditing scientific papers",
  description:
    "Audit scientific papers with parallel Codex and Claude Code threads, instant deterministic forensics (StatCheck, GRIM, arithmetic, tortured phrases), interactive quote highlighting, and a live 21-method proof calculator.",
};
export default function Page() {
  return <Studio />;
}
