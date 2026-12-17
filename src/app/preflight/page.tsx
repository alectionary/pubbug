import { PreflightGate } from "@/components/PreflightGate";

export const metadata = {
  title: "Pre-publication gate · Local Excel and JATS XML preflight",
  description:
    "Run deterministic Excel (.xlsx/.csv) and JATS XML (.xml/.nxml) integrity checks 100% locally before submission or acceptance. Zero uploads, zero public ledger writes.",
  alternates: { canonical: "/preflight" },
};

export default function Page() {
  return <PreflightGate />;
}
