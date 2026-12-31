# Great AI Audit Stageshow demos

Two Stageshow illustrations share one figure language across `/great-ai-audit` (`548×340` wide, `358×324` compact below `500px`, `20px` / `16px` gutters, `14px` stage radius, and `--ss-shadow-hero` / `--ss-shadow-satellite`):

1. **Multi-case hero recheck (`AuditDemo` / `AuditShowcase`)**: Adapted Stageshow’s `static-card` and `overlap` framing with a 3-case switcher (`Wood · seed 834`, `Flies · median`, `Survey · 3.64 vs 4.17`) remounting cleanly at the story boundary (`key={variant + "-" + take}`). Each variant replays verified figures from `PMC11718251` (`80 / 80` cells vs `Shift +1 row: 0 / 80`), `PMC11116528` (`102.033597` unchanged median across 47 vs 35 rows), and `PMC13385652` (`3.64` file mean vs `4.17` in Table 3, amber warning tone).
2. **Reproduce terminal check (`ScriptDemo` / `ScriptShowcase`)**: Uses `<Window chrome="terminal">` + `<Prompt>` with a straddling bottom-left verification card showing `python3 recheck-reports.py` verifying the SHA-256 hash (`71508eb0…d57f`) and confirming all four columns (`B`, `G`, `H`, `I`) with `shift +1: 0`.

Both demos play once in view (`play="once"`), expose explicit `Replay` controls with screen-reader transcripts, adapt to `prefers-color-scheme: dark`, and hold on their verified poster frames under `prefers-reduced-motion: reduce`.

## Rehearsal

Filmed in headless Chromium on Linux (Agent37) across wide (`1280px`) and mobile (`390px`) viewports, light and dark reduced-motion posters, and all three hero switcher states. Every `film.mjs --gate` pass returned `rehearsal passed` (`no-issues-detected`) with zero layout, framing, or console findings. Verified `scripts/great-ai-audit.test.mjs` (7/7), `scripts/report-directory.cjs` (360px no-JS and interactive), and zero horizontal overflow at `1280px`, `390px`, and `360px`.

Shared-runner frame sampling had rAF gaps during earlier continuous motion captures, and Safari and physical-device playback were not tested.
