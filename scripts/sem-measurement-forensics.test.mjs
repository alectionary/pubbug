import test from "node:test";
import assert from "node:assert/strict";
import { require as tsReq } from "./load-engine.mjs";

const {
  parseTablesFromText,
  scanSemMeasurementTables,
  scanClinicalAndMatrixTables,
} = tsReq("../src/lib/forensics/clinical-tables.ts");

test("SEM CR/AVE detector handles middle-row construct summaries with item prefixes and excludes sqrt(AVE) column", () => {
  const text = [
    "Table 3. Factor loadings.",
    "Constructs\tItems\tFactor loadings\t√AVE\tCR\tAVE",
    "\tEL1\t0.86\t\t\t",
    "\tEL2\t0.85\t\t\t",
    "\tEL3\t0.89\t\t\t",
    "Ethical leadership\tEL4\t0.76\t0.72\t0.94\t0.53",
    "\tEL5\t0.73\t\t\t",
    "\tEL6\t0.81\t\t\t",
    "\tEL7\t0.72\t\t\t",
    "\tEL8\t0.75\t\t\t",
    "\tEL9\t0.82\t\t\t",
    "\tEL10\t0.78\t\t\t",
    "\tKS1\t0.84\t\t\t",
    "Knowledge sharing behavior\tKS2\t0.78\t0.80\t0.90\t0.64",
    "\tKS3\t0.81\t\t\t",
    "\tKS4\t0.77\t\t\t",
    "\tKS5\t0.82\t\t\t",
    "\tPC1\t0.85\t\t\t",
    "Professional commitment\tPC2\t0.82\t0.80\t0.88\t0.64",
    "\tPC3\t0.79\t\t\t",
    "\tPC4\t0.76\t\t\t",
  ].join("\n");

  const hits = scanSemMeasurementTables(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "CRITICAL");
  assert.ok(hits[0].excerpt.includes("Ethical leadership"));
  assert.ok(hits[0].reported.includes("AVE = 0.53"));
  assert.ok(hits[0].computed.includes("0.6382"));

  const full = scanClinicalAndMatrixTables(text);
  assert.equal(
    full.findings.filter((f) => f.id.startsWith("sem-load-")).length,
    1,
  );
});

test("SEM CR/AVE detector handles top-row summary blocks and ignores 2-decimal truncation noise", () => {
  const text = [
    "Table 3. Factors Loading.",
    "Items\tLoadings\tCR\tAVE",
    "Gastronomic Experience\t\t0.92\t0.59",
    "1\t0.761\t\t",
    "2\t0.772\t\t",
    "3\t0.814\t\t",
    "4\t0.773\t\t",
    "5\t0.735\t\t",
    "6\t0.745\t\t",
    "7\t0.803\t\t",
    "8\t0.773\t\t",
    "Satisfaction\t\t0.87\t0.63",
    "1\t0.832\t\t",
    "2\t0.776\t\t",
    "3\t0.821\t\t",
    "4\t0.761\t\t",
    "Destination Loyalty\t\t0.85\t0.66",
    "1\t0.697\t\t",
    "2\t0.795\t\t",
    "3\t0.830\t\t",
  ].join("\n");

  const hits = scanSemMeasurementTables(parseTablesFromText(text));
  assert.equal(hits.length, 1);
  assert.equal(hits[0].severity, "CRITICAL");
  assert.ok(hits[0].excerpt.includes("Destination Loyalty"));
  assert.ok(hits[0].reported.includes("AVE = 0.66"));
  assert.ok(hits[0].reported.includes("CR = 0.85"));
});

test("SEM CR/AVE detector skips ambiguous middle-row tables without item prefixes and unstandardized loadings", () => {
  const ambiguousMiddle = [
    "Table 2. Measurement items",
    "Construct\tItem\tFactor loading\tCR\tAVE",
    "\t1\t0.81\t\t",
    "\t2\t0.84\t\t",
    "Alpha\t3\t0.79\t0.92\t0.50",
    "\t4\t0.82\t\t",
    "Beta\t5\t0.75\t0.88\t0.65",
    "\t6\t0.78\t\t",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(parseTablesFromText(ambiguousMiddle)).length,
    0,
  );

  const unstandardized = [
    "Table 4. Unstandardized CFA",
    "Construct\tFactor loading\tCR\tAVE",
    "Scale A\t\t0.90\t0.60",
    "A1\t1.42\t\t",
    "A2\t0.85\t\t",
    "A3\t0.91\t\t",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(parseTablesFromText(unstandardized)).length,
    0,
  );

  const amosCriticalRatio = [
    "Table 5. Path estimates",
    "Path\tFactor loading\tC.R.\tP",
    "X -> Y1\t0.75\t8.42\t0.001",
    "X -> Y2\t0.80\t9.15\t0.001",
    "X -> Y3\t0.78\t8.80\t0.001",
  ].join("\n");
  assert.equal(
    scanSemMeasurementTables(parseTablesFromText(amosCriticalRatio)).length,
    0,
  );
});
