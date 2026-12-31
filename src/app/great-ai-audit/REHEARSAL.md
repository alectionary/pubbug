# Great AI Audit spreadsheet recheck

Adapted Stageshow’s `static-card` and `overlap` framing (corner-bleed window with a straddling satellite card over a quiet sidebar) to illustrate PubBug’s independent check of PMC11718251 (`Fig.6`, wood strength workbook, NumPy `RandomState(834)`).

The scene opens on the flagged workbook with three external audit reports noted on the satellite card. Clicking `Run check` tests rows 3–5 in sequence and settles on `80 / 80 cells matched` with the shifted-row control (`Shift +1 row: 0 / 80`). It plays once in view; `Replay` starts a fresh run, and `prefers-reduced-motion: reduce` holds on the verified poster frame.

## Rehearsal

Filmed in headless Chromium on Linux (Agent37) at 548×340 (1280px viewport) and 358×324 compact layout (390px viewport), plus light and dark reduced-motion posters and marked states (`open`, `checking`, `verified`). All six `film.mjs --gate` captures returned `rehearsal passed` with zero layout or framing findings. Also verified `scripts/report-directory.cjs` and zero horizontal overflow at 1280px, 390px, and 360px with JavaScript disabled.

Passes 1–3 fixed:
- Straddled the satellite card across the window’s left edge over sidebar filler (`left: 20px` on a `100px` window) and extended the sidebar full-height with a second filler section to eliminate `uneven gutters` and `empty pane`.
- Tightened satellite line spacing (`gap: 4px`, no flex space-between inflation) to clear compact `loose stack`.
- Set the button slot height to an even 16px around the 14px Lucide icon (`half-pixel glyph`) and swapped press feedback to brightness (`lands on a transform` / press width jump).
- Set `.ss-window__url` to `flex: none` so the URL pill hugs its text (`lopsided`).
- Sequenced exit-then-enter opacity delays (`90ms` out, `100ms` delay in) on button slots and card layers so labels never overlap mid-fade.

Shared-runner frame sampling had rAF gaps during continuous motion captures (`inconclusive` coverage on loop timing), and Safari and physical-device playback were not tested.
