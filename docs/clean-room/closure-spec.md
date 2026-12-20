# Clean-Room Specification: Pure-TypeScript Bounded Discrete-Scale Feasibility (CLOSURE)

- **Spec ID:** `PUBBUG-SPEC-CLOSURE-001`
- **License:** MIT (PubBug original clean-room implementation)
- **Target Modules:**
  - `src/lib/forensics/closure-core.ts` (zero-dep, browser- and Node-safe exact `BigInt` solver)
  - `src/lib/forensics/closure.ts` (prose + strictly gated table extractor and `scanClosureFeasibility`)
  - `src/lib/proof.ts` (`closureFeasibility` proof replay)

## 1. Clean-Room Provenance

This specification derives exclusively from published mathematical definitions (granularity-consistent means/SDs, Bhatia–Davis variance bounds, and discrete integer moment feasibility). No source code from external GPL/MIT/R/Rust implementations (`unsum`, `closure-core`, `scrutiny`, `rsprite2`, `CORVIDS`) was inspected or copied.

## 2. Requirements (`REQ-CL-01` – `REQ-CL-09`)

- **REQ-CL-01 (Exact Rational Mean Rounding):** Given integer sample size $N \ge 2$, integer scale bounds $[v_{\min}, v_{\max}]$, and reported mean $M$ at $d_M \in [0, 6]$ decimal places, enumerate integer sums $L \in [N v_{\min}, N v_{\max}]$ whose exact rational mean $L/N$ rounds to $M$ under `ROUNDING_HALF_AWAY_FROM_ZERO` (`0`) or `ROUNDING_HALF_TO_EVEN` (`1`) using `BigInt` arithmetic.
- **REQ-CL-02 (Exact Shifted Sum-of-Squares Interval):** Shifting $y_i = x_i - v_{\min} \in [0, K-1]$ with $K = v_{\max} - v_{\min} + 1$ and $L' = L - N v_{\min}$, compute the exact integer interval $[Q_{\min}, Q_{\max}]$ for $Q = \sum y_i^2$ whose sample ($N-1$) or population ($N$) standard deviation rounds to reported $S$ at $d_S \in [0, 6]$ decimal places.
- **REQ-CL-03 (Closed-Form Discrete Bounds):** At each DFS state over remaining active values $[a, b]$, count $r$, and remaining shifted sum $L'$, prune using exact discrete sum-of-squares extrema:
  - Lower bound (`minSumSq`): concentrating all $r$ integers on $\lfloor L'/r \rfloor$ and $\lfloor L'/r \rfloor + 1$.
  - Upper bound (`maxSumSq`): pushing mass to endpoints $a$ and $b$ with at most one interior value.
- **REQ-CL-04 (Exact Leaf Solvers):** Solve width 1 (`a === b`), width 2 (`b === a + 1`), and width 3 (`b === a + 2`) subproblems analytically in $O(1)$ without recursion.
- **REQ-CL-05 (Two-Sided Branching & Node Budget):** Branch from the narrower of the two active endpoints ($a$ or $b$) and enforce a deterministic `maxNodes` budget (`DEFAULT_MAX_NODES = 500_000`), returning `STATUS_BUDGET_EXCEEDED (-1)` rather than falsely claiming impossibility.
- **REQ-CL-06 (Pre-Filters):** `scanClosureFeasibility` runs CLOSURE only when **both** bounded GRIM (`passesGrimBounded`) and the continuous Bhatia–Davis upper bound (`passesBhatiaDavisBound`) pass, so CLOSURE emits strictly new findings beyond GRIM and continuous range checks.
- **REQ-CL-07 (Input Validation):** Reject non-finite values, $N \notin [2, 10000]$, $K \notin [2, 64]$, $S < 0$, or decimals outside $[0, 6]$ with `STATUS_INVALID_INPUT (-2)`.
- **REQ-CL-08 (Feasibility & Enumeration APIs):** Provide early-exit `checkClosureFeasible`, bounded enumeration `analyzeClosureBounds` (`countFound`, `canBeUnimodal`, `minCounts`, `maxCounts`), and 4-way `checkClosureFourWay`.
- **REQ-CL-09 (Strict Low-FP Extraction & 4-Way Proof Gate):**
  - Emit `CRITICAL` (`detector: "closure_feasibility"`, `proof.method: "closureFeasibility"`) **only** when all 4 combinations `{HalfAwayFromZero, HalfToEven} × {Sample SD, Population SD}` return `STATUS_IMPOSSIBLE (0)` within budget, with $4 \le N \le 120$ and $2 \le K \le 20$.
  - **Prose extractor:** Requires an unambiguous explicit integer scale within `[-1000, +250]` chars, prose `(M, SD)`, an unambiguously bound `N` in the same sentence, and no continuous, adjusted/weighted/non-SD, or multi-item composite context (unless explicitly overridden by `single-item` / `integer total`).
  - **Table extractor:** Parses tab-separated tables with exact column-header `n = ...` (`4 <= N <= 120`), stripping trailing statistical significance superscripts, under two strictly gated modes:
    - **Mode T1 (Integer Numerical VAS / NRS `[0, 10]`):** Requires explicit discrete 0–10 pain scale declaration and rejects any paper mentioning continuous 100-mm / 10-cm ruler VAS; applies strictly to `VAS`/`NRS`/`pain score` rows.
    - **Mode T2 (Single-Item Likert Tables):** Requires explicit single-item/statement Likert scale bounds in the table footnote/caption or a document-unique Likert scale with explicit single-item context, explicit SD confirmation for `M (SD)` cells, and zero composite/subscale/SE/median/IQR/continuous confounders.
