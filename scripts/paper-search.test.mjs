import assert from "node:assert/strict";
import test from "node:test";
import { require } from "./load-engine.mjs";

const { paperIndex, oneEdit } = require("@/lib/domain/paper-search");
const rows = [
  { title: "Other study", journal: "Journal", year: 2018, evidence: "gene expression data with Scanpy" },
  { title: "SCANPY: large-scale single-cell gene expression data analysis", journal: "Genome Biology", year: 2018, keys: ["pb-123"] },
  { title: "Safety of a vaccine in a randomised controlled trial", journal: "Lancet", year: 2021, citation: "Xía et al." },
  { title: "Analysis of RNA-seq data with DESeq2", journal: "Genome Biology", year: 2014 },
  { title: "Parkinson’s disease diagnosis from speech signals", journal: "Reports", year: 2026 },
];
const find = paperIndex(rows, row => row);

test("rank title over evidence, recover spelling, respect citation and exact numbers", () => {
  for (const [q, index] of [
    ["scnapy", 1], ["scanpy", 1], ["single cell expression 2018", 1], ["gene expr", 1],
    ["PB-123", 1], ["xia et al. (2021) vaccin", 2], ["find me the xia RCT", 2],
    ["randomized vaccine", 2], ["rnaseq deseq2", 3], ["parkinsons speech", 4],
  ]) assert.equal(find(q).rows[0], rows[index], q);
  assert.deepEqual(find("scnapy").corrections, ["scanpy"]);
  for (const q of ["xia vaccine 2020", "PB-124", "desEq3", "scnapy vaccine", "10.1234/scanpy", "!!!"]) {
    assert.equal(find(q).rows.length, 0, q);
  }
});

test("correction includes a single swap, substitution, insertion or deletion", () => {
  for (const q of ["biopys", "biopsi", "biopssy", "biopy"]) assert.ok(oneEdit(q, "biopsy"));
  for (const q of ["biopsy", "biop", "biopxx"]) assert.ok(!oneEdit(q, "biopsy"));
});
