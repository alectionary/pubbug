# Clean-Room Specification & Provenance: Rust→WASM CLOSURE Feasibility Engine

**Spec ID:** `PUBBUG-SPEC-CLOSURE-WASM-001`  
**Status:** Active  
**License:** MIT (PubBug original clean-room implementation)  
**Target Artifact:** `wasm/closure/` → `src/lib/forensics/wasm/closure.wasm` + `src/lib/forensics/closure-wasm.ts`

---

## 1. Clean-Room Provenance Attestation

This specification and all associated source code (`wasm/closure/src/lib.rs`, `src/lib/forensics/closure-wasm.ts`, `scripts/test-closure-wasm.mjs`) were derived **exclusively from first-principles elementary algebra, discrete convexity, and the published academic references in Section 2**.

No source code, tests, comments, intermediate representations, or git history from `lhdjung/unsum`, `lhdjung/closure-core`, `LukasWallrich/rsprite2`, `CORVIDS`, `scrutiny`, or any Apache-2.0, GPL, LGPL, or AGPL repository was read, inspected, copied, or translated during design or implementation.

---

## 2. Published Academic References

| Ref ID | Citation | Mathematical Contribution Used |
| :--- | :--- | :--- |
| `[BH17]` | Brown, N. J. L., & Heathers, J. A. J. (2017). The GRIM test: A simple technique detects numerous anomalies in the reporting of results in psychology. *Social Psychological and Personality Science*, 8(4), 363–369. | Granularity of rounded integer-scale sample means $L / N$. |
| `[AN16]` | Anaya, J. (2016). The GRIMMER test: A method for testing the validity of reported measures of variability. *PeerJ Preprints*, 4:e2400v1. | Granularity constraints on discrete-scale sample variances and standard deviations. |
| `[BD00]` | Bhatia, R., & Davis, C. (2000). A better bound on the variance. *The American Mathematical Monthly*, 107(4), 353–357. | Sharp upper bound on variance for bounded random variables on $[a, b]$: $\sigma^2 \le (b - \mu)(\mu - a)$. |

---

## 3. Formal Requirements (`REQ-CL-01` – `REQ-CL-10`)

Let a discrete integer response scale be $V = \{v_{\min}, v_{\min}+1, \dots, v_{\max}\} \subset \mathbb{Z}$ with width $K = v_{\max} - v_{\min} + 1 \ge 2$, sample size $N \ge 2$, reported sample mean $M$ printed to $d_M$ decimal places, and reported standard deviation $SD$ printed to $d_S$ decimal places.

### `REQ-CL-01` — Exact Integer Sum Interval & Dual Rounding Verification
- Scale the reported mean by $P_M = 10^{d_M}$ into an exact integer $M_{\text{scaled}} = \operatorname{round}(M \cdot P_M)$ with half-ULP radius $\varepsilon_M = \frac{1}{2} \cdot 10^{-d_M}$.
- Candidate integer sums $L = \sum_{i=1}^N x_i$ must satisfy:
  $$\max\left(N v_{\min},\; \left\lceil \frac{N(2 M_{\text{scaled}} - 1)}{2 P_M} \right\rceil\right) \le L \le \min\left(N v_{\max},\; \left\lfloor \frac{N(2 M_{\text{scaled}} + 1)}{2 P_M} \right\rfloor\right).$$
- Each candidate $L$ is verified directly in exact `i128` rational arithmetic (`L * P_M / N`) under the requested rounding convention:
  - **Half-away-from-zero** (`rounding_mode = 0`): exact midpoints ($2r = N$) round away from zero.
  - **Half-to-even / banker's** (`rounding_mode = 1`): exact midpoints round toward the even neighbor.
  - **Conservative union** (`rounding_mode = 2`): accepts $L$ if either convention rounds $L / N$ to $M_{\text{scaled}} / P_M$.
- Production detector alerts require infeasibility under **both** rounding conventions.
- *Trace:* `[BH17]` + exact rational arithmetic.

### `REQ-CL-02` — Exact Sum-of-Squares Interval & Sample/Population SD Guard
- Shift coordinates by $u_i = x_i - v_{\min} \in \{0, \dots, K - 1\}$, with shifted sum $L' = L - N v_{\min}$ and shifted sum of squares $Q' = \sum_{i=1}^N u_i^2$. Because variance is shift-invariant:
  $$s^2 = \frac{Q - L^2 / N}{D_{\text{var}}} = \frac{N Q' - (L')^2}{N \cdot D_{\text{var}}},$$
  where $D_{\text{var}} = N - 1$ for sample SD (`sd_mode = 0`) and $D_{\text{var}} = N$ for population SD (`sd_mode = 1`).
- Let $P_S = 10^{d_S}$, $S_{\text{scaled}} = \operatorname{round}(SD \cdot P_S)$, $W = N Q' - (L')^2 \ge 0$, and $B = N \cdot D_{\text{var}}$.
- Comparing $4 P_S^2 W$ against $B(2 S_{\text{scaled}} \pm 1)^2$ in exact `i128` arithmetic yields the exact integer interval $[Q'_{\min}(L), Q'_{\max}(L)]$ of valid $Q'$ values with boundary strictness matching `rounding_mode` (`<`/`<=` and `>`/`>=`), avoiding floating-point `sqrt` drift near rounding ties.
- Equivalent unshifted bounds:
  $$Q_{\min}(L) = \left\lceil D_{\text{var}} \max(0, SD - \varepsilon_S)^2 + \frac{L^2}{N} \right\rceil, \qquad Q_{\max}(L) = \left\lfloor D_{\text{var}} (SD + \varepsilon_S)^2 + \frac{L^2}{N} \right\rfloor.$$
- Production detector alerts require infeasibility under **both** sample SD ($N - 1$) and population SD ($N$).
- *Trace:* `[AN16]` + elementary variance algebra.

### `REQ-CL-03` — Histogram Branch-and-Bound Representation
- Represent any integer sample up to permutation by nonnegative histogram counts $(c_0, c_1, \dots, c_{K-1})$ over shifted values $\{0, \dots, K-1\}$ satisfying:
  $$\sum_{u=0}^{K-1} c_u = N, \qquad \sum_{u=0}^{K-1} c_u u = L', \qquad Q'_{\min}(L) \le \sum_{u=0}^{K-1} c_u u^2 \le Q'_{\max}(L).$$
- Recursion maintains a contiguous unassigned value interval $[a, b] \subseteq [0, K-1]$, remaining count $r$, remaining sum $R_L$, and remaining sum-of-squares interval $[R_{Q\min}, R_{Q\max}]$.
- At each step with $b - a \ge 3$, branch on whichever endpoint ($a$ or $b$) has the smaller feasible count span $[c_{\min}, c_{\max}]$, preserving contiguity of the remaining interval.
- Base cases $b - a \le 2$ are solved directly in closed form ($O(1)$ per leaf):
  - $b = a$: unique check $R_L = r a$ and $R_{Q\min} \le r a^2 \le R_{Q\max}$.
  - $b = a + 1$: unique counts $c_{a+1} = R_L - r a$, $c_a = r - c_{a+1}$.
  - $b = a + 2$: letting $d = R_L - r a$, every solution is parameterized linearly by $c_{a+2}$ via $c_{a+1} = d - 2 c_{a+2}$, $c_a = r - d + c_{a+2}$, with exact sum of squares $r a^2 + (2a + 1) d + 2 c_{a+2}$, yielding a direct integer interval $[c_{2,\text{lo}}, c_{2,\text{hi}}]$.
- *Trace:* Elementary combinatorics and integer linear algebra.

### `REQ-CL-04` — Sum Feasibility Bound
- At every recursion state $(r, R_L, a, b)$, prune immediately if $R_L < r a$ or $R_L > r b$.
- Endpoint count bounds when branching on $a$:
  $$\max(0,\; r(a + 1) - R_L) \le c_a \le \min\left(r,\; \left\lfloor \frac{r b - R_L}{b - a} \right\rfloor\right).$$
- Symmetric bounds when branching on $b$:
  $$\max(0,\; R_L - r(b - 1)) \le c_b \le \min\left(r,\; \left\lfloor \frac{R_L - r a}{b - a} \right\rfloor\right).$$
- *Trace:* Elementary inequalities.

### `REQ-CL-05` — Exact Discrete Minimum Sum-of-Squares Bound (Convexity / Integer Jensen)
- Because $f(u) = u^2$ is strictly convex, the integer minimizer of $\sum_{i=1}^r u_i^2$ with $\sum u_i = R_L$ places $r - m$ items at $q = \lfloor R_L / r \rfloor$ and $m = R_L - r q$ items at $q + 1$:
  $$Q_{\text{lo}}(r, R_L) = (r - m) q^2 + m (q + 1)^2 = r q^2 + m (2q + 1).$$
- Prune immediately if $Q_{\text{lo}} > R_{Q\max}$.
- *Trace:* Discrete convexity / Jensen's inequality.

### `REQ-CL-06` — Exact Discrete Maximum Sum-of-Squares Bound (Bhatia–Davis Extreme-Point Bound)
- Because $f(u) = u^2$ is strictly convex, the integer maximizer of $\sum_{i=1}^r u_i^2$ on $[a, b]^r$ with $\sum u_i = R_L$ concentrates mass on endpoints $a$ and $b$ with at most one interior point $t \in (a, b)$.
- With $\Delta = R_L - r a$, $w = b - a$, $n_b = \lfloor \Delta / w \rfloor$, $\text{rem} = \Delta \bmod w$:
  - If $\text{rem} = 0$: $Q_{\text{hi}} = (r - n_b) a^2 + n_b b^2$.
  - If $\text{rem} > 0$: $t = a + \text{rem}$ and $Q_{\text{hi}} = (r - n_b - 1) a^2 + t^2 + n_b b^2$.
- This is strictly tighter than or equal to the continuous Bhatia–Davis bound $(a+b)R_L - rab$ (by $\text{rem}(w - \text{rem}) \ge 0$).
- Prune immediately if $Q_{\text{hi}} < R_{Q\min}$.
- *Trace:* `[BD00]` + extreme-point convexity on integer intervals.

### `REQ-CL-07` — Hard Node Budget & Safe Failure Semantics
- Every search call accepts `max_nodes: u32` (default `500_000`).
- Each visited branch node increments a counter; once `nodes >= max_nodes`, the search halts immediately and returns `STATUS_BUDGET_EXCEEDED` (`-1`).
- The PubBug detector MUST NEVER emit a finding when any tested convention returns `STATUS_BUDGET_EXCEEDED` or `STATUS_INVALID_INPUT`.
- *Trace:* Operational safety requirement.

### `REQ-CL-08` — Dual Engine Modes (`check_feasible` & `analyze_bounds`)
- `check_feasible(...) -> i32`: early-exit feasibility check terminating on the first valid histogram. Returns:
  - `1` = `STATUS_FEASIBLE`
  - `0` = `STATUS_IMPOSSIBLE`
  - `-1` = `STATUS_BUDGET_EXCEEDED`
  - `-2` = `STATUS_INVALID_INPUT`
- `analyze_bounds(..., out_ptr, out_len) -> i32`: bounded enumeration writing `[status, count_found, can_be_unimodal, nodes_visited, min_c[0..K], max_c[0..K]]` into WASM linear memory (`out_len >= 4 + 2*K`).
- A histogram $(c_0, \dots, c_{K-1})$ is unimodal iff once $c_i > c_{i+1}$, no later index satisfies $c_j < c_{j+1}$.
- *Trace:* Clean-room API design.

### `REQ-CL-09` — Raw C-ABI WASM Interface & Zero External Dependencies
- `wasm/closure/Cargo.toml` contains **zero** external crate dependencies (`[dependencies]` is empty).
- Compiled to `wasm32-unknown-unknown` (`crate-type = ["cdylib"]`) exposing only primitive-typed `#[no_mangle] pub extern "C"` symbols (`closure_abi_version`, `closure_scratch_ptr`, `closure_scratch_cap`, `check_feasible`, `analyze_bounds`).
- Loaded in TypeScript exclusively via standard `WebAssembly.instantiate` with zero new npm dependencies.
- When `closure.wasm` is not yet compiled on a host lacking the `wasm32-unknown-unknown` target, `src/lib/forensics/closure-wasm.ts` falls back transparently to a matching clean-room pure-TypeScript implementation of `REQ-CL-01`..`REQ-CL-08` while reporting its active backend (`"wasm"` vs `"ts-fallback"`).

### `REQ-CL-10` — Strict Low-False-Positive Detector Gate in PubBug
`scanClosureFeasibility` (`detector: "closure_feasibility"`, `proof.method: "closureFeasibility"`) only evaluates a `(M, SD, N, [v_min, v_max])` tuple when ALL of the following hold:
1. Sample size $N$ is explicitly stated and $4 \le N \le 120$.
2. Local context explicitly establishes an integer response scale $[v_{\min}, v_{\max}]$ of width $2 \le K \le 20$ (e.g., `"1 to 5 Likert"`, `"5-point scale (1–5)"`, `"1–7 scale"`, `"0–10 scale"`, or explicit integer `min`/`max` bounds).
3. Single-item or explicitly integer-scored total: skips composite/subscale item averages unless item count $k$ is explicitly stated and $N \cdot k \le 120$; skips continuous units (`years`, `age`, `ms`, `s`, `min`, `hours`, `kg`, `cm`, `mm`, `mg`, `ml`, `%`, etc.), weighted/adjusted/EMM/LS-mean estimates, standardized/z-scores, log-transformed values, and imputed/pooled estimates.
4. Both GRIM (under dual rounding) and Bhatia–Davis variance bounds pass, ensuring CLOSURE only fires when contributing a strictly new discrete-combinatorial impossibility proof beyond GRIM and Bhatia–Davis.
5. Tested across all four combinations (`{HalfAwayFromZero, HalfToEven} × {Sample SD, Population SD}`): emits `CRITICAL` **only** when all four combinations return `STATUS_IMPOSSIBLE` (`0`) within the node budget.

---

## 4. License & Build-Tool Provenance Ledger

| Component | Path | License | External Dependencies | Role |
| :--- | :--- | :--- | :--- | :--- |
| Rust CLOSURE Engine | `wasm/closure/src/lib.rs` | MIT (PubBug original) | **0** crates (`[dependencies]` empty) | Core branch-and-bound solver & raw C-ABI WASM exports |
| WASM Build Script | `scripts/build-closure-wasm.sh` | MIT (PubBug original) | None | Deterministic `wasm32-unknown-unknown` build & SHA-256 reporter |
| Rust Toolchain (`rustc`/`cargo`) | Build host / CI only | `MIT OR Apache-2.0` (taken under MIT) | Build tool only (not shipped) | Compiles `wasm/closure` to `closure.wasm` |
| TypeScript Loader & Gate | `src/lib/forensics/closure-wasm.ts` | MIT (PubBug original) | **0** new npm packages (`WebAssembly.instantiate`) | WASM instantiation, low-FP extraction gate, pure-TS fallback |
| Proof Method | `src/lib/proof.ts` (`closureFeasibility`) | MIT (PubBug original) | Existing `zod` only | Deterministic replay of CLOSURE impossibility proofs |
| Oracle & Gate Test Suite | `scripts/test-closure-wasm.mjs` | MIT (PubBug original) | Node built-in `node:test`, `node:assert` | 1,000+ case brute-force oracle + paired positive/negative gate tests |

> **Note on Rust toolchain licensing:** `rustc` and `cargo` are dual-licensed `MIT OR Apache-2.0` (used here under the MIT option) and act strictly as build-time tools. The shipped `.wasm` binary contains only PubBug's original MIT source and Rust `core`/`std` runtime routines (also dual-licensed `MIT OR Apache-2.0`, taken under MIT), with zero Apache-only, GPL, LGPL, or AGPL crates.

---

## 5. Reproducible Build & CI Verification Snippet

To build `src/lib/forensics/wasm/closure.wasm` locally on a host with `rustup`:

```bash
rustup target add wasm32-unknown-unknown && bash scripts/build-closure-wasm.sh
```

Recommended GitHub Actions verification job (zero external crates, deterministic SHA-256 double-build check, native Rust 1,500-case oracle, and Node WASM 1,200-case oracle):

```yaml
  closure-wasm:
    name: Clean-Room CLOSURE Rust→WASM Verification
    runs-on: ubuntu-24.04
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1
        with:
          persist-credentials: false
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce
        with:
          node-version: "22"
      - name: Verify zero external Cargo dependencies
        run: |
          test "$(grep -c '^\[\[package\]\]' wasm/closure/Cargo.lock)" -eq 1
      - name: Run Rust native oracle tests & benchmark
        run: cargo test --manifest-path wasm/closure/Cargo.toml --release -- --nocapture
      - name: Build deterministic closure.wasm twice and verify identical SHA-256
        run: |
          rustup target add wasm32-unknown-unknown
          bash scripts/build-closure-wasm.sh
          SHA1="$(sha256sum src/lib/forensics/wasm/closure.wasm | awk '{print $1}')"
          rm -rf wasm/closure/target/wasm32-unknown-unknown
          bash scripts/build-closure-wasm.sh
          SHA2="$(sha256sum src/lib/forensics/wasm/closure.wasm | awk '{print $1}')"
          test "$SHA1" = "$SHA2"
          echo "Verified deterministic closure.wasm SHA-256: $SHA1"
      - name: Run Node WASM brute-force oracle & low-FP gate suite
        run: node --test scripts/test-closure-wasm.mjs
```

