# Build a scientific check

For a finding about a particular paper, use the [report editor](https://pubbug.org/contribute) or challenge an existing finding on its page. Only use public evidence. Keep private submissions, account details and unpublished manuscripts out of GitHub.

For a new calculation, [propose a check](https://github.com/dnncha/pubbug/issues/new?template=check.yml) or start with a pull request. A small fixture that exposes a false positive is useful on its own.

## First contribution

1. Fork the repo, clone your fork and run `corepack pnpm install --frozen-lockfile` using Node 22.13 or later.
2. Open [the fixture file](scripts/check-fixtures.json). Add a case to the percentage example. For instance, 1 out of 8 reported as 12.5% should pass. Preserve the printed precision by keeping `reported` a string.
3. Run `node scripts/verify-registry.mjs`. Change the expected result temporarily to check that the test catches it. Restore the correct expectation.
4. Push your branch and open a pull request. Include an independent reference calculation and any conditions under which the check is invalid.

## Adding a method

- Add a stable key and ordered input labels in `methods` in [proof.ts](src/lib/proof.ts). Implement the calculation in `calculate`. Validate units, domains, input count and operators before arithmetic. Bound iterative work and reject undefined results.
- Add a fixture group with an independently derived reference, one consistent case, one discrepancy and one invalid input. Include rounding boundaries and counterexamples where applicable. Explain assumptions such as independence, weighting, degrees of freedom and tail choice. For uncertain cases return an inconclusive result.
- The report editor uses the method table. For a dedicated calculator see [tools.ts](src/lib/tools.ts). For automatic detection add an example and a near miss to the [registry tests](scripts/verify-registry.mjs) and update [the scanner](src/lib/forensics/audit.ts).
- Run `corepack pnpm check` for strict TypeScript and type-aware lint in one pass. For quick feedback use `corepack pnpm lint` for syntax rules, `corepack pnpm exec oxlint src/components/Desk.tsx` for one file, or `corepack pnpm typecheck:watch` for incremental compiler diagnostics. The standalone `corepack pnpm typecheck` uses the same TypeScript compiler as Next and preserves generated route types.
- Run `corepack pnpm validate` before opening a PR. This checks lint, TypeScript, scanner fixtures, registry replay, SQLite moderation and the Chrome download. Use Python 3.10+ and Node 22.13+. Regenerate changed extension files with `python3 scripts/package-extension.py`. Use `corepack pnpm lint` or `node --test scripts/forensics.test.mjs` to isolate a failure. Include the exact input, expected evidence and a near miss for each new extraction rule. Mock external paper providers in tests. Run the [full CI gate](NET.md) with `bash scripts/gate.sh` in a disposable Linux checkout with Chromium dependencies. It builds the site once and runs local browser journeys using fixture agents and an isolated store.
- Describe the evidence and limitations. A mismatch alone establishes neither intent nor harm. Disclose agent assistance and independently check generated calculations.
- For pull requests that add or change a detector, proof rule, preflight guardrail, or audit check, fill out the **one-line-per-issue summary table** and **per-study TP / FP scorecard** in [`.github/pull_request_template.md`](.github/pull_request_template.md): keep **what changed** (with file links), **bug/gap origin** (`git blame` / introducing PR or commit for FP fixes and regressions), **motivating study or case** (DOI, PubBug case/record, or fixture), and **empirical `before → after` impact** (TPs caught, FPs removed, negative controls clean) together on one scannable row per issue, plus commit-pinned provenance links (and an update to [docs/peer-projects.md](docs/peer-projects.md) when crediting a peer repo).

Contribute only code and examples you can share under the [MIT license](LICENSE). Use synthetic or freely reusable examples. New methods ship as reviewed code. Never evaluate arbitrary scripts from a finding.
