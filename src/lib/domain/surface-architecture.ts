export type SurfacePillar =
  | "ledger"
  | "workbench"
  | "community"
  | "infrastructure";

export type PrivacyBoundary =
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
  "local-browser": {
    id: "local-browser",
    label: "100% browser-local",
    shortLabel: "Local only",
    detail: "Files and text stay on your device. Nothing is uploaded, stored, or sent to AI.",
    tone: "ok",
  },
  "private-manuscript": {
    id: "private-manuscript",
    label: "Private manuscript",
    shortLabel: "Never published",
    detail: "The free scan stays in your browser. You choose whether to send text to an AI provider. Nothing is published.",
    tone: "ok",
  },
  "isolated-preflight": {
    id: "isolated-preflight",
    label: "Zero-retention preflight",
    shortLabel: "Zero retention",
    detail: "Private pre-publication gate. Runs locally with no write path to the public ledger.",
    tone: "ok",
  },
  "identifier-lookup": {
    id: "identifier-lookup",
    label: "Local files · Public DOI lookup",
    shortLabel: "Local + DOI lookup",
    detail: "Uploaded PDFs and tables stay in your browser; paper IDs query public scholarly indexes.",
    tone: "info",
  },
  "server-analyzed": {
    id: "server-analyzed",
    label: "Public text scan",
    shortLabel: "Public scan",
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
    summary: "Open a PDF or look up a DOI. Save quotes from the paper alongside your notes and test other explanations.",
    inputs: "DOI, PMID, arXiv, PDF, .xlsx, .bib",
    pillar: "workbench",
    privacy: "identifier-lookup",
    icon: "studio",
    featured: true,
  },
  {
    id: "lab",
    href: "/lab",
    title: "Forensic Lab",
    summary: "Compare two figures, trace a curve or inspect the spreadsheet or code behind a result.",
    inputs: "Images, spectra, .xlsx, GitHub",
    pillar: "workbench",
    privacy: "identifier-lookup",
    icon: "lab",
    featured: true,
  },
  {
    id: "preflight",
    href: "/preflight",
    title: "Pre-publication gate",
    summary: "Check Excel, CSV, and JATS XML files before peer review for errors and random-number patterns.",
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
    summary: "Check the numbers in your browser. Choose whether to share draft text for an AI review.",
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
    summary: "Enter a public DOI or paste a result. PubBug sends it to our server to check the math and look for retractions.",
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
      { href: "/cases", label: "Browse all findings", hint: "Filter by topic, journal or status" },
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
      { href: "/author-review", label: "Review my manuscript", hint: "Test conclusions and compare drafts" },
      { href: "/notebook", label: "Check a private draft", hint: "Review draft text with optional AI" },
      { href: "/preflight", label: "Check submission files", hint: "Inspect data before peer review" },
      { href: "/tools", label: "All tools", hint: "Data, images and references" },
    ],
  },
  {
    title: "Take part",
    pillar: "community",
    items: [
      { href: "/start", label: "Try a guided check", hint: "Follow one example step by step" },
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
      { href: "/studio", label: "Audit Studio", hint: "Compare checks and AI reviews" },
      { href: "/lab", label: "Forensic Lab", hint: "Inspect figures, data and code" },
      { href: "/agents", label: "Connect an agent", hint: "Use Codex or Claude Code" },
      { href: "/companion", label: "Desktop companion", hint: "Set up Studio on Mac or Windows" },
      { href: "/extension", label: "Browser extension", hint: "See findings as you browse" },
    ],
  },
];
