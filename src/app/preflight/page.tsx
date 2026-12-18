import { PreflightGate } from "@/components/PreflightGate";

export const metadata = {
  title: "Pre-submission check · Local Excel and JATS XML",
  description:
    "Check Excel (.xlsx/.csv) and JATS XML (.xml/.nxml) files in your browser before you submit. Nothing is uploaded or written to the public record.",
  alternates: { canonical: "/preflight" },
};

export default function Page() {
  return <PreflightGate />;
}
