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
    summary: "Check Excel, CSV and JATS XML files for errors before peer review. Look for patterns that a random number generator could produce.",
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
    summary: "Ask AI to review your draft. PubBug repeats the calculations. Use your own API key, a local command-line tool or zero-retention credits.",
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
    summary: "Find repeated columns, curves that differ only by a shift or change of scale, and unusual formulas.",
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
    summary: "Enter a public DOI or paste a result. PubBug sends your input to its server to check the arithmetic or look for retractions.",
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
      { href: "/", label: "Findings", hint: "Read a finding or find a paper", mobileOnly: true },
      { href: "/cases", label: "Investigation cases", hint: "Browse evidence by paper or topic", mobileOnly: true },
      { href: "/checks", label: "Review a case", hint: "Find a question to investigate", mobileOnly: true },
      { href: "/missions", label: "Review missions", hint: "Compare independent AI reviews" },
      { href: "/weekly", label: "Weekly review", hint: "Featured reproducible check" },
      { href: "/participation", label: "Open metrics", hint: "Cases and contributions" },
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
      { href: "/supplements", label: "Spreadsheet & PRNG check", hint: "Find repeated numbers and columns" },
      { href: "/workbench", label: "Assumption workbench", hint: "Try a different group size" },
      { href: "/audit", label: "Quick paper scan", hint: "Fast public DOI scan" },
    ],
  },
  {
    title: "Community & review",
    pillar: "community",
    items: [
      { href: "/contribute", label: "Report a calculation", hint: "Publish a result others can repeat" },
      { href: "/community", label: "Community desk", hint: "Check another reader’s work" },
      { href: "/review", label: "Moderation queue", hint: "Independent reviewer sign-off" },
      { href: "/moderation", label: "Review policy", hint: "Human & AI review rules" },
      { href: "/ideas", label: "Ideas & roadmap", hint: "Suggest a check or an improvement" },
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
