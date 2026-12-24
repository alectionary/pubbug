import { changes as compareLocal, concerns, coverageNotes, type Checks } from "../app/author-review/results";
import { mapText } from "./evidence-map";
import { derive } from "./author-derivation";
import { replay } from "./author-arithmetic";
import {
  assessment,
  fields,
  locate,
  type Brief,
  type Issue,
  type Source,
  type Version,
} from "./author-review";

export function manuscriptTitle(file: Source) {
  const first = file.text.split("\n", 1)[0]?.trim() ?? "";
  return first.length > 12 &&
    first.length <= 300 &&
    !/[.!]$/.test(first) &&
    !first.includes(" | ")
    ? first
    : file.name;
}

const escapeText = (s: string) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const paragraph = (s: string) => (s ? "<p>" + escapeText(s) + "</p>" : "");
const detail = (label: string, s?: string) =>
  s ? "<h4>" + escapeText(label) + "</h4>" + paragraph(s) : "";
const link = (id: string, label: string) =>
  '<a href="#' + id + '">' + escapeText(label) + "</a>";
const section = (id: string, label: string, content: string) =>
  content
    ? '<section id="' +
      id +
      '"><h2>' +
      escapeText(label) +
      "</h2>" +
      content +
      "</section>"
    : "";
const heading = (label: string) => "<h3>" + escapeText(label) + "</h3>";
const note = (s: string) => "<small>" + escapeText(s) + "</small>";
const tag = (s: string) => '<span class="tag">' + escapeText(s) + "</span>";
const pad = (n: number) => String(n).padStart(2, "0");

const layout = `
*{box-sizing:border-box}
:root{color-scheme:light;--text:#202e2b;--green:#00694e;--muted:#52645e;--line:#d4dfd9;--tint:#edf5ef}
body{margin:0 auto;padding:32px clamp(18px,5vw,72px) 68px;max-width:980px;color:var(--text);background:white;font:16px/1.58 system-ui,sans-serif;overflow-wrap:anywhere;-webkit-text-size-adjust:100%}
header,footer,.index a,.meta,nav,.evidence,.links,.links a{display:flex;align-items:baseline;gap:8px 18px;flex-wrap:wrap}
header,footer{justify-content:space-between;border-top:3px solid var(--text);padding:14px 0}
header b{font-size:21px;letter-spacing:-.7px}header b:before{content:"";display:inline-block;width:11px;height:11px;border:3px solid var(--green);border-radius:50%;margin-right:8px}
h1,h2,h3,h4,p,ol,ul{margin:0}
h1,h2,.lead{font-family:Georgia,serif;font-weight:400;text-wrap:pretty}
h1{font-size:clamp(34px,4.7vw,54px);line-height:1.09;letter-spacing:-.035em;margin:28px 0 20px}
h2{font-size:34px;letter-spacing:-.025em;line-height:1.2;margin-bottom:16px}
h3{font-size:23px;line-height:1.28;letter-spacing:-.02em;margin-top:8px}
h4{font-weight:620;color:var(--green);margin-top:19px;line-height:1.35}
p{margin-top:7px;white-space:pre-line}
.lead{font-size:clamp(21px,2.4vw,27px);line-height:1.42;margin:25px 0;padding-left:18px;border-left:3px solid var(--green)}
a{color:var(--green);text-decoration-thickness:1px;text-underline-offset:3px}
a:hover,a:focus-visible{background:var(--tint)}
nav{margin:30px 0 8px;padding:14px 0;border-block:1px solid var(--line);font-size:14px;font-weight:550}
small,.meta{font-size:14px;color:var(--muted)}
.tag{font-size:13px;font-weight:650;letter-spacing:.03em;color:var(--green)}
section{margin:46px 0}
section,article,li{scroll-margin:20px}
article{border-top:1px solid var(--line);padding:24px 0 30px}
article:target,.index a:target,li:target{border-top-color:var(--green);outline:2px solid var(--tint);outline-offset:8px}
article p{max-width:75ch}article>small{display:block;margin-top:18px}
.index{list-style:none;padding:0}
.index a{flex-wrap:nowrap;align-items:baseline;font-variant-numeric:tabular-nums;text-decoration:none;color:var(--text);padding:11px 0;border-top:1px solid var(--line)}
.index strong{flex:1;font-weight:550;line-height:1.33}.index small{font-size:13px}
.action{margin:17px 0;padding:16px 19px;background:var(--tint);border-radius:7px}
.action h4{margin-top:0}
.links{margin-top:19px;font-size:14px}
.links a{display:inline}
ol.evidence{display:block;padding:0;list-style:none}
.evidence li{border-top:1px solid var(--line);padding:14px 0}
blockquote{margin:6px 0;white-space:pre-wrap;font:15px/1.55 ui-monospace,monospace}
.math{margin:18px 0 10px;display:grid;grid-template-columns: minmax(0,1fr) max-content;gap:1px;background:var(--line);border:1px solid var(--line)}
.math div{grid-column:span 2;display:grid;grid-template-columns:subgrid;background:white;padding:9px 12px;gap:6px 10px}
.math div.step{background:var(--tint)}.math b{font-variant-numeric:tabular-nums;font-weight:550}
code{font:14px/1.5 ui-monospace,monospace;color:var(--muted);white-space:pre-wrap}
.math div>code{grid-column:span 2}
footer{margin-top:52px;font-size:14px;color:var(--muted)}
@media(max-width:550px){body{padding-top:16px;font-size:15px}.index a{display:grid;grid-template-columns:24px 1fr;gap:4px 9px}.index small{grid-column:2}h3{font-size:21px}h2{font-size:29px}blockquote{font-size:13px}header,footer{gap:4px 16px}.math div{padding:9px 7px}.math b{font-size:14px}}
@page{margin:17mm}
@media print{body{padding:0;max-width:none;font-size:10pt;line-height:1.43}h1{font-size:24pt}h2{font-size:19pt}h3{font-size:14pt}.lead{font-size:14pt}a{text-decoration:none}nav,.back{display:none}section{margin:20pt 0}article{padding:14pt 0}h1,h2,h3,h4,.meta,.tag{break-after:avoid}li,.math div,.action{break-inside:avoid}p{widows:3;orphans:3}blockquote,small,.meta,.links,.index small,code,.tag{font-size:9pt}.index a{padding:6px 0}.action{border-left:2px solid var(--green);padding:6pt 10pt}.math div{padding:5px 8px}article:target,li:target{outline:none}}
`;

function math(result: string, work: ReturnType<typeof derive>) {
  if (!work) return paragraph(result);
  const rows = [...work.inputs, ...work.steps].map((t) => {
    const formula =
      "formula" in t && typeof t.formula === "string" ? t.formula : "";
    return (
      "<div" +
      (formula ? ' class="step"' : "") +
      "><span><code>" +
      escapeText(t.id) +
      "</code> " +
      escapeText(t.label) +
      "</span><b>" +
      escapeText(t.value) +
      "</b>" +
      (formula ? "<code>" + escapeText(formula) + "</code>" : "") +
      "</div>"
    );
  });
  return '<div class="math">' + rows.join("") + "</div>";
}

function localResults(files: Source[], checks: Checks, previous: ReturnType<typeof concerns> | undefined) {
  const review = concerns(checks, files);
  const delta = previous && compareLocal(previous, review);
  const show = (title: string, list: typeof review) => list.length
    ? heading(title + " · " + list.length) + list.map(row =>
        tag(row.where) + " " + tag(row.label) + paragraph(row.quote) + paragraph(row.reason) + note(row.advice)
      ).join("")
    : "";
  return section("local", "On-device checks",
    paragraph(review.length + " to review · " + checks.matches.length + " passed · " + checks.inconclusive + " inconclusive") +
    (delta ? paragraph(delta.fresh + " new · " + delta.repeated + " repeated · " + delta.missing +
      " no longer flagged. Missing flags may reflect changes to wording or extraction.") : "") +
    paragraph(coverageNotes(checks, files).join("\n")) +
    show("To review", review) + show("Passed", checks.matches) + show("Inconclusive", checks.unresolved));
}

export function formattedReview(v: Version, previous: Issue[], draft: number, local?: {
  checks: Checks;
  previous: ReturnType<typeof concerns> | undefined;
}) {
  const summary = assessment(v);
  const manuscript = v.files[0];
  if (!manuscript) throw Error("Missing manuscript");
  const title = manuscriptTitle(manuscript);
  const evidence = new Map<string, { n: number; html: string }>();
  const sourceLinks = (refs: Issue["evidence"]) => {
    const unique = new Set<string>();
    for (const e of refs) {
      const key = JSON.stringify([e.file, e.quote]);
      let ref = evidence.get(key);
      if (!ref) {
        const location = locate(v.files, e);
        if (!location) throw Error("A passage does not match the saved draft.");
        const html =
          '<li id="source-' +
          (evidence.size + 1) +
          '">' +
          tag("Source " + (evidence.size + 1)) +
          " " +
          note(location.where + (location.unique ? "" : " · first match")) +
          "<blockquote>" +
          escapeText(e.quote) +
          "</blockquote></li>";
        ref = { n: evidence.size + 1, html };
        evidence.set(key, ref);
      }
      const n = ref.n;
      unique.add(link("source-" + n, "Source " + n));
    }
    return Array.from(unique).join("");
  };
  const findings: string[] = [];
  const index: string[] = [];
  const checks = new Set<number>();
  const withdrawn = new Set<number>();
  for (const [j, i] of v.issues.entries()) {
    const n = j + 1;
    const status = [i.priority, i.state, i.owner].filter(Boolean).join(" · ");
    if (i.state === "Withdrawn by reviewer") {
      for (const c of i.checks ?? []) withdrawn.add(c);
      continue;
    }
    const related = (i.checks ?? [])
      .map((id) => {
        if (!v.calculations?.[id - 1]) throw Error("Unmatched calculation");
        checks.add(id);
        return link("check-" + id, "Calculation " + id);
      })
      .join("");
    const reply = i.replies.at(-1);
    index.push(
      '<li><a href="#finding-' +
        n +
        '">' +
        tag(pad(n)) +
        "<strong>" +
        escapeText(i.title) +
        "</strong>" +
        note(i.priority) +
        "</a></li>",
    );
    findings.push(
      '<article id="finding-' +
        n +
        '"><div class="meta">' +
        tag("Finding " + pad(n)) +
        note(status) +
        "</div>" +
        heading(i.title) +
        (reply
          ? detail("Reassessment · " + reply.decision, reply.answer) +
            detail("Original assessment", i.impact)
          : paragraph(i.impact)) +
        '<div class="action">' +
        detail(reply ? "Original recommendation" : "Next step", i.action) +
        "</div>" +
        detail("How to check", i.test) +
        detail("What could explain it", i.defense) +
        (i.accepted
          ? detail("Accepted edit", i.accepted)
          : !reply
            ? detail("Suggested wording", i.edit)
            : "") +
        '<div class="links">' +
        related +
        sourceLinks(i.evidence) +
        link("contents", "Back to findings") +
        "</div></article>",
    );
  }
  const questions = (v.questions ?? [])
    .map(
      (q, i) =>
        "<article>" +
        tag("Question " + pad(i + 1)) +
        heading(q.question) +
        paragraph(q.why) +
        detail("What to prepare", q.prepare) +
        '<div class="links">' +
        sourceLinks([q.evidence]) +
        "</div></article>",
    )
    .join("");
  const changes = v.comparisons
    .map(
      (c) =>
        "<article>" +
        tag(c.status) +
        heading(
          previous[c.index]?.title ?? "Previous finding " + (c.index + 1),
        ) +
        paragraph(c.reason) +
        (c.evidence
          ? '<div class="links">' + sourceLinks([c.evidence]) + "</div>"
          : "") +
        "</article>",
    )
    .join("");
  const calculations = (v.calculations ?? [])
    .flatMap((spec, j) => {
      const n = j + 1;
      if (withdrawn.has(n) && !checks.has(n)) return [];
      const verified = replay(v.files, spec);
      if (!verified)
        throw Error("A calculation does not match the saved sources.");
      const calculation = spec.work
        ? derive(spec.values, spec.work)
        : undefined;
      return [
        '<article id="check-' +
          n +
          '">' +
          tag("Calculation " + n) +
          heading(spec.label) +
          math(verified.result, calculation) +
          (!calculation
            ? note("Inputs in order · " + spec.values.join(" · "))
            : "") +
          detail("Assumptions", spec.assumption) +
          '<div class="links">' +
          sourceLinks(spec.sources) +
          (index.length ? link("contents", "Back to findings") : "") +
          "</div></article>",
      ];
    })
    .join("");
  const study = Object.entries(fields)
    .map(([k, label]) => detail(label, v.study[k as keyof Brief]))
    .join("");
  const sources =
    '<ol class="evidence">' +
    Array.from(evidence.values(), (e) => e.html).join("") +
    "</ol>";
  const files = v.files.map((f) => detail(f.name, f.coverage)).join("");
  const nav = [
    index.length ? link("contents", "Findings") : "",
    v.map?.entries.length ? link("claims", "Claims") : "",
    questions ? link("questions", "Questions") : "",
    changes ? link("changes", "Changes") : "",
    calculations ? link("math", "Calculations") : "",
    evidence.size ? link("sources", "Quoted evidence") : "",
    link("scope", "Scope"),
  ].join("");
  const coverage =
    detail("What this review could verify", v.limitations) +
    detail("Requested focus", v.focus) +
    study +
    files;
  const omitted = v.issues.length - index.length;
  const output = [
    '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'"><title>' +
      escapeText(title) +
      " · PubBug review</title><style>" +
      layout +
      '</style></head><body id="top">',
    "<header><b>PubBug</b>" +
      note("Private manuscript review · Draft " + draft) +
      "</header><main><h1>" +
      escapeText(title) +
      "</h1>",
    '<div class="meta">' +
      note(v.engine) +
      (v.journal ? note(v.journal) : "") +
      '</div><p class="lead">' +
      escapeText(summary.summary) +
      "</p>",
    omitted
      ? paragraph(
          omitted +
            (omitted === 1
              ? " withdrawn concern is"
              : " withdrawn concerns are") +
            " kept in the private history.",
        )
      : "",
    '<nav aria-label="Report sections">' + nav + "</nav>",
    section(
      "contents",
      "Findings",
      index.length ? '<ol class="index">' + index.join("") + "</ol>" : "",
    ),
    local ? localResults(v.files, local.checks, local.previous) : "",
    findings.join(""),
    section(
      "claims",
      "Claims and supporting passages",
      paragraph(mapText(v.map)),
    ),
    section("questions", "Prepare for peer review", questions),
    section("changes", "Changes since the previous draft", changes),
    section(
      "math",
      "Recalculated results",
      calculations
        ? paragraph(
            "AI selected the inputs. PubBug recalculated them on this device. Check each group, unit and assumption against the quoted evidence.",
          ) + calculations
        : "",
    ),
    section("sources", "Quoted evidence", evidence.size ? sources : ""),
    section("scope", "Scope of the review", coverage),
    "</main><footer><span>Private · Includes excerpts from your files</span>" +
      link("top", "Back to top") +
      "</footer></body></html>",
  ];
  return output.join("\n");
}
