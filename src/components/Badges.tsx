import { CATEGORY_META, STATUS_META, type ErrorCategory, type Severity, type Status } from "@/lib/schema";

export function SeverityBadge({ severity }: { severity: Severity }) {
  const styles: Record<Severity, string> = {
    CRITICAL: "bg-[#fef3f2] text-[#b42318] border-[#fecdca]",
    HIGH: "bg-[#fffaeb] text-[#b54708] border-[#fedf89]",
    MEDIUM: "bg-[#f4f3ff] text-[#5925dc] border-[#d9d6fe]",
    LOW: "bg-[#f5f5f4] text-[#57534e] border-[#e7e5e4]",
  };
  return (
    <span
      className={`inline-flex items-center rounded border px-1.5 py-0.5 font-mono-code text-[11px] font-semibold uppercase tracking-wide ${styles[severity]}`}
    >
      {severity}
    </span>
  );
}

export function StatusBadge({ status }: { status: Status }) {
  const meta = STATUS_META[status];
  const tones = {
    emerald: "bg-[#ecfdf3] text-[#067647] border-[#abefc6]",
    amber: "bg-[#fffaeb] text-[#b54708] border-[#fedf89]",
    crimson: "bg-[#fef3f2] text-[#b42318] border-[#fecdca]",
    slate: "bg-[#f5f5f4] text-[#57534e] border-[#e7e5e4]",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono-code text-[11px] font-medium ${tones[meta.tone]}`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          meta.tone === "emerald"
            ? "bg-[#067647]"
            : meta.tone === "crimson"
              ? "bg-[#d92d20]"
              : meta.tone === "amber"
                ? "bg-[#b54708]"
                : "bg-[#78716c]"
        }`}
      />
      {meta.label}
    </span>
  );
}

export function CategoryBadge({ category }: { category: ErrorCategory }) {
  return (
    <span className="inline-flex items-center rounded border border-[#e4e2dc] bg-[#f1efe9] px-2 py-0.5 font-mono-code text-[11px] font-medium text-[#44403c]">
      {CATEGORY_META[category].short}
    </span>
  );
}
