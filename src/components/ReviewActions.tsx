"use client";
function choose(action: string) {
  window.dispatchEvent(new CustomEvent("pubbug-review", { detail: action }));
}
export function ReviewActions({ authorOnly = false }: { authorOnly?: boolean }) {
  return (
    <div className="actions">
      {(authorOnly ? ["Author response", "Appeal"] : ["Reproduce", "Challenge", "Explain"]).map((action) => (
        <a
          key={action}
          className="run"
          href={["Challenge", "Reproduce"].includes(action) ? "#verify" : "#compose-comment"}
          onClick={() => choose(action)}
        >
          {action}
        </a>
      ))}
    </div>
  );
}
