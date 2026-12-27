import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const {
  segmentDissertationChapters,
  auditDissertationByChapter,
} = tsReq("../src/lib/forensics/dissertation-inventory.ts");

function bodyLines(prefix) {
  return [
    { text: `${prefix} line one discussing physical measurement calibration.`, bold: false, fontSize: 10 },
    { text: `${prefix} line two discussing spatial resolution and noise models.`, bold: false, fontSize: 10 },
    { text: `${prefix} line three summarizing parameter estimation diagnostics.`, bold: false, fontSize: 10 },
    { text: `${prefix} line four comparing baseline and extended configurations.`, bold: false, fontSize: 10 },
  ];
}

test("Staple thesis with per-chapter References resumes cleanly on Chapter/Paper/Study/Article/Appendix/Supplementary boundaries while skipping inter-chapter citations", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: "Cumulative PhD Dissertation\nMulti-Study Replication Suite",
    },
    {
      pageNumber: 5,
      text: [
        "Chapter 1: General Introduction",
        "Across Cohort 1 (N = 120), the baseline contrast showed t(118) = 2.15, p = .034.",
      ].join("\n"),
    },
    {
      pageNumber: 12,
      text: [
        "References",
        "Alpha, A. (2019). Bogus citation prose with impossible p = 1.85 and t(40) = 5.10, p = .720.",
        "Beta, B. (2021). Another reference entry, Journal of Testing, 12, 100-120.",
      ].join("\n"),
    },
    {
      pageNumber: 15,
      text: [
        "Chapter 2: First Empirical Study",
        "In Cohort 2 (N = 200), the primary test reported t(198) = 4.25, p = .510.",
      ].join("\n"),
    },
    {
      pageNumber: 24,
      text: [
        "References",
        "Gamma, G. (2020). Citation with spurious p = 1.99 that must remain skipped.",
      ].join("\n"),
    },
    {
      pageNumber: 28,
      text: [
        "Chapter 3: Second Empirical Study",
        "In Cohort 3 (N = 150), the reported probability was p = 1.42.",
      ].join("\n"),
    },
    {
      pageNumber: 35,
      text: [
        "Bibliography",
        "Delta, D. (2022). Inter-chapter reference entry with p = 1.77.",
      ].join("\n"),
    },
    {
      pageNumber: 39,
      text: [
        "Paper II: Field Extension",
        "In the field sample (N = 80), the contrast yielded t(78) = 3.90, p = .440.",
      ].join("\n"),
    },
    {
      pageNumber: 46,
      text: [
        "References",
        "Epsilon, E. (2023). Reference entry with p = 1.65.",
      ].join("\n"),
    },
    {
      pageNumber: 49,
      text: [
        "Article 3: Validation Study",
        "All validation metrics were within bounds: t(98) = 2.02, p = .046.",
      ].join("\n"),
    },
    {
      pageNumber: 54,
      text: [
        "References",
        "Zeta, Z. (2024). Reference entry with p = 1.55.",
      ].join("\n"),
    },
    {
      pageNumber: 57,
      text: [
        "Supplementary Material",
        "Auxiliary check reported impossible probability p = 1.38.",
      ].join("\n"),
    },
    {
      pageNumber: 62,
      text: [
        "References",
        "Omega, O. (2025). Final bibliography entry with p = 1.91.",
      ].join("\n"),
    },
  ];

  const report = await auditDissertationByChapter(pages, {
    filename: "staple-dissertation.pdf",
  });

  const ch1 = report.chapters.find((c) => c.chapter.id === "chapter-1");
  const ch2 = report.chapters.find((c) => c.chapter.id === "chapter-2");
  const ch3 = report.chapters.find((c) => c.chapter.id === "chapter-3");
  const paper2 = report.chapters.find((c) => c.chapter.id === "paper-ii");
  const art3 = report.chapters.find((c) => c.chapter.id === "paper-3");
  const supp = report.chapters.find((c) => c.chapter.kind === "appendix");
  const refSegs = report.chapters.filter((c) => c.chapter.kind === "references");

  assert.ok(ch1 && !ch1.skipped);
  assert.ok(ch2 && !ch2.skipped);
  assert.ok(ch3 && !ch3.skipped);
  assert.ok(paper2 && !paper2.skipped);
  assert.ok(art3 && !art3.skipped);
  assert.ok(supp && !supp.skipped);
  assert.equal(refSegs.length, 6, "All 6 References/Bibliography blocks must be segmented");
  assert.ok(
    refSegs.every((r) => r.skipped && r.totalFlags === 0),
    "Every References/Bibliography segment must be skipped with zero flags",
  );

  assert.equal(ch1.totalFlags, 0);
  assert.ok(ch2.findings.statChecks.length >= 1, "Chapter 2 after References must catch statcheck error");
  assert.ok(
    ch3.findings.logicChecks.some((f) => f.detector === "impossible_metric_bound"),
    "Chapter 3 after References must catch impossible p-value",
  );
  assert.ok(paper2.findings.statChecks.length >= 1, "Paper II after References must be audited");
  assert.equal(art3.totalFlags, 0);
  assert.ok(
    supp.findings.logicChecks.some((f) => f.detector === "impossible_metric_bound"),
    "Supplementary Material after References must be audited",
  );
});

test("Numbered bibliography entries (APA, Vancouver, IEEE, bold volume/year) do NOT falsely resume auditing", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: "1. Introduction\nBaseline cohort (N = 100) showed t(98) = 2.01, p = .047.",
      lines: [
        { text: "1. Introduction", bold: true, fontSize: 16 },
        { text: "Baseline cohort (N = 100) showed t(98) = 2.01, p = .047.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 10,
      text: [
        "References",
        "1. Doupe AJ, Kuhl PK: BIRDSONG AND HUMAN SPEECH: Common Themes and Mechanisms. Annu Rev Neurosci 1999, 22:567-631.",
        "2. Author (2020)",
        "2. Smith, J. (2020). Spurious citation text with p = 1.95.",
        "3. J. Doe and K. Roe, Journal of Examples 14, 100-120 (2021).",
        "4. Banerjee A, Vallentin D: Convergent behavioral strategies and neural computations. Curr Opin Neurobiol 2022.",
        "5. Brown et al., Nature 500, 12-18 (2018).",
        "56, 319-330 (2015).",
        "2021 Annual Survey of Methods, p = 1.88.",
      ].join("\n"),
      lines: [
        { text: "References", bold: true, fontSize: 14 },
        {
          text: "1. Doupe AJ, Kuhl PK: BIRDSONG AND HUMAN SPEECH: Common Themes and Mechanisms. Annu Rev Neurosci 1999, 22:567-631.",
          bold: true,
          fontSize: 11,
        },
        { text: "2. Author (2020)", bold: true, fontSize: 11 },
        { text: "2. Smith, J. (2020). Spurious citation text with p = 1.95.", bold: true, fontSize: 11 },
        { text: "3. J. Doe and K. Roe, Journal of Examples 14, 100-120 (2021).", bold: true, fontSize: 11 },
        {
          text: "4. Banerjee A, Vallentin D: Convergent behavioral strategies and neural computations. Curr Opin Neurobiol 2022.",
          bold: true,
          fontSize: 11,
        },
        { text: "5. Brown et al., Nature 500, 12-18 (2018).", bold: true, fontSize: 11 },
        { text: "56, 319-330 (2015).", bold: true, fontSize: 11 },
        { text: "2021 Annual Survey of Methods, p = 1.88.", bold: true, fontSize: 11 },
      ],
    },
    {
      pageNumber: 12,
      text: "2 Introduction\nSecond chapter sample (N = 120) reported t(118) = 4.60, p = .610.",
      lines: [
        { text: "2 Introduction", bold: true, fontSize: 16 },
        { text: "Second chapter sample (N = 120) reported t(118) = 4.60, p = .610.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 20,
      text: "References\n1. Final Citation (2024). Journal of Closing, 10, 1-12, p = 1.75.",
      lines: [
        { text: "References", bold: true, fontSize: 14 },
        { text: "1. Final Citation (2024). Journal of Closing, 10, 1-12, p = 1.75.", bold: true, fontSize: 11 },
      ],
    },
  ];

  const report = await auditDissertationByChapter(pages, {
    filename: "numbered-bib-anti-fp.pdf",
  });

  assert.deepEqual(
    report.chapters.map((c) => [c.chapter.id, c.chapter.kind, c.skipped, c.chapter.startPage, c.chapter.endPage]),
    [
      ["section-1", "chapter", false, 1, 1],
      ["references", "references", true, 10, 10],
      ["section-2", "chapter", false, 12, 12],
      ["references-2", "references", true, 20, 20],
    ],
  );
  assert.equal(report.totals.totalFlags, 1, "Only the Chapter 2 error should be flagged; all bibliography entries stay skipped");
  assert.equal(report.chapters[2]?.findings.statChecks.length, 1);
});

test("Standard monograph with final References and back-matter (Glossary, Summary, CV, List of Publications) stays skipped", async () => {
  const pages = [
    {
      pageNumber: 1,
      text: "Monograph Dissertation Title\nAuthor Name",
      lines: [
        { text: "Monograph Dissertation Title", bold: true, fontSize: 18 },
        { text: "Author Name", bold: false, fontSize: 12 },
      ],
    },
    {
      pageNumber: 5,
      text: "Chapter 1: Introduction\nWe study N = 80 participants with t(78) = 2.05, p = .044.",
      lines: [
        { text: "Chapter 1: Introduction", bold: true, fontSize: 18 },
        { text: "We study N = 80 participants with t(78) = 2.05, p = .044.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 40,
      text: "Chapter 2: Results\nAcross N = 80 participants, t(78) = 2.30, p = .024.",
      lines: [
        { text: "Chapter 2: Results", bold: true, fontSize: 18 },
        { text: "Across N = 80 participants, t(78) = 2.30, p = .024.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 80,
      text: "Bibliography\n1. Smith, J. (2020). Monograph reference with p = 1.90.\n2. Author (2021). Another entry.",
      lines: [
        { text: "Bibliography", bold: true, fontSize: 18 },
        { text: "1. Smith, J. (2020). Monograph reference with p = 1.90.", bold: false, fontSize: 11 },
        { text: "2. Author (2021). Another entry.", bold: false, fontSize: 11 },
      ],
    },
    {
      pageNumber: 92,
      text: "Glossary\nSummary\nSamenvatting\nCurriculum Vitae\n7 Acknowledgements\n8 List of Publications",
      lines: [
        { text: "Glossary", bold: true, fontSize: 22 },
        { text: "Summary", bold: true, fontSize: 22 },
        { text: "Samenvatting", bold: true, fontSize: 22 },
        { text: "Curriculum Vitae", bold: true, fontSize: 22 },
        { text: "7 Acknowledgements", bold: true, fontSize: 14 },
        { text: "8 List of Publications", bold: true, fontSize: 14 },
      ],
    },
  ];

  const report = await auditDissertationByChapter(pages, {
    filename: "standard-monograph.pdf",
  });

  const segs = report.chapters.map((c) => [c.chapter.id, c.chapter.kind, c.skipped, c.chapter.startPage, c.chapter.endPage]);
  assert.deepEqual(segs, [
    ["front-matter", "front_matter", false, 1, 1],
    ["chapter-1", "chapter", false, 5, 5],
    ["chapter-2", "chapter", false, 40, 40],
    ["references", "references", true, 80, 92],
  ]);
  assert.equal(report.totals.totalFlags, 0);
});

test("TU Delft giant chapter numerals, thumb-tabbed References, Part dividers, missing-space numbered sections, and post-References Methods/Abstract resume", () => {
  const tuDelftPages = [
    {
      pageNumber: 1,
      text: "TU Delft Thesis\nCover Page",
      lines: [
        { text: "TU Delft Thesis", bold: true, fontSize: 14 },
        ...bodyLines("Cover"),
      ],
    },
    {
      pageNumber: 17,
      text: "1\nIntroduction\nBackground paragraph in body font.",
      lines: [
        { text: "1", bold: true, fontSize: 80 },
        { text: "Introduction", bold: true, fontSize: 22 },
        ...bodyLines("Ch1"),
      ],
    },
    {
      pageNumber: 28,
      text: "1\tReferences\nPassaro M (2018) Paper title.\n1\nRaney R (1998) Another citation.",
      lines: [
        { text: "1\tReferences", bold: true, fontSize: 17.3 },
        { text: "Passaro M (2018) Paper title.", bold: false, fontSize: 10 },
        { text: "1", bold: true, fontSize: 17.3 },
        { text: "Raney R (1998) Another citation.", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 37,
      text: "2\nA brief introduction to SAR\naltimetry\nTechnical discussion.",
      lines: [
        { text: "2", bold: true, fontSize: 80 },
        { text: "A brief introduction to SAR", bold: true, fontSize: 22 },
        { text: "altimetry", bold: true, fontSize: 22 },
        ...bodyLines("Ch2"),
      ],
    },
    {
      pageNumber: 48,
      text: "References\nCitation entry.",
      lines: [
        { text: "References", bold: true, fontSize: 14 },
        { text: "Citation entry one (2020).", bold: false, fontSize: 10 },
        { text: "Citation entry two (2021).", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 55,
      text: "Part 2: Technological Report\nTable of Contents\n1.Background ... 56",
      lines: [
        { text: "Part 2: Technological Report", bold: true, fontSize: 16 },
        { text: "Table of Contents", bold: true, fontSize: 16 },
        { text: "1.Background .......................... 56", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 56,
      text: "1.Background & Data Acquisition\nData acquisition details.",
      lines: [
        { text: "1.Background & Data Acquisition", bold: true, fontSize: 16 },
        ...bodyLines("Part2"),
      ],
    },
    {
      pageNumber: 59,
      text: "5.References\nCitation in part 2.",
      lines: [
        { text: "5.References", bold: true, fontSize: 16 },
        { text: "Citation in part 2 (2022).", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 62,
      text: "Methods\nNature-style methods appearing after references.",
      lines: [
        { text: "Methods", bold: true, fontSize: 16 },
        ...bodyLines("Methods"),
      ],
    },
    {
      pageNumber: 70,
      text: "References:\nEnd of paper 2 citations.",
      lines: [
        { text: "References:", bold: true, fontSize: 14 },
        { text: "End of paper 2 citations (2023).", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 75,
      text: "Abstract\nStart of stapled paper 3.",
      lines: [
        { text: "Abstract", bold: true, fontSize: 16 },
        ...bodyLines("Paper3"),
      ],
    },
  ];

  const segs = segmentDissertationChapters(tuDelftPages);
  assert.deepEqual(
    segs.map((s) => [s.id, s.kind, s.skipProseAudit, s.startPage]),
    [
      ["front-matter", "front_matter", false, 1],
      ["chapter-1", "chapter", false, 17],
      ["references", "references", true, 28],
      ["chapter-2", "chapter", false, 37],
      ["references-2", "references", true, 48],
      ["chapter-2-2", "chapter", false, 55],
      ["references-3", "references", true, 59],
      ["paper-methods", "paper", false, 62],
      ["references-4", "references", true, 70],
      ["paper-abstract", "paper", false, 75],
    ],
  );
  assert.equal(segs[3]?.title, "Chapter 2: A brief introduction to SAR altimetry");

  const missingSpacePages = [
    {
      pageNumber: 1,
      text: "1. Introduction\nPart 1 text.",
      lines: [
        { text: "1. Introduction", bold: true, fontSize: 16 },
        ...bodyLines("P1"),
      ],
    },
    {
      pageNumber: 10,
      text: "References\nRef 1.",
      lines: [
        { text: "References", bold: true, fontSize: 16 },
        { text: "Ref 1 (2020).", bold: false, fontSize: 10 },
      ],
    },
    {
      pageNumber: 15,
      text: "1.Background & Data Acquisition\nPart 2 body.",
      lines: [
        { text: "1.Background & Data Acquisition", bold: true, fontSize: 16 },
        ...bodyLines("P2"),
      ],
    },
    {
      pageNumber: 20,
      text: "5.References\nFinal refs.",
      lines: [
        { text: "5.References", bold: true, fontSize: 16 },
        { text: "Final ref (2021).", bold: false, fontSize: 10 },
      ],
    },
  ];
  const msSegs = segmentDissertationChapters(missingSpacePages);
  assert.deepEqual(
    msSegs.map((s) => [s.id, s.kind, s.skipProseAudit, s.startPage]),
    [
      ["section-1", "chapter", false, 1],
      ["references", "references", true, 10],
      ["section-1-2", "chapter", false, 15],
      ["references-2", "references", true, 20],
    ],
  );
});

test("KOMA-Script no-dot large-font numbered chapters resume after per-chapter Bibliography despite prose Chapter mentions", () => {
  const filler = [
    { text: "Crystallographic analysis of cesium oxide phases at ambient pressure.", bold: false, fontSize: 10.9 },
    { text: "Powder diffraction profiles were refined using standard Rietveld methods.", bold: false, fontSize: 10.9 },
    { text: "Thermal stability measurements confirmed stoichiometric decomposition.", bold: false, fontSize: 10.9 },
  ];

  const pages = [
    {
      pageNumber: 1,
      text: "Thesis Cover",
      lines: [{ text: "Thesis Cover", bold: true, fontSize: 18 }, ...filler],
    },
    {
      pageNumber: 16,
      text: "1 Introduction",
      lines: [{ text: "1 Introduction", bold: true, fontSize: 24.8 }, ...filler],
    },
    {
      pageNumber: 34,
      text: "Bibliography",
      lines: [
        { text: "Bibliography", bold: true, fontSize: 24.8 },
        { text: "1. Simon, A. (1997). Group 1 and 2 suboxides. Coord. Chem. Rev., 163, 253-270.", bold: false, fontSize: 10.9 },
      ],
    },
    {
      pageNumber: 38,
      text: "2 Methods",
      lines: [
        { text: "2 Methods", bold: true, fontSize: 24.8 },
        { text: "Chapter 5. Bottom: NMR measurement of a sample containing Cs2O. Background signal removed.", bold: false, fontSize: 10.9 },
        ...filler,
      ],
    },
    {
      pageNumber: 44,
      text: "Bibliography",
      lines: [
        { text: "Bibliography", bold: true, fontSize: 24.8 },
        { text: "2. Author, B. (2020). Synthesis notes.", bold: false, fontSize: 10.9 },
      ],
    },
    {
      pageNumber: 46,
      text: "3 Three Ways to (Pseudo-)cubic",
      lines: [{ text: "3 Three Ways to (Pseudo-)cubic", bold: true, fontSize: 24.8 }, ...filler],
    },
    {
      pageNumber: 70,
      text: "Bibliography",
      lines: [
        { text: "Bibliography", bold: true, fontSize: 24.8 },
        { text: "3. Final Ref (2024). Journal of Chemistry, 12, 1-9.", bold: false, fontSize: 10.9 },
      ],
    },
  ];

  const segs = segmentDissertationChapters(pages);
  assert.deepEqual(
    segs.map((s) => [s.id, s.kind, s.skipProseAudit, s.startPage]),
    [
      ["front-matter", "front_matter", false, 1],
      ["section-1", "chapter", false, 16],
      ["references", "references", true, 34],
      ["section-2", "chapter", false, 38],
      ["references-2", "references", true, 44],
      ["section-3", "chapter", false, 46],
      ["references-3", "references", true, 70],
    ],
  );
});
