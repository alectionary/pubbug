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
    detail: "Notes stay in this browser. ID lookups use public indexes. Cloud AI sends selected text to your provider.",
    tone: "info",
  },
  "lab-review": {
    id: "lab-review",
    label: "Local checks, optional lookups",
    shortLabel: "Local + online",
    detail: "Pasted code runs locally. Repo scans and optional checks use PubBug’s server.",
    tone: "info",
  },
  "local-browser": {
    id: "local-browser",
    label: "Stays in this browser",
    shortLabel: "Local only",
    detail: "Runs locally in this browser.",
    tone: "ok",
  },
  "private-manuscript": {
    id: "private-manuscript",
    label: "Private manuscript",
    shortLabel: "Optional AI",
    detail: "Local scan stays in this browser. AI review is opt-in. Nothing is published.",
    tone: "ok",
  },
  "isolated-preflight": {
    id: "isolated-preflight",
    label: "Files stay in this browser",
    shortLabel: "Local files",
    detail: "Files stay in this browser. Save a local fingerprint to compare drafts.",
    tone: "ok",
  },
  "identifier-lookup": {
    id: "identifier-lookup",
    label: "Local files · Public DOI lookup",
    shortLabel: "Local + DOI lookup",
    detail: "Your file stays in this browser. Only submitted paper IDs are sent to PubBug.",
    tone: "info",
  },
  "server-analyzed": {
    id: "server-analyzed",
    label: "Sent to PubBug",
    shortLabel: "Sent to PubBug",
    detail: "Sends text to PubBug for checks. Published material only.",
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
    summary: "Inspect PDFs locally or fetch DOIs. Notes stay in this browser; optional cloud AI sends text to your provider.",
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
    summary: "Compare figures and code in this browser. Repo scans and optional checks use PubBug’s server.",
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
    summary: "Screen Excel, CSV, and JATS XML files for math errors and RNG patterns.",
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
    summary: "Check numbers in this browser. AI review is opt-in; nothing is published.",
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
    summary: "Spot repeated columns, rescaled curves, and unusual formulas.",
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
    summary: "Screen up to 100 references for retractions, PubBug cases, and shared sources.",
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
    summary: "Check hidden sheets and RAND() formulas locally, and test sequences against Python or NumPy PRNGs.",
    inputs: ".xlsx, .csv, .tsv, pasted columns",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "spreadsheet",
  },
  {
    id: "workbench",
    href: "/workbench",
    title: "Assumption workbench",
    summary: "Change sample sizes, denominators, or test settings to see when results match.",
    inputs: "Curated cases & numeric inputs",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "workbench",
  },
  {
    id: "audit",
    href: "/audit",
    title: "Quick published paper scan",
    summary: "Send a public DOI or text to PubBug’s server to check math and retractions.",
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
      { href: "/scans", label: "Scanned papers", hint: "Which checks ran and passed" },
      { href: "/assessments", label: "Evidence assessments", hint: "Reviewer ratings per report" },
      { href: "/patterns", label: "Research patterns", hint: "Compare fields, journals, funders" },
      { href: "/image-audits", label: "Image audits", hint: "Compare microscope images and check published tables" },
      { href: "/cases", label: "Browse all findings", hint: "Filter by topic, journal, status" },
      { href: "/library", label: "Open paper library", hint: "Search articles, passages, tables" },
      { href: "/citations", label: "Citation map", hint: "Trace references, results and citing papers" },
      { href: "/passed", label: "Passed checks", hint: "Abstracts whose numbers agree" },
      { href: "/monitoring", label: "Monitoring", hint: "Track updates and citing papers" },
      { href: "/me", label: "My papers", hint: "Watchlist and replies" },
      { href: "/campaigns", label: "Audit campaigns", hint: "Paper selection and results" },
      { href: "/methodology", label: "How checks work", hint: "Methods and evidence limits" },
      { href: "/pubpeer-alternatives", label: "PubPeer alternatives", hint: "Compare post-publication review tools" },
      { href: "/compare/pubpeer", label: "PubBug vs PubPeer", hint: "Checks, privacy, Zotero and API" },
      { href: "/accountability", label: "Who checks PubBug?", hint: "Challenges, appeals, conflicts" },
    ],
  },
  {
    title: "Check your work",
    pillar: "workbench",
    items: [
      { href: "/validate?mode=pdf", label: "Check a PDF", hint: "Read and check locally" },
      { href: "/validate?mode=text", label: "Paste a result", hint: "Check passages and tables" },
      { href: "/author-review", label: "Check my manuscript", hint: "Inspect Word or PDF drafts" },
      { href: "/notebook", label: "Private notebook", hint: "Local checks, notes, optional AI" },
      { href: "/screen", label: "Screen references", hint: "Check citations for retractions" },
      { href: "/preflight", label: "Check submission files", hint: "Screen data before peer review" },
      { href: "/tools", label: "All tools", hint: "Calculators, data, images, references" },
      { href: "/maths", label: "Maths", hint: "Read and publish proofs and conjectures" },
      { href: "/preprints", label: "Preprints (beta)", hint: "Experimental versioned drafts with open checks" },
    ],
  },
  {
    title: "Take part",
    pillar: "community",
    items: [
      { href: "/discussions", label: "Discussions", hint: "Ask about papers and reply" },
      { href: "/contributors", label: "Contributors", hint: "Reviewers by topic and work" },
      { href: "/start", label: "Try a guided check", hint: "Walk through one example" },
      { href: "/map", label: "Research map", hint: "Open questions by topic" },
      { href: "/checks", label: "Review a finding", hint: "Pick an open question" },
      { href: "/second-reading", label: "Check PubBug’s work", hint: "Read sources before seeing ours" },
      { href: "/contribute", label: "Report a calculation", hint: "Submit a reproducible check" },
      { href: "/community", label: "Community reviews", hint: "What other readers found" },
      { href: "/participation", label: "Reader activity", hint: "Feedback and contributions" },
      { href: "/ideas", label: "Suggest an improvement", hint: "Propose and vote on ideas" },
    ],
  },
  {
    title: "Research tools",
    pillar: "infrastructure",
    items: [
      { href: "/studio", label: "Audit Studio", hint: "Compare checks and AI reviews" },
      { href: "/lab", label: "Forensic Lab", hint: "Inspect figures, data, code" },
      { href: "/agents", label: "Connect an agent", hint: "Use Codex or Claude Code" },
      { href: "/swarm", label: "AI audit swarm", hint: "Live queue, blind leases & feeds" },
      { href: "/companion", label: "Desktop companion", hint: "Studio app for Mac and Windows" },
      { href: "/extension", label: "Browser extension", hint: "Show findings while browsing" },
    ],
  },
];
