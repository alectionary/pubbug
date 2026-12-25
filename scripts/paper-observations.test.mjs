import test from "node:test";
import assert from "node:assert/strict";
import { require } from "./load-engine.mjs";
const { observedPapers, observationsFor } = require("../src/lib/paper-observations.ts");
const { paperDirectory, searchIdentifier } = require("../src/lib/domain/paper-directory.ts");

test("reviewed observations resolve by title and paper identifiers", () => {
  const papers = paperDirectory([], null, observedPapers);
  assert.equal(papers.length, observedPapers.length);
  for (const paper of observedPapers) {
    const first = paper.notes[0];
    const description = first.location + ". " + first.text;
    assert.ok(description.length <= 160, paper.doi);
    const row = papers.find(r => r.title === paper.title);
    assert.ok(row);
    assert.equal(row.observations.length, paper.notes.length);
    assert.equal(new Set(paper.notes.map(n => n.location)).size, paper.notes.length);
    for (const id of [paper.doi, paper.pmcid, paper.pmid]) {
      const key = searchIdentifier(id);
      assert.equal(observationsFor(key), paper);
      assert.ok(row.identifiers.includes(key.toLowerCase()));
    }
    for (const note of paper.notes) {
      assert.match(note.pdfHash, /^[a-f0-9]{64}$/);
      assert.ok(note.anchor && note.page > 0);
      if ("workbook" in note) {
        const { url, hash, code, label } = note.workbook;
        assert.match(hash, /^[a-f0-9]{64}$/);
        assert.equal(new URL(url).protocol, "https:");
        if (note.reports) {
          assert.ok(note.reports.length > 0);
          assert.equal(new Set(note.reports.map(r => r.url)).size, note.reports.length);
          for (const report of note.reports) {
            assert.ok(report.label);
            assert.equal(new URL(report.url).protocol, "https:");
          }
        }
        assert.ok(label && note.context && note.detail && note.calculation);
        const primaryName = note.workbook.filename ?? "source.xlsx";
        assert.ok(primaryName.endsWith(".zip")
          ? code.some(line => line.includes(`"${primaryName}"`))
          : code.some(line => line.includes(`load_workbook("${primaryName}"`)));
        assert.ok(code.at(-1).startsWith("print("));
        const second = note.workbook.comparison;
        const secondName = second?.filename ?? "table2.xlsx";
        const expectsSecond = second
          ? secondName.endsWith(".docx")
            ? code.some(line => line.includes(`"${secondName}"`))
            : code.some(line => line.includes(`load_workbook("${secondName}"`))
          : code.some(line => line.includes('load_workbook("table2.xlsx"'));
        assert.equal(expectsSecond, Boolean(second));
        if (second) {
          assert.ok(second.label && second.label !== label);
          assert.equal(new URL(second.url).protocol, "https:");
          assert.match(second.hash, /^[a-f0-9]{64}$/);
          assert.notEqual(second.hash, hash);
        }
        continue;
      }
      assert.ok(note.text.includes(note.reported));
      const below = /^([\d.]+) < ([\d.]+)$/.exec(note.calculation);
      if (below) {
        assert.equal(below[1], note.reported);
        assert.ok(Number(below[1]) < Number(below[2]) && note.text.includes(below[2]));
        continue;
      }
      const odds = /^\((\d+) × (\d+)\) ÷ \((\d+) × (\d+)\) ≈ ([\d.]+)$/.exec(note.calculation);
      const quotient = /^(-?[\d.]+) ÷ ([\d.]+) ≈ (-?[\d.]+)$/.exec(note.calculation);
      const lr = /^\(1 − ([\d.]+)\) ÷ ([\d.]+) ≈ ([\d.]+)$/.exec(note.calculation);
      assert.ok(odds || quotient || lr, note.calculation);
      const exact = odds ? odds[1]*odds[2]/(odds[3]*odds[4]) :
        quotient ? quotient[1]/quotient[2] : (1-Number(lr[1]))/lr[2];
      const shown = (odds || quotient || lr).at(-1);
      const tolerance = 0.5 * 10 ** -shown.split(".")[1].length;
      assert.ok(Math.abs(exact-Number(shown)) <= tolerance + 1e-12, note.location);
      assert.ok(Math.abs(exact-Number(note.reported)) > tolerance, note.location);
    }
  }
});

const { mergeFeed } = require("../src/lib/observation-feed.ts");
const automatic = {
  doi: "10.0000/example", pmcid: "PMC1234567", pmid: "1234567", year: 2026,
  journal: "Example", title: "Example article", date: "2026-12-24",
  xmlHash: "a".repeat(64), pdfHash: "b".repeat(64),
  rows: [
    { rule: "outside", nums: ["0.60","0.80","0.93"], cols: [2] },
    { rule: "mean_square", nums: ["1.109","3","0.327"], cols: [1,2,3] },
    { rule: "coefficient", nums: ["-8.220","4.301","-2.256"], cols: [1,2,4] },
    { rule: "fraction", nums: ["5","20","50.0"], cols: [1] },
  ].map((row,i) => Object.assign(row,{ anchor:"T3", table:"Table 3", page:5, row:i+1, subject:"Group A"})),
};

test("only complete, nonduplicate records with reproducible arithmetic enter the feed", () => {
  const [record] = mergeFeed([], [automatic,automatic]);
  assert.equal(record.notes.length,4);
  assert.equal(record.notes[0].calculation,"0.60 < 0.80");
  assert.equal(record.notes[3].calculation,"100 × 5 ÷ 20 ≈ 25.00%");
  for (const change of [{doi:"bad"}, {pmid:""}, {xmlHash:"X"}, {rows:[]}, {rows: [automatic.rows[0],automatic.rows[0]]}]) {
    assert.deepEqual(mergeFeed([], [{...automatic,...change}]), []);
  }
  for (const id of ["doi","pmcid","pmid"]) {
    assert.deepEqual(mergeFeed(observedPapers, [{...automatic,[id]:observedPapers[0][id]}]),observedPapers);
  }
  const corrected = [["0.85","0.80","0.93"],["1.109","3","0.370"],["-8.220","4.301","-1.911"],["5","20","25.0"]];
  assert.deepEqual(mergeFeed([], [{...automatic,rows:automatic.rows.map((r,i)=>Object.assign({},r,{nums:corrected[i]}))}]),[]);
});

test("replacing or withdrawing a feed updates all identifier lookups without restarting", async () => {
  const { mkdtemp, writeFile, rename, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const dir = await mkdtemp(tmpdir()+"/pubbug-notes-");
  const prior = process.env.PUBBUG_OBSERVATIONS_FILE;
  const path = dir+"/current.json";
  process.env.PUBBUG_OBSERVATIONS_FILE = path;
  try {
    await writeFile(path, JSON.stringify([automatic]));
    for (const id of [automatic.doi,automatic.pmcid,"PMID:"+automatic.pmid]) assert.equal(observationsFor(id).notes.length,4);
    for (const replacement of ["[]","{broken"]) {
      await writeFile(dir+"/pending",replacement);
      await rename(dir+"/pending",path);
      assert.equal(observationsFor(automatic.doi),undefined);
      assert.equal(observationsFor(observedPapers[0].doi),observedPapers[0]);
    }
  } finally {
    if (prior === undefined) delete process.env.PUBBUG_OBSERVATIONS_FILE;
    else process.env.PUBBUG_OBSERVATIONS_FILE=prior;
    await rm(dir,{recursive:true});
  }
});
