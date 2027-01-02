import assert from "node:assert/strict";
import test from "node:test";
import { require as tsReq } from "./load-engine.mjs";

const { scanSemFitIndices, scanTabularDeltaChi2PValue } = tsReq("../src/lib/forensics/sem-fit.ts");

test("scanTabularDeltaChi2PValue detects significance-flipping Δχ²(Δdf) vs p contradiction in space-aligned invariance table", () => {
  const plosTable2 = [
    "Table 2. Measurement invariance models on the MCOI and criterion factors.",
    "Model                   χ2             df       Δχ2       Δ df   p        RMSEA (90% CI)        Δ RMSEA        CFI      Δ CFI     SRMR        Δ SRMR",
    "MCOI – Within Korean sample (gender)",
    "Configural              185.064        94                                 .074 (.058,.090)                     .966               .037",
    "Scalar                  180.947        100      4.531     6      .605     .068 (.052,.084)      .006           .970     .004      .038        .001",
    "CD-RISC – Between South Korean and Hungarian Samples",
    "Configural              430.194        98                                 .099 (.089,.109)                     .923               .046",
    "Scalar                  410.687        107      15.899    9      .000     .091 (.081,.100)      .008           .930     .007      .047        .001",
    "COPS – Between South Korean and Hungarian Samples",
    "Configural              210.563        96                                 .059 (.048,.069)                     .981               .035",
    "Scalar                  254.339        104      46.208    8      .000     .065 (.055,.075)      .006           .975     .006      .036        .001",
    "Note: Chi-square difference tests between nested models were conducted using DIFFTEST option in Mplus.",
  ].join("\n");

  const hits = scanSemFitIndices(plosTable2).filter((f) => f.id.startsWith("sem-tabular-dchi2-p-"));
  assert.equal(hits.length, 1, `Expected exactly 1 finding, got ${JSON.stringify(hits)}`);
  assert.equal(hits[0].severity, "HIGH");
  assert.match(hits[0].reported, /15\.899/);
  assert.match(hits[0].computed, /0\.0690/);
});

test("scanTabularDeltaChi2PValue detects tab-delimited Δχ²(Δdf) vs p contradiction and passes clean rows", () => {
  const tabTable = [
    "Model\tχ²\tdf\tΔχ²\tΔdf\tp\tCFI",
    "Configural\t120.4\t50\t—\t—\t—\t0.965",
    "Metric\t130.1\t58\t9.70\t8\t0.287\t0.963",
    "Scalar\t142.8\t66\t12.70\t8\t<0.001\t0.960",
  ].join("\n");

  const hits = scanTabularDeltaChi2PValue(tabTable);
  assert.equal(hits.length, 1, `Expected 1 finding, got ${JSON.stringify(hits)}`);
  assert.equal(hits[0].severity, "HIGH");
  assert.match(hits[0].computed, /0\.1226/);
});

test("scanTabularDeltaChi2PValue skips clean invariance tables and Bollen-Stine bootstrap tables", () => {
  const cleanTable = [
    "Model\tχ²\tdf\tΔχ²\tΔdf\tp",
    "Configural\t210.5\t96\t-\t-\t-",
    "Metric\t224.2\t104\t13.7\t8\t0.090",
    "Scalar\t254.3\t112\t30.1\t8\t<0.001",
  ].join("\n");
  assert.equal(scanTabularDeltaChi2PValue(cleanTable).length, 0);

  const bsTable = [
    "Table 4. Bollen-Stine bootstrap p-values for nested invariance models",
    "Model\tΔχ²\tΔdf\tp",
    "Scalar\t15.899\t9\t0.000",
  ].join("\n");
  assert.equal(scanTabularDeltaChi2PValue(bsTable).length, 0);
});
