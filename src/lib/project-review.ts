import { investigateTables } from "./bunsen-review";
import { investigate } from "./specialists";
import { parseReferenceFile } from "./forensics/bibtex";
import { auditMlCodeFiles } from "./forensics/code-audit";
import { track, type Version, type Source } from "./author-review";
export function inspectScripts(files: Source[]) {
  const inspected: string[] = [];
  let skipped = 0;
  const issues = files.flatMap(({ name, text }, file) => {
    if (!/\.(py|r|sas|inp|out|ipynb)$/i.test(name)) return [];
    inspected.push(name);
    const { findings } = auditMlCodeFiles(
      [{ name, content: text }],
      "Private draft",
    );
    return findings.flatMap((f) => {
      const quote = f.snippet.trim();
      if (
        quote.length < 5 ||
        !text.includes(quote) ||
        text.indexOf(quote) !== text.lastIndexOf(quote)
      ) {
        skipped++;
        return [];
      }
      const split = f.rule.startsWith("presplit");
      return [
        track({
          title: split
            ? "Check which rows informed preprocessing"
            : "Check " + f.rule.replaceAll("_", " "),
          impact: split
            ? "A preprocessing step appears before a split. If the split uses those transformed rows, information from evaluation data may have entered training."
            : "A code pattern merits review in " +
              name +
              ". Check the actual execution path before drawing conclusions.",
          action: split
            ? "Trace the variables through the split. Fit preprocessing on the training rows within each fold and compare the held-out results."
            : "Review this line with the model specification and corresponding output. " +
              f.title,
          priority: "Analysis",
          edit: "",
          defense:
            "The script may use different inputs or an inactive branch. Static inspection cannot establish which steps ran.",
          evidence: [{ file, quote }],
        }),
      ];
    });
  });
  return { issues, inspected, skipped };
}
export function handoff(
  v: Version,
  includeClarity: boolean,
  requireMap: boolean,
) {
  const selected = v.issues.filter(
    (i) => includeClarity || i.priority !== "Clarity",
  );
  const pending = selected.filter(
    (i) => !["Addressed by author", "Withdrawn by reviewer"].includes(i.state),
  );
  const unknown = v.comparisons.filter((c) => c.status !== "Resolved");
  const outstanding =
    v.map?.entries.filter((e) => e.review?.status !== "Consistent") ?? [];
  const missing = requireMap && (!v.map?.entries.length || v.map.omitted > 0);
  const items = [
    ...responses(v)
      .filter((r) => r.open)
      .map((r) => "Check reviewer request · " + r.request),
    ...pending.map(
      (i) => i.state + " · " + (i.owner || "Unassigned") + " · " + i.title,
    ),
    ...unknown.map(
      (c) =>
        "Earlier concern " +
        (c.index + 1) +
        " · " +
        c.status +
        " · " +
        c.reason,
    ),
    ...(missing ? ["Claim review missing or incomplete."] : []),
    ...(requireMap
      ? outstanding.map(
          (e) => (e.review?.status ?? "Unreviewed") + " · " + e.claim.quote,
        )
      : []),
    ...(v.issues.some((i) => i.accepted)
      ? ["Check the edited manuscript as a new draft."]
      : []),
  ];
  return items;
}
export async function record(
  v: Version,
  draft: number,
  includeClarity: boolean,
  requireMap: boolean,
) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(
      JSON.stringify(v.files.map((f) => [f.name, f.text])),
    ),
  );
  const fingerprint = Array.from(new Uint8Array(digest), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
  return [
    "PubBug · Draft " + draft,
    "SHA-256 of extracted names and text · " + fingerprint,
    v.engine,
    v.limitations,
    includeClarity ? "All concerns" : "Conclusion and analysis concerns",
    requireMap ? "Claim review required" : "Claim review optional",
    "Outstanding items",
    ...handoff(v, includeClarity, requireMap),
    ...responses(v).map((r) =>
      [
        r.request,
        ...r.links.map(
          (l) =>
            l.claim.quote + " · " + (l.review?.reason ?? "No second reading"),
        ),
      ].join("\n"),
    ),
    "Decisions",
    ...v.issues.map((i) =>
      [
        i.title,
        i.owner,
        i.state,
        ...i.replies.map(
          (r) => r.author + " · " + r.decision + " · " + r.answer,
        ),
      ]
        .filter(Boolean)
        .join(" · "),
    ),
    "Author decisions are self-reported. This record cannot certify validity or authenticity.",
  ].join("\n");
}
export function responses(v: Version) {
  return v.files.flatMap((f, file) => {
    if (f.coverage !== "Author-supplied reviewer request") return [];
    const links =
      v.map?.entries.filter((e) =>
        e.links.some((l) => l.file === file && l.role === "Reviewer"),
      ) ?? [];
    return [
      {
        file,
        request: f.text,
        links,
        open:
          !links.length || links.some((e) => e.review?.status !== "Consistent"),
      },
    ];
  });
}

export function projectChecks(
  files: Source[],
  arithmetic: { quote: string }[] = [],
) {
  const designs = new Set<string>();
  const skippedTables: string[] = [];
  const findings = files.flatMap((f, file) => {
    if (file && !/\.(csv|tsv|xlsx)$/i.test(f.name)) return [];
    const result = investigate([f]);
    const tables = investigateTables(f.text);
    if (tables.skipped) skippedTables.push(f.name);
    if (tables.items.length) designs.add("Bunsen source checks");
    const additions = tables.items
      .filter(
        (lead) =>
          file !== 0 ||
          !arithmetic.some(
            (a) =>
              a.quote.trim() &&
              (lead.evidence.includes(a.quote) ||
                a.quote.includes(lead.evidence)),
          ),
      )
      .map((item) => Object.assign(item, { file }));
    result.designs.forEach((d) => designs.add(d));
    return result.findings
      .filter(
        (r) =>
          f.text.includes(r.evidence) && (!file || r.kind === "calculation"),
      )
      .map((r) => Object.assign(r, { file }))
      .concat(additions);
  });
  const bibliography = files.filter((f) => /\.bib$/i.test(f.name));
  if (bibliography.length) {
    const keys = new Map<string, number>();
    for (const f of bibliography)
      for (const ref of parseReferenceFile(f.text).references)
        keys.set(ref.key, (keys.get(ref.key) ?? 0) + 1);
    const manuscript = files[0]?.text ?? "";
    const seen = new Set<string>();
    for (const m of manuscript.matchAll(
      /\\(?:cite|citep|citet|textcite|parencite|autocite)\*?(?:\[[^\]\n]{0,180}\]){0,2}\{([^{}\n]{1,400})\}/g,
    )) {
      const line = manuscript.slice(
        manuscript.lastIndexOf("\n", m.index) + 1,
        m.index,
      );
      if (line.includes("%")) continue;
      for (const key of (m[1] ?? "").split(",").map((k) => k.trim())) {
        if (!key || seen.has(key) || keys.get(key) === 1) continue;
        seen.add(key);
        findings.push({
          kind: "question",
          file: 0,
          title: "Check the citation key " + key,
          evidence: m[0],
          detail: keys.has(key)
            ? "More than one entry uses this key in the supplied BibTeX files."
            : "This key has no matching entry in the supplied BibTeX files.",
          action:
            "Compare your LaTeX source with the complete Zotero or BibTeX export. Check the compiled citation. Other libraries or macros may resolve this key.",
        });
      }
    }
  }
  return { designs: [...designs], findings, skippedTables };
}

export function specialistIssues(checks: ReturnType<typeof projectChecks>) {
  return checks.findings.map((f) =>
    track({
      title: f.title,
      priority: "Analysis",
      basis:
        "rule" in f
          ? "Reporting"
          : f.kind === "question"
            ? "Missing evidence"
            : f.kind === "risk"
              ? "Design limit"
              : "Sensitivity analysis",
      impact: f.detail,
      action: f.action,
      edit: "",
      evidence: [{ file: f.file, quote: f.evidence }],
      defense:
        "Check that the quoted passage describes this analysis and that the assumptions apply. A scenario alone cannot show what actually happened.",
    }),
  );
}
