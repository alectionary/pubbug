# Great AI Audit Stageshow demos

Two Stageshow illustrations share one figure language across `/great-ai-audit` (`548×340` wide, `358×324` compact below `500px`, `20px` / `16px` gutters, `14px` stage radius, and `--ss-shadow-hero` / `--ss-shadow-satellite`):

1. **Hero spreadsheet recheck (`AuditDemo`)**: Adapted Stageshow’s `static-card` and `overlap` framing to illustrate PubBug’s independent check of `PMC11718251` (`Fig.6`, wood strength workbook, NumPy `RandomState(834)`). Clicking `Run check` tests rows 3–5 in sequence and settles on `80 / 80 cells matched` with `Shift +1 row: 0 / 80`.
2. **Reproduce terminal check (`ScriptDemo`)**: Uses `<Window chrome="terminal">` + `<Prompt>` with a straddling bottom-left verification card showing `python3 recheck-reports.py` verifying the SHA-256 hash (`71508eb0…d57f`) and confirming all four columns (`B`, `G`, `H`, `I`) with `shift +1: 0`.

Both demos play once in view (`play="once"`), expose explicit `Replay` controls with screen-reader transcripts, adapt to `prefers-color-scheme: dark`, and hold on their verified poster frames under `prefers-reduced-motion: reduce`.

## Rehearsal

Filmed in headless Chromium on Linux (Agent37) across wide (`1280px`) and mobile (`390px`) viewports, light and dark reduced-motion posters, and marked states (`open`, `checking`/`running`, `verified`). Every `film.mjs --gate` pass returned `rehearsal passed` with zero layout, framing, or console findings. Verified `scripts/great-ai-audit.test.mjs`, `scripts/report-directory.cjs` (both 360px no-JS and 360px interactive), and zero horizontal overflow at `1280px`, `390px`, and `360px`.

Fixes applied during rehearsal:
- `AuditDemo`: straddled the satellite card across the window edge over full-height sidebar filler, tightened compact card line stack (`gap: 4px`), sized the button slot to an even `16px` box around the `14px` icon, set `.ss-window__url` to `flex: none`, sequenced exit-before-enter opacity transitions, and trimmed total duration to ~3.5s so the animation completes before early scroll.
- `ScriptDemo`: removed the blinking `<Caret />` on the already-submitted command (clearing `touching` and `settle snap`), switched to `fidelity="standard"` with two real rows visible on frame 1 (clearing `skeleton ladder`), and removed an unused `<link rel="preload">` warning on `/report-index`.

Shared-runner frame sampling had rAF gaps during continuous motion captures (`inconclusive` coverage on loop timing), and Safari and physical-device playback were not tested.
