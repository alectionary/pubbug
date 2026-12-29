import assert from "node:assert/strict";
import { test } from "node:test";
import { require } from "./load-engine.mjs";

const {
  scanGrayCopyMove,
  segmentCompositeSubPanels,
} = require("../src/lib/forensics/panel-challenge.ts");

function makePrng(seedInit) {
  let seed = seedInit >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967295;
  };
}

function paintSyntheticGelPanel(img, x0, y0, pw, ph, seedInit) {
  const rand = makePrng(seedInit);
  const { width, data } = img;
  const bandPositions = [
    { cx: 0.16, cy: 0.25, sx: 0.04, sy: 0.06, amp: 135 },
    { cx: 0.34, cy: 0.42 + rand() * 0.28, sx: 0.05, sy: 0.06, amp: 120 },
    { cx: 0.52, cy: 0.28 + rand() * 0.35, sx: 0.05, sy: 0.07, amp: 140 },
    { cx: 0.7, cy: 0.3 + rand() * 0.35, sx: 0.05, sy: 0.06, amp: 115 },
    { cx: 0.86, cy: 0.25 + rand() * 0.4, sx: 0.04, sy: 0.06, amp: 130 },
  ];

  for (let py = 0; py < ph; py++) {
    const ny = py / ph;
    const rowOff = (y0 + py) * width + x0;
    for (let px = 0; px < pw; px++) {
      const nx = px / pw;
      let val = 48 + (rand() - 0.5) * 34;
      // Add subtle speckled gel grain + lane structure
      val += Math.sin(nx * 29 + seedInit) * 6 + Math.cos(ny * 19 + seedInit * 0.3) * 5;
      for (const b of bandPositions) {
        const dx = (nx - b.cx) / b.sx;
        const dy = (ny - b.cy) / b.sy;
        val += Math.exp(-0.5 * (dx * dx + dy * dy)) * b.amp;
      }
      data[rowOff + px] = Math.max(4, Math.min(245, val));
    }
  }
}

function copyPanel(img, srcX, srcY, dstX, dstY, pw, ph, opts = {}) {
  const { flipH = false, flipV = false, noiseSeed = 0 } = opts;
  const rand = noiseSeed ? makePrng(noiseSeed) : null;
  const { width, data } = img;
  for (let py = 0; py < ph; py++) {
    const sy = flipV ? srcY + ph - 1 - py : srcY + py;
    for (let px = 0; px < pw; px++) {
      const sx = flipH ? srcX + pw - 1 - px : srcX + px;
      const jitter = rand ? (rand() - 0.5) * 6 : 0;
      data[(dstY + py) * width + (dstX + px)] = Math.max(
        0,
        Math.min(255, data[sy * width + sx] + jitter),
      );
    }
  }
}

function makeCompositeGelFigure({ duplicate = null, flipH = false, flipV = false } = {}) {
  // 2x4 multi-panel RT-PCR gel layout with generous white gutters and non-stride spacing
  // (mirrors 10.1128/cdli.9.1.115-125.2002 Fig. 2, where white-border grid matches
  // previously exhausted maxHits before duplicated panels were verified).
  const width = 620;
  const height = 640;
  const data = new Float32Array(width * height);
  data.fill(255);
  const img = { width, height, data };

  const colX = [36, 338];
  const rowY = [28, 177, 326, 475]; // 149px pitch (non-multiple of grid step)
  const pw = 246;
  const ph = 123;

  const panels = [];
  let seed = 101;
  for (let r = 0; r < rowY.length; r++) {
    for (let c = 0; c < colX.length; c++) {
      const x = colX[c];
      const y = rowY[r];
      paintSyntheticGelPanel(img, x, y, pw, ph, seed);
      panels.push({ r, c, x, y, w: pw, h: ph });
      seed += 97;
    }
  }

  if (duplicate) {
    const src = panels[duplicate[0]];
    const dst = panels[duplicate[1]];
    copyPanel(img, src.x, src.y, dst.x, dst.y, pw, ph, {
      flipH,
      flipV,
      noiseSeed: 777,
    });
  }

  return { img, panels };
}

test("segmentCompositeSubPanels isolates all 8 gel panels separated by white gutters", () => {
  const { img } = makeCompositeGelFigure();
  const segmented = segmentCompositeSubPanels(img);
  assert.equal(segmented.length, 8, `Expected 8 gel sub-panels, got ${segmented.length}`);
  for (const p of segmented) {
    assert.ok(p.w >= 200 && p.w <= 246, `Unexpected panel width ${p.w}`);
    assert.ok(p.h >= 100 && p.h <= 123, `Unexpected panel height ${p.h}`);
    assert.ok(p.whiteFraction < 0.1, `Expected dark gel interior, got whiteFraction=${p.whiteFraction}`);
  }
});

test("scanGrayCopyMove catches duplicated sub-panel in 8-panel white-gutter gel composite", () => {
  // Duplicate Panel C (row 2, col 0 -> idx 4) into Panel D (row 3, col 0 -> idx 6)
  const { img, panels } = makeCompositeGelFigure({ duplicate: [4, 6] });
  const hits = scanGrayCopyMove(img, { maxHits: 8 });
  const beats = hits.filter((h) => h.challenge.status === "beats_displaced_controls");
  assert.ok(beats.length >= 1, "Expected duplicated gel sub-panel to beat all 16 displaced controls");

  const top = beats[0];
  assert.equal(hits[0], top, "Strong beats_displaced_controls hit must be ranked #1");
  assert.ok(top.challenge.centerR > 0.96, `Expected centerR > 0.96, got ${top.challenge.centerR}`);
  assert.ok(top.challenge.margin > 0.1, `Expected margin > 0.10, got ${top.challenge.margin}`);
  assert.ok(top.challenge.quadrantMinR > 0.85, `Expected quadrantMinR > 0.85, got ${top.challenge.quadrantMinR}`);
  assert.equal(top.flipped, false);
  assert.equal(top.flippedV, false);

  // Verify the top hit matches the duplicated panels [4] and [6]
  const pSrc = panels[4];
  const pDst = panels[6];
  const matchForward =
    Math.abs(top.y1 - pSrc.y) < 25 && Math.abs(top.y2 - pDst.y) < 25;
  const matchReverse =
    Math.abs(top.y1 - pDst.y) < 25 && Math.abs(top.y2 - pSrc.y) < 25;
  assert.ok(matchForward || matchReverse, "Top hit coordinates should match duplicated panels C and D");
});

test("scanGrayCopyMove catches horizontally and vertically flipped sub-panel duplicates", () => {
  const { img: imgH } = makeCompositeGelFigure({ duplicate: [1, 5], flipH: true });
  const beatsH = scanGrayCopyMove(imgH, { maxHits: 8 }).filter(
    (h) => h.challenge.status === "beats_displaced_controls",
  );
  assert.ok(beatsH.length >= 1, "Expected horizontally flipped sub-panel duplicate to be caught");
  assert.equal(beatsH[0].flipped, true);
  assert.equal(beatsH[0].flippedV, false);

  const { img: imgV } = makeCompositeGelFigure({ duplicate: [0, 3], flipV: true });
  const beatsV = scanGrayCopyMove(imgV, { maxHits: 8 }).filter(
    (h) => h.challenge.status === "beats_displaced_controls",
  );
  assert.ok(beatsV.length >= 1, "Expected vertically flipped sub-panel duplicate to be caught");
  assert.equal(beatsV[0].flipped, false);
  assert.equal(beatsV[0].flippedV, true);
});

test("scanGrayCopyMove produces zero beats_displaced_controls FPs on clean 8-panel gel composite", () => {
  const { img } = makeCompositeGelFigure({ duplicate: null });
  const hits = scanGrayCopyMove(img, { maxHits: 8 });
  const beats = hits.filter((h) => h.challenge.status === "beats_displaced_controls");
  assert.equal(beats.length, 0, `Expected 0 beats_displaced_controls on distinct panels, got ${beats.length}`);
});

test("segmentCompositeSubPanels ignores mostly-white chart / bar-plot panels", () => {
  // Synthetic 2x2 white-background line/bar charts with black axes & bars
  const width = 520;
  const height = 400;
  const data = new Float32Array(width * height);
  data.fill(255);
  const drawChart = (x0, y0, w, h) => {
    // Black axes
    for (let y = y0; y < y0 + h; y++) data[y * width + x0] = 0;
    for (let x = x0; x < x0 + w; x++) data[(y0 + h - 1) * width + x] = 0;
    // A few identical thin dark bars
    for (const bx of [30, 70, 110, 150]) {
      for (let y = y0 + 50; y < y0 + h - 1; y++) {
        for (let x = x0 + bx; x < x0 + bx + 14; x++) {
          data[y * width + x] = 30;
        }
      }
    }
  };
  drawChart(30, 25, 200, 150);
  drawChart(280, 25, 200, 150);
  drawChart(30, 215, 200, 150);
  drawChart(280, 215, 200, 150);

  const panels = segmentCompositeSubPanels({ width, height, data });
  assert.equal(panels.length, 0, "Mostly-white chart panels should be filtered out by whiteFraction guard");
});
