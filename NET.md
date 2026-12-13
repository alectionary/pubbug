# Feedback net

## Signals by tier

| Tier | Signal | Command | Runs | Time | Status |
|---|---|---|---|---|---|
| inner | Card layout and registry replay | node scripts/verify-registry.mjs | inner, gate | seconds | active |
| production | Every card renders at social dimensions | node scripts/check-cards.mjs | release | seconds | active |

## Escape log

| Date | Symptom | Root cause | Class | Caught by | Fixed (+siblings) | Class guard | Rung | Time to red | Proved |
|---|---|---|---|---|---|---|---|---|---|
| 2026-12-13 | All three share images returned HTTP 500 | Satori needs explicit layout for multiple JSX children | OG layout | live HTTP probe | Header and publication line both use single strings in flex containers | scripts/card-layout.mjs in registry replay plus PNG check on release | 3 rule | 1.7 s for live probe | Original route line 24 failed and two invalid JSX layouts exercise the rule |
