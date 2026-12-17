export type SurfacePillar =
  | "ledger"
  | "workbench"
  | "community"
  | "infrastructure";

export type PrivacyBoundary =
  | "local-browser"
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
    summary: "Read a PDF or DOI side-by-side, pin quoted excerpts, test competing explanations, and draft neutral notes.",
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
    summary: "Compare figures, spectra, spreadsheets, and ML repositories with interactive visual and data lenses.",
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
    summary: "Run deterministic Excel, CSV, PRNG, and JATS XML checks before peer review or acceptance.",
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
    summary: "Run a private AI pre-submission check backed by deterministic math replay. Use your own API key, a local CLI, or zero-retention credits.",
    inputs: "PDF or pasted text · BYOK or credits",
    pillar: "workbench",
    privacy: "isolated-preflight",
    icon: "notebook",
    featured: true,
  },
  {
    id: "source-data",
    href: "/tools/source-data-checker",
    title: "Source data forensics",
    summary: "Detect cloned columns, constant offsets, affine-scaled curves, and formula anomalies in published spreadsheets.",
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
    summary: "Screen up to 100 citations at once for retractions, PubBug cases, and hidden shared-source clusters.",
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
    summary: "Replay common NumPy/Python random seeds, cloned curves, hidden sheets, and live RAND() formulas locally.",
    inputs: ".xlsx, .csv, .tsv, pasted columns",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "spreadsheet",
  },
  {
    id: "workbench",
    href: "/workbench",
    title: "Assumption workbench",
    summary: "Edit a published denominator, sample size, or test parameter to see whether a reported discrepancy still holds.",
    inputs: "Curated cases & numeric inputs",
    pillar: "workbench",
    privacy: "local-browser",
    icon: "workbench",
  },
  {
    id: "audit",
    href: "/audit",
    title: "Quick published paper scan",
    summary: "Enter a public DOI or paste published results for a fast server-side arithmetic and retraction check.",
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
  mobileOnly?: boolean;
  external?: boolean;
}

export interface NavGroup {
  title: string;
  pillar: SurfacePillar;
  items: readonly NavGroupItem[];
}

export const NAV_MENU_GROUPS: readonly NavGroup[] = [
  {
    title: "Papers and cases",
    pillar: "ledger",
    items: [
      { href: "/", label: "Papers", hint: "Find a paper and its evidence", mobileOnly: true },
      { href: "/cases", label: "Investigation cases", hint: "Browse evidence by paper or topic", mobileOnly: true },
      { href: "/checks", label: "Review a case", hint: "Find a question to investigate", mobileOnly: true },
      { href: "/missions", label: "Review missions", hint: "Compare independent AI reviews" },
      { href: "/weekly", label: "Weekly review", hint: "Featured reproducible check" },
      { href: "/participation", label: "Open metrics", hint: "Ledger & participation stats" },
      { href: "/methodology", label: "Methodology & calibrations", hint: "How we check results and handle uncertainty" },
    ],
  },
  {
    title: "Check a paper",
    pillar: "workbench",
    items: [
      { href: "/studio", label: "Audit Studio", hint: "Investigate a paper in depth" },
      { href: "/studio?mode=presubmit", label: "Review a draft", hint: "Private local PDF & table audit" },
      { href: "/preflight", label: "Check submission files", hint: "Review tables and manuscript data" },
      { href: "/notebook", label: "Private AI manuscript check", hint: "Your own AI key or zero-retention credits" },
      { href: "/lab", label: "Forensic Lab", hint: "Figures, spectra & code" },
      { href: "/tools", label: "All tools", hint: "Check a calculation or a spreadsheet", mobileOnly: true },
      { href: "/screen", label: "Reference screener", hint: "Screen up to 100 BibTeX / DOIs" },
      { href: "/supplements", label: "Spreadsheet & PRNG check", hint: "Seed replay & cloned columns" },
      { href: "/workbench", label: "Assumption workbench", hint: "Test competing denominators" },
      { href: "/audit", label: "Quick paper scan", hint: "Fast public DOI scan" },
    ],
  },
  {
    title: "Community & review",
    pillar: "community",
    items: [
      { href: "/contribute", label: "Report a calculation", hint: "Publish a result others can repeat" },
      { href: "/community", label: "Community desk", hint: "Second eyes & peer challenges" },
      { href: "/review", label: "Moderation queue", hint: "Independent reviewer sign-off" },
      { href: "/moderation", label: "Review policy", hint: "Human & AI review rules" },
      { href: "/ideas", label: "Ideas & roadmap", hint: "Propose detectors & UX fixes" },
      { href: "/journal-club", label: "Journal club", hint: "30-minute pair review guide" },
      { href: "/me", label: "My papers", hint: "Submissions & watched papers", mobileOnly: true },
    ],
  },
  {
    title: "Agents & desktop",
    pillar: "infrastructure",
    items: [
      { href: "/agents", label: "Agents & MCP", hint: "Claude, Codex, Cursor, A2A" },
      { href: "/compute", label: "Colab compute pool", hint: "Donate idle Colab scans" },
      { href: "/companion", label: "Desktop companion", hint: "Mac & Windows local runner" },
      { href: "/extension", label: "Browser extension", hint: "Inline PubMed & Scholar alerts" },
    ],
  },
];
