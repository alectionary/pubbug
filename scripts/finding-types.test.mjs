import assert from "node:assert/strict";
import { test } from "node:test";
import { require } from "./load-engine.mjs";

const { NextRequest } = require("next/server");
const { unifiedCases } = require("../src/lib/ledger.ts");
const { observationCatalog } = require("../src/lib/paper-observations.ts");
const { buildFindingObservations } = require("../src/lib/domain/finding-observations.ts");
const {
  FINDING_TYPES,
  isFindingTypeId,
  primaryFindingType,
} = require("../src/lib/domain/finding-types.ts");
const casesRoute = require("../src/app/api/cases/route.ts");

test("every published case and observation classifies into at least one valid finding type", () => {
  const cases = unifiedCases(null);
  assert.ok(cases.length >= 190);
  for (const c of cases) {
    assert.ok(Array.isArray(c.findingTypes) && c.findingTypes.length >= 1, c.slug);
    for (const id of c.findingTypes) {
      assert.equal(isFindingTypeId(id), true, `${c.slug} has invalid type ${id}`);
    }
    assert.equal(isFindingTypeId(primaryFindingType(c.findingTypes)), true);
  }

  const observations = buildFindingObservations(observationCatalog().papers);
  assert.ok(observations.length >= 50);
  for (const obs of observations) {
    assert.ok(obs.findingTypes.length >= 1, obs.id);
    for (const id of obs.findingTypes) {
      assert.equal(isFindingTypeId(id), true, `${obs.id} has invalid type ${id}`);
    }
  }
});

test("RNG, image/blot, logic, spectra, spreadsheet, clinical, and software buckets contain expected findings", () => {
  const cases = unifiedCases(null);
  const observations = buildFindingObservations(observationCatalog().papers);
  const bySlug = new Map(cases.map((c) => [c.slug, c]));

  const rngObs = observations.filter((o) => o.findingTypes.includes("rng"));
  assert.ok(rngObs.length >= 26, `expected >= 26 RNG observations/replays, got ${rngObs.length}`);
  assert.ok(rngObs.some((o) => o.kind === "blacklight-replay"));
  assert.ok(rngObs.some((o) => o.kind === "workbook-observation"));

  const imageCases = cases.filter((c) => c.findingTypes.includes("images"));
  assert.ok(imageCases.length >= 11, `expected >= 11 image/blot cases, got ${imageCases.length}`);
  assert.ok(bySlug.get("al-omari-2025-colon-image-duplication")?.findingTypes.includes("images"));
  assert.ok(bySlug.get("yang-2024-mir802-adipose-source-data")?.findingTypes.includes("images"));
  assert.ok(bySlug.get("yang-2024-mir802-adipose-source-data")?.findingTypes.includes("spreadsheets"));

  assert.ok(bySlug.get("PB-001")?.findingTypes.includes("logic"));
  assert.ok(bySlug.get("PB-003")?.findingTypes.includes("logic"));
  assert.ok(observations.filter((o) => o.findingTypes.includes("logic")).length >= 20);

  assert.ok(bySlug.get("atanasov-2021-fuel-cell-hfr-mirror-formula")?.findingTypes.includes("spectra"));
  assert.ok(bySlug.get("maurya-2023-ppef-topoisomerase-source-data")?.findingTypes.includes("spreadsheets"));
  assert.ok(bySlug.get("poise-2008-surgery-beta-blockers")?.findingTypes.includes("clinical"));
  assert.ok(bySlug.get("bcftools-mpileup-info-fs-pmf")?.findingTypes.includes("software"));
  assert.ok(bySlug.get("narin-2021-xray-file-headers")?.findingTypes.includes("software"));

  for (const meta of FINDING_TYPES) {
    const combined =
      cases.filter((c) => c.findingTypes.includes(meta.id)).length +
      observations.filter((o) => o.findingTypes.includes(meta.id)).length;
    assert.ok(combined > 0, `expected non-empty bucket for ${meta.id}`);
  }
});

test("/api/cases supports ?type=<findingTypeId> filtering", async () => {
  for (const typeId of ["images", "logic", "spectra", "spreadsheets", "clinical", "software"]) {
    const res = await casesRoute.GET(
      new NextRequest(`https://pubbug.org/api/cases?type=${typeId}`),
    );
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.count > 0, `expected > 0 cases for ?type=${typeId}`);
    for (const item of body.cases) {
      assert.ok(
        Array.isArray(item.findingTypes) && item.findingTypes.includes(typeId),
        `${item.caseId} missing ${typeId}`,
      );
    }
  }
});
