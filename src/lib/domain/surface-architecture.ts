export type SurfacePillar =
  | "ledger"
  | "workbench"
  | "community"
  | "infrastructure";

export type PrivacyBoundary =
  | "studio-review"
  | "lab-review"
  | "local-browser"
  | "private-manuscript"
  | "isolated-preflight"
  | "identifier-lookup"
  | "server-analyzed";

export type LiveSyncState = "live" | "static-ledger" | "offline";

export interface PrivacyBoundaryMeta {
  id: PrivacyBoundary;
  label: string;
  shortLabel: string;
  detail: string;
  tone: "ok" | "info" | "warn";
}

export const PRIVACY_BOUNDARIES: Record<PrivacyBoundary, PrivacyBoundaryMeta> = {
  "studio-review": {
    id: "studio-review",
    label: "Optional AI review",
    shortLabel: "Optional AI",
    detail: "Studio saves work in this browser. ID lookups use public indexes. A cloud AI review sends selected material to your provider.",
    tone: "info",
  },
  "lab-review": {
    id: "lab-review",
    label: "Local checks and online lookups",
    shortLabel: "Local and online",
    detail: "Pasted code runs here. Repository scans and optional evidence checks use PubBug’s server.",
    tone: "info",
  },
  "local-browser": {
    id: "local-browser",
    label: "Checked in this browser",
    shortLabel: "Local only",
    detail: "This calculation runs in your browser.",
    tone: "ok",
  },
  "private-manuscript": {
    id: "private-manuscript",
    label: "Private manuscript",
    shortLabel: "Optional AI",
    detail: "The free scan stays in your browser. You choose whether to send text to an AI provider. Nothing is published.",
    tone: "ok",
  },
  "isolated-preflight": {
    id: "isolated-preflight",
    label: "Files stay in this browser",
    shortLabel: "Local files",
    detail: "Save a fingerprint in this browser if you want to compare revisions.",
    tone: "ok",
  },
  "identifier-lookup": {
    id: "identifier-lookup",
    label: "Local files · Public DOI lookup",
    shortLabel: "Local + DOI lookup",
    detail: "PubBug looks up the paper IDs you submit. Your reference file stays in this browser.",
    tone: "info",
  },
  "server-analyzed": {
    id: "server-analyzed",
    label: "Sent to PubBug",
    shortLabel: "Sent to PubBug",
    detail: "Sends submitted text to PubBug for automated checks. Use only published material.",
    tone: "warn",
  },
};

export interface WorkbenchToolSpec {
  id: string;
  href: string;
  title: string;
  summary: string;
  inputs: string;
  pillar: SurfacePillar;
  privacy: PrivacyBoundary;
  icon: "studio" | "lab" | "preflight" | "spreadsheet" | "references" | "workbench" | "scan" | "notebook";
  featured?: boolean;
}

export const WORKBENCH_TOOLS: readonly WorkbenchToolSpec[] = [
  {
    id: "studio",
    href: "/studio",
    title: "Audit Studio",
    summary: "Open a full paper or PDF side by side with inline highlights, multi-thread notes, and optional AI reviews.",
    inputs: "DOI, PMID, arXiv, PDF, .xlsx, .bib",
    pillar: "workbench",
    privacy: "studio-review",
    icon: "studio",
    featured: true,
  },
  {
    id: "lab",
    href: "/lab",
    title: "Forensic Lab",
    summary: "Inspect blots, spectra, supplementary sheets, and pasted code locally; scan public GitHub repos online.",
    inputs: "Images, spectra, .xlsx, GitHub",
    pillar: "workbench",
    privacy: "lab-review",
    icon: "lab",
    featured: true,
  },
  {
    id: "preflight",
    href: "/preflight",
    title: "Check submission files",
    summary: "Check publisher XML tables and supplementary spreadsheets locally, and export a pre-submission receipt.",
    inputs: ".xlsx, .csv, .xml, .nxml",
    pillar: "workbench",
    privacy: "isolated-preflight",
    icon: "preflight",
    featured: true,
  },
  {
    id: "notebook",
    href: "/notebook",
    title: "Private AI manuscript check",
    summary: "Check manuscript numbers locally, keep private notes, and optionally run your own AI key or local model.",
    inputs: "PDF or pasted text · Your agent, API key or local model",
    pillar: "workbench",
    privacy: "private-manuscript",
    icon: "notebook",
    featured: true,
  },
  {
    id: "source-data",
    href: "/tools/source-data-checker",
    title: "Source data forensics",
    summary: "Find repeated columns, shifted or rescaled curves, and unusual formulas.",
    inputs: ".xlsx, .csv, .tsv",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "spreadsheet",
    featured: true,
  },
  {
    id: "screen",
    href: "/screen",
    title: "Reference and BibTeX screener",
    summary: "Check up to 100 references for retractions and PubBug cases. See which papers share sources.",
    inputs: "BibTeX, RIS, DOI list",
    pillar: "workbench",
    privacy: "identifier-lookup",
    icon: "references",
    featured: true,
  },
  {
    id: "supplements",
    href: "/supplements",
    title: "PRNG and supplement screener",
    summary: "Look for hidden sheets and RAND() formulas in your browser. Test whether Python or NumPy can reproduce a sequence of numbers.",
    inputs: ".xlsx, .csv, .tsv, pasted columns",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "spreadsheet",
  },
  {
    id: "workbench",
    href: "/workbench",
    title: "Assumption workbench",
    summary: "Try a different sample size, denominator or test setting. Does the result now match the paper?",
    inputs: "Curated cases & numeric inputs",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "workbench",
  },
  {
    id: "audit",
    href: "/audit",
    title: "Quick published paper scan",
    summary: "Look up a published DOI, PMID, or arXiv ID on PubBug’s server to scan math, retractions, and existing cases.",
    inputs: "DOI, PMID, arXiv, public text",
    pillar: "workbench",
    privacy: "server-analyzed",
    icon: "scan",
  },
];

export interface NavGroupItem {
  href: string;
  label: string;
  hint: string;
  external?: boolean;
}

export interface NavGroup {
  title: string;
  pillar: SurfacePillar;
  items: readonly NavGroupItem[];
}

export const NAV_MENU_GROUPS: readonly NavGroup[] = [
  {
    title: "Explore research",
    pillar: "ledger",
    items: [
      { href: "/scans", label: "Scanned papers", hint: "See which checks ran on each paper" },
      { href: "/assessments", label: "Evidence assessments", hint: "See how reviewers assessed each report" },
      { href: "/patterns", label: "Research patterns", hint: "Compare fields, journals and funders" },
      { href: "/cases", label: "Browse all findings", hint: "Filter by topic, journal or status" },
      { href: "/library", label: "Open paper library", hint: "Find articles, passages and tables" },
      { href: "/passed", label: "Passed checks", hint: "See which numbers agree in each abstract" },
      { href: "/monitoring", label: "Monitoring", hint: "Track changes and later research" },
      { href: "/me", label: "My papers", hint: "See watched papers and replies" },
      { href: "/campaigns", label: "Audit campaigns", hint: "Paper selection and results" },
      { href: "/methodology", label: "How checks work", hint: "What the evidence can establish" },
      { href: "/accountability", label: "Who checks PubBug?", hint: "Challenges, appeals and conflicts" },
    ],
  },
  {
    title: "Check your work",
    pillar: "workbench",
    items: [
      { href: "/validate?mode=pdf", label: "Check a PDF", hint: "Read a file on this device" },
      { href: "/validate?mode=text", label: "Paste a result", hint: "Check a passage or table" },
      { href: "/author-review", label: "Check my manuscript", hint: "Check Word or PDF drafts and track fixes" },
      { href: "/notebook", label: "Private notebook", hint: "Private notes, local checks, bring-your-own AI" },
      { href: "/screen", label: "Screen references", hint: "Look up corrections and retractions" },
      { href: "/preflight", label: "Check submission files", hint: "Check XML tables and sheets with a receipt" },
      { href: "/tools", label: "All tools", hint: "Data, images and references" },
    ],
  },
  {
    title: "Take part",
    pillar: "community",
    items: [
      { href: "/discussions", label: "Discussions", hint: "Ask about a paper or reply to a reader" },
      { href: "/contributors", label: "Contributors", hint: "Find people by topic and contribution" },
      { href: "/start", label: "Try a guided check", hint: "Follow one example step by step" },
      { href: "/map", label: "Research map", hint: "Explore open questions by topic" },
      { href: "/checks", label: "Review a finding", hint: "Choose an open question" },
      { href: "/second-reading", label: "Check PubBug’s work", hint: "Read the source before our finding" },
      { href: "/contribute", label: "Report a calculation", hint: "Show how to repeat your work" },
      { href: "/community", label: "Community reviews", hint: "See what other readers found" },
      { href: "/participation", label: "Reader activity", hint: "Feedback and contributions" },
      { href: "/ideas", label: "Suggest an improvement", hint: "Discuss ideas in public" },
    ],
  },
  {
    title: "Research tools",
    pillar: "infrastructure",
    items: [
      { href: "/studio", label: "Audit Studio", hint: "Side-by-side reader and AI review threads" },
      { href: "/lab", label: "Forensic Lab", hint: "Compare blots, spectra, sheets, and ML code" },
      { href: "/agents", label: "Connect an agent", hint: "Use Codex or Claude Code" },
      { href: "/companion", label: "Desktop companion", hint: "Set up Studio on Mac or Windows" },
      { href: "/extension", label: "Browser extension", hint: "See findings as you browse" },
    ],
  },
];
