@.claude/pstack-models.md
@AGENTS.md

## Verification gates

- Edit gate: run `corepack pnpm validate` for lint, typecheck, registry verification, and unit tests.
- Merge gate: run `bash scripts/gate.sh` in a disposable Linux checkout for production build and browser checks.
- Shipping checklist: follow `.agents/skills/pubbug-verify/SKILL.md` before shipping domain, API, CLI, or UI changes.
