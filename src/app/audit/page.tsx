import { Suspense } from "react";
import { AuditWorkbench } from "@/components/AuditWorkbench";

export const metadata = {
  title: "Live Forensic Audit Workbench — PaperCVE",
  description:
    "Audit any DOI, arXiv paper, PubMed ID, or manuscript excerpt with deterministic StatCheck, GRIM, retracted-citation scanning, and BYOK AI.",
};

export default function AuditPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-[#e4e2dc] bg-white p-8 font-mono-code text-xs text-[#57534e]">
          Loading Audit Workbench...
        </div>
      }
    >
      <AuditWorkbench />
    </Suspense>
  );
}
