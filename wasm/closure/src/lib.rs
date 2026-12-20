//! Clean-Room Bounded Discrete-Scale Sample Feasibility Engine (CLOSURE)
//!
//! Specification & Provenance: `docs/clean-room/closure-wasm-spec.md`
//! Spec ID: `PUBBUG-SPEC-CLOSURE-WASM-001` (`REQ-CL-01` through `REQ-CL-10`)
//! License: MIT (PubBug original implementation)
//!
//! Clean-room attestation: Derived exclusively from first-principles elementary
//! algebra, discrete convexity, and published papers (Brown & Heathers 2017;
//! Anaya 2016; Bhatia & Davis 2000). No third-party CLOSURE, SPRITE, GRIMMER,
//! or copyleft/Apache-2.0 source code, tests, or comments were consulted.

use core::cmp::{max, min};

pub const ABI_VERSION: u32 = 1;

pub const STATUS_FEASIBLE: i32 = 1;
pub const STATUS_IMPOSSIBLE: i32 = 0;
pub const STATUS_BUDGET_EXCEEDED: i32 = -1;
pub const STATUS_INVALID_INPUT: i32 = -2;

pub const ROUNDING_HALF_AWAY_FROM_ZERO: u32 = 0;
pub const ROUNDING_HALF_TO_EVEN: u32 = 1;
pub const ROUNDING_BOTH: u32 = 2;

pub const SD_SAMPLE: u32 = 0;
pub const SD_POPULATION: u32 = 1;
pub const SD_BOTH: u32 = 2;

pub const DEFAULT_MAX_NODES: u32 = 500_000;
pub const MAX_SCALE_WIDTH: usize = 64;
pub const MAX_SAMPLE_SIZE: u32 = 10_000;
pub const MAX_DECIMALS: u32 = 6;

/// Header slots written by `analyze_bounds` before `min_c[0..K]` and `max_c[0..K]`:
/// `[status, count_found, can_be_unimodal, nodes_visited]`.
pub const ANALYZE_HEADER_LEN: usize = 4;
pub const SCRATCH_CAP: usize = ANALYZE_HEADER_LEN + 2 * MAX_SCALE_WIDTH;

/// Static linear-memory scratch buffer so WASM callers can invoke `analyze_bounds`
/// without any allocator or external bindings (`REQ-CL-09`).
static mut SCRATCH_BUF: [i32; SCRATCH_CAP] = [0; SCRATCH_CAP];

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
enum RoundingSingle {
    HalfAwayFromZero,
    HalfToEven,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
enum SdSingle {
    Sample,
    Population,
}

#[derive(Copy, Clone, Debug, PartialEq, Eq)]
pub struct BoundsResult {
    pub status: i32,
    pub count_found: u64,
    pub can_be_unimodal: bool,
    pub nodes_visited: u32,
    pub width: usize,
    pub min_c: [u32; MAX_SCALE_WIDTH],
    pub max_c: [u32; MAX_SCALE_WIDTH],
}

#[inline]
fn pow10_i128(d: u32) -> i128 {
    let mut p: i128 = 1;
    let mut i = 0;
    while i < d {
        p *= 10;
        i += 1;
    }
    p
}

#[inline]
fn div_floor_pos(a: i128, b: i128) -> i128 {
    debug_assert!(b > 0);
    let q = a / b;
    let r = a % b;
    if r < 0 {
        q - 1
    } else {
        q
    }
}

#[inline]
fn div_ceil_pos(a: i128, b: i128) -> i128 {
    debug_assert!(b > 0);
    let q = a / b;
    let r = a % b;
    if r > 0 {
        q + 1
    } else {
        q
    }
}

/// Exact rational rounding of `num / den` (`den > 0`) to nearest integer (`REQ-CL-01`).
#[inline]
fn round_rational_i128(num: i128, den: i128, mode: RoundingSingle) -> i128 {
    debug_assert!(den > 0);
    let neg = num < 0;
    let abs_num = if neg { -num } else { num };
    let q = abs_num / den;
    let r = abs_num % den;
    let two_r = r * 2;
    let mag = if two_r < den {
        q
    } else if two_r > den {
        q + 1
    } else {
        match mode {
            RoundingSingle::HalfAwayFromZero => q + 1,
            RoundingSingle::HalfToEven => {
                if q % 2 == 0 {
                    q
                } else {
                    q + 1
                }
            }
        }
    };
    if neg {
        -mag
    } else {
        mag
    }
}

/// Exact integer interval `[q_lo, q_hi]` for shifted sum-of-squares `Q' = sum(c_u * u^2)`
/// such that `sqrt((N * Q' - (L')^2) / (N * D_var))` rounds to `s_scaled / P_S` (`REQ-CL-02`).
fn shifted_q_interval(
    n: i128,
    l_prime: i128,
    s_scaled: i128,
    p_s: i128,
    rm: RoundingSingle,
    sm: SdSingle,
) -> Option<(i64, i64)> {
    let d_var = match sm {
        SdSingle::Sample => n - 1,
        SdSingle::Population => n,
    };
    let b = n.checked_mul(d_var)?;
    let four_p2 = 4i128.checked_mul(p_s)?.checked_mul(p_s)?;
    let denom = four_p2.checked_mul(n)?;
    let l2 = l_prime.checked_mul(l_prime)?;
    let four_p2_l2 = four_p2.checked_mul(l2)?;

    let (strict_lo, strict_hi) = match rm {
        RoundingSingle::HalfAwayFromZero => (false, true),
        RoundingSingle::HalfToEven => {
            if s_scaled % 2 == 0 {
                (false, false)
            } else {
                (true, true)
            }
        }
    };

    let q_lo: i128 = if s_scaled == 0 {
        // Variance >= 0 requires N * Q' >= (L')^2.
        div_ceil_pos(l2, n)
    } else {
        let lo_term = 2 * s_scaled - 1;
        let lo_sq = lo_term.checked_mul(lo_term)?;
        let lo_rhs = b.checked_mul(lo_sq)?;
        let num = lo_rhs.checked_add(four_p2_l2)?;
        let raw_lo = if strict_lo {
            div_floor_pos(num, denom) + 1
        } else {
            div_ceil_pos(num, denom)
        };
        max(div_ceil_pos(l2, n), raw_lo)
    };

    let hi_term = 2 * s_scaled + 1;
    let hi_sq = match hi_term.checked_mul(hi_term) {
        Some(v) => v,
        None => return Some((i64::try_from(q_lo).ok()?, i64::MAX)),
    };
    let q_hi: i128 = match b.checked_mul(hi_sq).and_then(|v| v.checked_add(four_p2_l2)) {
        Some(num) => {
            if strict_hi {
                div_ceil_pos(num, denom) - 1
            } else {
                div_floor_pos(num, denom)
            }
        }
        None => i64::MAX as i128,
    };

    if q_lo > q_hi {
        return None;
    }
    let lo64 = i64::try_from(q_lo).ok()?;
    let hi64 = i64::try_from(min(q_hi, i64::MAX as i128)).ok()?;
    if lo64 > hi64 {
        None
    } else {
        Some((lo64, hi64))
    }
}

/// Exact integer minimum sum-of-squares over `r >= 1` integers with sum `rem_l` (`REQ-CL-05`).
#[inline]
fn min_sum_sq(r: i64, rem_l: i64) -> i64 {
    debug_assert!(r > 0);
    let q = rem_l / r;
    let m = rem_l - r * q;
    // (r - m) * q^2 + m * (q + 1)^2 = r * q^2 + m * (2q + 1)
    r * q * q + m * (2 * q + 1)
}

/// Exact integer maximum sum-of-squares over `r >= 1` integers in `[a, b]` with sum `rem_l` (`REQ-CL-06`).
#[inline]
fn max_sum_sq(r: i64, rem_l: i64, a: i64, b: i64) -> i64 {
    debug_assert!(r > 0 && a < b);
    let delta = rem_l - r * a;
    let w = b - a;
    let n_b = delta / w;
    let rem = delta - n_b * w;
    if rem == 0 {
        let n_a = r - n_b;
        n_a * a * a + n_b * b * b
    } else {
        let n_a = r - n_b - 1;
        let t = a + rem;
        n_a * a * a + t * t + n_b * b * b
    }
}

/// Check unimodality of histogram `counts[0..width]` (`REQ-CL-08`).
#[inline]
fn is_unimodal(counts: &[u32], width: usize) -> bool {
    let mut descending = false;
    let mut i = 1;
    while i < width {
        let prev = counts[i - 1];
        let curr = counts[i];
        if curr < prev {
            descending = true;
        } else if curr > prev && descending {
            return false;
        }
        i += 1;
    }
    true
}

struct SearchState {
    width: usize,
    early_exit: bool,
    max_nodes: u32,
    nodes_visited: u32,
    budget_exceeded: bool,
    found_any: bool,
    count_found: u64,
    can_be_unimodal: bool,
    counts: [u32; MAX_SCALE_WIDTH],
    min_c: [u32; MAX_SCALE_WIDTH],
    max_c: [u32; MAX_SCALE_WIDTH],
}

impl SearchState {
    fn new(width: usize, early_exit: bool, max_nodes: u32) -> Self {
        Self {
            width,
            early_exit,
            max_nodes,
            nodes_visited: 0,
            budget_exceeded: false,
            found_any: false,
            count_found: 0,
            can_be_unimodal: false,
            counts: [0; MAX_SCALE_WIDTH],
            min_c: [u32::MAX; MAX_SCALE_WIDTH],
            max_c: [0; MAX_SCALE_WIDTH],
        }
    }

    #[inline]
    fn record_single_solution(&mut self) {
        self.found_any = true;
        self.count_found = self.count_found.saturating_add(1);
        if !self.early_exit {
            let mut i = 0;
            while i < self.width {
                let c = self.counts[i];
                if c < self.min_c[i] {
                    self.min_c[i] = c;
                }
                if c > self.max_c[i] {
                    self.max_c[i] = c;
                }
                i += 1;
            }
            if !self.can_be_unimodal && is_unimodal(&self.counts, self.width) {
                self.can_be_unimodal = true;
            }
        }
    }

    /// Record a contiguous family of solutions on the final 3 values `{a, a+1, a+2}`
    /// parameterized by `c2 in [c2_lo, c2_hi]` (`REQ-CL-03`).
    #[inline]
    fn record_triple_range(&mut self, a: usize, r: i64, d: i64, c2_lo: i64, c2_hi: i64) {
        let span = (c2_hi - c2_lo + 1) as u64;
        self.found_any = true;
        self.count_found = self.count_found.saturating_add(span);
        if self.early_exit {
            return;
        }
        // Update min/max for already-assigned indices outside [a, a+2]
        let mut i = 0;
        while i < self.width {
            if i < a || i > a + 2 {
                let c = self.counts[i];
                if c < self.min_c[i] {
                    self.min_c[i] = c;
                }
                if c > self.max_c[i] {
                    self.max_c[i] = c;
                }
            }
            i += 1;
        }
        // On [a, a+2]:
        // c0 = r - d + c2 (increasing in c2)
        // c1 = d - 2*c2   (decreasing in c2)
        // c2 = c2         (increasing in c2)
        let c0_min = (r - d + c2_lo) as u32;
        let c0_max = (r - d + c2_hi) as u32;
        let c1_min = (d - 2 * c2_hi) as u32;
        let c1_max = (d - 2 * c2_lo) as u32;
        let c2_min = c2_lo as u32;
        let c2_max = c2_hi as u32;

        if c0_min < self.min_c[a] {
            self.min_c[a] = c0_min;
        }
        if c0_max > self.max_c[a] {
            self.max_c[a] = c0_max;
        }
        if c1_min < self.min_c[a + 1] {
            self.min_c[a + 1] = c1_min;
        }
        if c1_max > self.max_c[a + 1] {
            self.max_c[a + 1] = c1_max;
        }
        if c2_min < self.min_c[a + 2] {
            self.min_c[a + 2] = c2_min;
        }
        if c2_max > self.max_c[a + 2] {
            self.max_c[a + 2] = c2_max;
        }

        if !self.can_be_unimodal {
            let mut c2 = c2_lo;
            while c2 <= c2_hi {
                self.counts[a] = (r - d + c2) as u32;
                self.counts[a + 1] = (d - 2 * c2) as u32;
                self.counts[a + 2] = c2 as u32;
                if is_unimodal(&self.counts, self.width) {
                    self.can_be_unimodal = true;
                    break;
                }
                c2 += 1;
            }
            self.counts[a] = 0;
            self.counts[a + 1] = 0;
            self.counts[a + 2] = 0;
        }
    }

    fn dfs(&mut self, a: usize, b: usize, r: i64, rem_l: i64, q_min: i64, q_max: i64) {
        if self.budget_exceeded || (self.early_exit && self.found_any) {
            return;
        }
        if self.nodes_visited >= self.max_nodes {
            self.budget_exceeded = true;
            return;
        }
        self.nodes_visited += 1;

        if q_min > q_max {
            return;
        }

        // Base case: no remaining items
        if r == 0 {
            if rem_l == 0 && q_min <= 0 && 0 <= q_max {
                let mut i = a;
                while i <= b {
                    self.counts[i] = 0;
                    i += 1;
                }
                self.record_single_solution();
            }
            return;
        }

        let ai = a as i64;
        let bi = b as i64;

        // REQ-CL-04: sum feasibility bound
        if rem_l < r * ai || rem_l > r * bi {
            return;
        }

        // Base case: 1 value left
        if a == b {
            let q = r * ai * ai;
            if rem_l == r * ai && q >= q_min && q <= q_max {
                self.counts[a] = r as u32;
                self.record_single_solution();
                self.counts[a] = 0;
            }
            return;
        }

        // Base case: 2 values left {a, a+1} -> unique solution in O(1)
        if b == a + 1 {
            let c1 = rem_l - r * ai;
            let c0 = r - c1;
            let q = c0 * ai * ai + c1 * (ai + 1) * (ai + 1);
            if q >= q_min && q <= q_max {
                self.counts[a] = c0 as u32;
                self.counts[a + 1] = c1 as u32;
                self.record_single_solution();
                self.counts[a] = 0;
                self.counts[a + 1] = 0;
            }
            return;
        }

        // Base case: 3 values left {a, a+1, a+2} -> closed-form interval in O(1) (REQ-CL-03)
        if b == a + 2 {
            let d = rem_l - r * ai;
            let mut c2_lo = max(0, d - r);
            let mut c2_hi = d / 2;
            let q_base = r * ai * ai + (2 * ai + 1) * d;
            // q_min <= q_base + 2*c2 <= q_max
            let lo_from_q = div_ceil_pos((q_min - q_base) as i128, 2) as i64;
            let hi_from_q = div_floor_pos((q_max - q_base) as i128, 2) as i64;
            c2_lo = max(c2_lo, lo_from_q);
            c2_hi = min(c2_hi, hi_from_q);
            if c2_lo <= c2_hi {
                self.record_triple_range(a, r, d, c2_lo, c2_hi);
            }
            return;
        }

        // REQ-CL-05: exact integer minimum sum-of-squares pruning
        if min_sum_sq(r, rem_l) > q_max {
            return;
        }

        // REQ-CL-06: exact integer maximum sum-of-squares pruning (discrete Bhatia-Davis)
        if max_sum_sq(r, rem_l, ai, bi) < q_min {
            return;
        }

        // Choose whichever endpoint (a or b) has smaller feasible branching span (REQ-CL-04)
        let w = bi - ai;
        let ca_min = max(0, r * (ai + 1) - rem_l);
        let ca_max = min(r, (r * bi - rem_l) / w);

        let cb_min = max(0, rem_l - r * (bi - 1));
        let cb_max = min(r, (rem_l - r * ai) / w);

        if ca_min > ca_max || cb_min > cb_max {
            return;
        }

        let span_a = ca_max - ca_min;
        let span_b = cb_max - cb_min;

        if span_a <= span_b {
            let a_sq = ai * ai;
            let mut c = ca_min;
            while c <= ca_max {
                self.counts[a] = c as u32;
                let nr = r - c;
                let nl = rem_l - c * ai;
                let contrib = c * a_sq;
                self.dfs(a + 1, b, nr, nl, q_min - contrib, q_max - contrib);
                if self.budget_exceeded || (self.early_exit && self.found_any) {
                    self.counts[a] = 0;
                    return;
                }
                c += 1;
            }
            self.counts[a] = 0;
        } else {
            let b_sq = bi * bi;
            let mut c = cb_min;
            while c <= cb_max {
                self.counts[b] = c as u32;
                let nr = r - c;
                let nl = rem_l - c * bi;
                let contrib = c * b_sq;
                self.dfs(a, b - 1, nr, nl, q_min - contrib, q_max - contrib);
                if self.budget_exceeded || (self.early_exit && self.found_any) {
                    self.counts[b] = 0;
                    return;
                }
                c += 1;
            }
            self.counts[b] = 0;
        }
    }
}

/// Merge up to 4 `[lo, hi]` intervals into sorted, disjoint intervals (prevents double-counting).
fn merge_intervals(raw: &[(i64, i64)], count: usize) -> ([(i64, i64); 4], usize) {
    let mut arr = [(0i64, 0i64); 4];
    let mut i = 0;
    while i < count {
        arr[i] = raw[i];
        i += 1;
    }
    // Insertion sort on <= 4 elements
    let mut j = 1;
    while j < count {
        let key = arr[j];
        let mut k = j;
        while k > 0 && arr[k - 1].0 > key.0 {
            arr[k] = arr[k - 1];
            k -= 1;
        }
        arr[k] = key;
        j += 1;
    }
    let mut out = [(0i64, 0i64); 4];
    let mut out_len = 0;
    let mut idx = 0;
    while idx < count {
        let cur = arr[idx];
        if out_len == 0 || cur.0 > out[out_len - 1].1.saturating_add(1) {
            out[out_len] = cur;
            out_len += 1;
        } else if cur.1 > out[out_len - 1].1 {
            out[out_len - 1].1 = cur.1;
        }
        idx += 1;
    }
    (out, out_len)
}

#[allow(clippy::too_many_arguments)]
pub fn run_closure(
    mean: f64,
    sd: f64,
    n: u32,
    scale_min: i32,
    scale_max: i32,
    mean_decimals: u32,
    sd_decimals: u32,
    rounding_mode: u32,
    sd_mode: u32,
    max_nodes: u32,
    early_exit: bool,
) -> BoundsResult {
    let invalid = BoundsResult {
        status: STATUS_INVALID_INPUT,
        count_found: 0,
        can_be_unimodal: false,
        nodes_visited: 0,
        width: 0,
        min_c: [0; MAX_SCALE_WIDTH],
        max_c: [0; MAX_SCALE_WIDTH],
    };

    if !mean.is_finite()
        || !sd.is_finite()
        || sd < 0.0
        || n < 2
        || n > MAX_SAMPLE_SIZE
        || scale_min >= scale_max
        || mean_decimals > MAX_DECIMALS
        || sd_decimals > MAX_DECIMALS
        || rounding_mode > ROUNDING_BOTH
        || sd_mode > SD_BOTH
    {
        return invalid;
    }

    let width_i64 = (scale_max as i64) - (scale_min as i64) + 1;
    if width_i64 < 2 || width_i64 as usize > MAX_SCALE_WIDTH {
        return invalid;
    }
    let width = width_i64 as usize;

    let p_m = pow10_i128(mean_decimals);
    let p_s = pow10_i128(sd_decimals);

    let m_scaled_f = (mean * (p_m as f64)).round();
    let s_scaled_f = (sd * (p_s as f64)).round();
    if !m_scaled_f.is_finite()
        || !s_scaled_f.is_finite()
        || m_scaled_f.abs() > 1e15
        || s_scaled_f < 0.0
        || s_scaled_f > 1e15
    {
        return invalid;
    }
    let m_scaled = m_scaled_f as i128;
    let s_scaled = s_scaled_f as i128;

    let n128 = n as i128;
    let vmin128 = scale_min as i128;
    let vmax128 = scale_max as i128;

    // REQ-CL-01: candidate integer sum range [l_min, l_max]
    let l_lo_bound = div_ceil_pos(n128 * (2 * m_scaled - 1), 2 * p_m);
    let l_hi_bound = div_floor_pos(n128 * (2 * m_scaled + 1), 2 * p_m);
    let l_min = max(n128 * vmin128, l_lo_bound);
    let l_max = min(n128 * vmax128, l_hi_bound);

    let rm_list: [RoundingSingle; 2] = match rounding_mode {
        ROUNDING_HALF_AWAY_FROM_ZERO => [RoundingSingle::HalfAwayFromZero; 2],
        ROUNDING_HALF_TO_EVEN => [RoundingSingle::HalfToEven; 2],
        _ => [RoundingSingle::HalfAwayFromZero, RoundingSingle::HalfToEven],
    };
    let rm_len = if rounding_mode == ROUNDING_BOTH { 2 } else { 1 };

    let sm_list: [SdSingle; 2] = match sd_mode {
        SD_SAMPLE => [SdSingle::Sample; 2],
        SD_POPULATION => [SdSingle::Population; 2],
        _ => [SdSingle::Sample, SdSingle::Population],
    };
    let sm_len = if sd_mode == SD_BOTH { 2 } else { 1 };

    let budget = if max_nodes == 0 {
        DEFAULT_MAX_NODES
    } else {
        max_nodes
    };
    let mut state = SearchState::new(width, early_exit, budget);

    if l_min <= l_max {
        let mut l = l_min;
        while l <= l_max {
            let l_prime = (l - n128 * vmin128) as i64;
            let mut raw_intervals = [(0i64, 0i64); 4];
            let mut raw_count = 0usize;

            let mut ri = 0;
            while ri < rm_len {
                let rm = rm_list[ri];
                if round_rational_i128(l * p_m, n128, rm) == m_scaled {
                    let mut si = 0;
                    while si < sm_len {
                        let sm = sm_list[si];
                        if let Some(iv) =
                            shifted_q_interval(n128, l_prime as i128, s_scaled, p_s, rm, sm)
                        {
                            raw_intervals[raw_count] = iv;
                            raw_count += 1;
                        }
                        si += 1;
                    }
                }
                ri += 1;
            }

            if raw_count > 0 {
                let (merged, merged_len) = merge_intervals(&raw_intervals, raw_count);
                let mut mi = 0;
                while mi < merged_len {
                    let (q_min, q_max) = merged[mi];
                    state.dfs(0, width - 1, n as i64, l_prime, q_min, q_max);
                    if state.budget_exceeded || (early_exit && state.found_any) {
                        break;
                    }
                    mi += 1;
                }
            }

            if state.budget_exceeded || (early_exit && state.found_any) {
                break;
            }
            l += 1;
        }
    }

    let status = if state.found_any {
        if state.budget_exceeded && !early_exit {
            STATUS_BUDGET_EXCEEDED
        } else {
            STATUS_FEASIBLE
        }
    } else if state.budget_exceeded {
        STATUS_BUDGET_EXCEEDED
    } else {
        STATUS_IMPOSSIBLE
    };

    if !state.found_any {
        state.min_c = [0; MAX_SCALE_WIDTH];
        state.max_c = [0; MAX_SCALE_WIDTH];
    }

    BoundsResult {
        status,
        count_found: state.count_found,
        can_be_unimodal: state.can_be_unimodal,
        nodes_visited: state.nodes_visited,
        width,
        min_c: state.min_c,
        max_c: state.max_c,
    }
}

// ============================================================================
// Raw C-ABI WebAssembly Exports (REQ-CL-08, REQ-CL-09)
// ============================================================================

#[no_mangle]
pub extern "C" fn closure_abi_version() -> u32 {
    ABI_VERSION
}

#[no_mangle]
pub extern "C" fn closure_scratch_ptr() -> *mut i32 {
    core::ptr::addr_of_mut!(SCRATCH_BUF) as *mut i32
}

#[no_mangle]
pub extern "C" fn closure_scratch_cap() -> u32 {
    SCRATCH_CAP as u32
}

/// Early-exit feasibility check (`REQ-CL-08`).
/// Returns `1` (FEASIBLE), `0` (IMPOSSIBLE), `-1` (BUDGET_EXCEEDED), `-2` (INVALID_INPUT).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn check_feasible(
    mean: f64,
    sd: f64,
    n: u32,
    scale_min: i32,
    scale_max: i32,
    mean_decimals: u32,
    sd_decimals: u32,
    rounding_mode: u32,
    sd_mode: u32,
    max_nodes: u32,
) -> i32 {
    run_closure(
        mean,
        sd,
        n,
        scale_min,
        scale_max,
        mean_decimals,
        sd_decimals,
        rounding_mode,
        sd_mode,
        max_nodes,
        true,
    )
    .status
}

/// Bounded full enumeration writing `[status, count_found, can_be_unimodal, nodes_visited,
/// min_c[0..K], max_c[0..K]]` to caller-provided `out_ptr` (`out_len >= 4 + 2*K`) (`REQ-CL-08`).
#[no_mangle]
#[allow(clippy::too_many_arguments)]
pub extern "C" fn analyze_bounds(
    mean: f64,
    sd: f64,
    n: u32,
    scale_min: i32,
    scale_max: i32,
    mean_decimals: u32,
    sd_decimals: u32,
    rounding_mode: u32,
    sd_mode: u32,
    max_nodes: u32,
    out_ptr: *mut i32,
    out_len: u32,
) -> i32 {
    let res = run_closure(
        mean,
        sd,
        n,
        scale_min,
        scale_max,
        mean_decimals,
        sd_decimals,
        rounding_mode,
        sd_mode,
        max_nodes,
        false,
    );
    if res.status == STATUS_INVALID_INPUT {
        return STATUS_INVALID_INPUT;
    }
    let needed = ANALYZE_HEADER_LEN + 2 * res.width;
    if out_ptr.is_null() || (out_len as usize) < needed {
        return STATUS_INVALID_INPUT;
    }
    // SAFETY: Caller supplies a valid writable buffer of at least `needed` i32 elements
    // (e.g. from `closure_scratch_ptr()` with capacity `closure_scratch_cap()`).
    unsafe {
        *out_ptr.add(0) = res.status;
        *out_ptr.add(1) = min(res.count_found, i32::MAX as u64) as i32;
        *out_ptr.add(2) = if res.can_be_unimodal { 1 } else { 0 };
        *out_ptr.add(3) = min(res.nodes_visited, i32::MAX as u32) as i32;
        let mut i = 0;
        while i < res.width {
            *out_ptr.add(ANALYZE_HEADER_LEN + i) = res.min_c[i] as i32;
            *out_ptr.add(ANALYZE_HEADER_LEN + res.width + i) = res.max_c[i] as i32;
            i += 1;
        }
    }
    res.status
}

// ============================================================================
// Clean-Room Brute-Force Oracle Verification & Benchmarks
// ============================================================================

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Instant;

    /// Independent brute-force histogram enumerator (no branch-and-bound pruning)
    /// used strictly as a mathematical oracle for `N in [2, 9], K in [2, 5]`.
    fn brute_force_oracle(
        mean: f64,
        sd: f64,
        n: u32,
        scale_min: i32,
        scale_max: i32,
        mean_decimals: u32,
        sd_decimals: u32,
        rounding_mode: u32,
        sd_mode: u32,
    ) -> (u64, bool, Vec<u32>, Vec<u32>) {
        let width = (scale_max - scale_min + 1) as usize;
        let p_m = pow10_i128(mean_decimals);
        let p_s = pow10_i128(sd_decimals);
        let m_scaled = (mean * (p_m as f64)).round() as i128;
        let s_scaled = (sd * (p_s as f64)).round() as i128;
        let n128 = n as i128;

        let rms: Vec<RoundingSingle> = match rounding_mode {
            ROUNDING_HALF_AWAY_FROM_ZERO => vec![RoundingSingle::HalfAwayFromZero],
            ROUNDING_HALF_TO_EVEN => vec![RoundingSingle::HalfToEven],
            _ => vec![RoundingSingle::HalfAwayFromZero, RoundingSingle::HalfToEven],
        };
        let sms: Vec<SdSingle> = match sd_mode {
            SD_SAMPLE => vec![SdSingle::Sample],
            SD_POPULATION => vec![SdSingle::Population],
            _ => vec![SdSingle::Sample, SdSingle::Population],
        };

        let mut counts = vec![0u32; width];
        let mut min_c = vec![u32::MAX; width];
        let mut max_c = vec![0u32; width];
        let mut total = 0u64;
        let mut any_unimodal = false;

        fn rec(
            idx: usize,
            rem: u32,
            scale_min: i32,
            n128: i128,
            p_m: i128,
            p_s: i128,
            m_scaled: i128,
            s_scaled: i128,
            rms: &[RoundingSingle],
            sms: &[SdSingle],
            counts: &mut [u32],
            min_c: &mut [u32],
            max_c: &mut [u32],
            total: &mut u64,
            any_unimodal: &mut bool,
        ) {
            if idx + 1 == counts.len() {
                counts[idx] = rem;
                let mut sum: i128 = 0;
                let mut sum_sq: i128 = 0;
                for (i, &c) in counts.iter().enumerate() {
                    let v = (scale_min as i128) + (i as i128);
                    sum += (c as i128) * v;
                    sum_sq += (c as i128) * v * v;
                }
                let w = n128 * sum_sq - sum * sum; // N * sum((x - xbar)^2)
                let mut matched = false;
                'outer: for &rm in rms {
                    if round_rational_i128(sum * p_m, n128, rm) != m_scaled {
                        continue;
                    }
                    for &sm in sms {
                        let d_var = match sm {
                            SdSingle::Sample => n128 - 1,
                            SdSingle::Population => n128,
                        };
                        let b = n128 * d_var;
                        let u = 4 * p_s * p_s * w;
                        let hi_rhs = b * (2 * s_scaled + 1) * (2 * s_scaled + 1);
                        let lo_rhs = if s_scaled == 0 {
                            0
                        } else {
                            b * (2 * s_scaled - 1) * (2 * s_scaled - 1)
                        };
                        let sd_ok = match rm {
                            RoundingSingle::HalfAwayFromZero => {
                                if s_scaled == 0 {
                                    u < hi_rhs
                                } else {
                                    lo_rhs <= u && u < hi_rhs
                                }
                            }
                            RoundingSingle::HalfToEven => {
                                if s_scaled == 0 {
                                    u <= hi_rhs
                                } else if s_scaled % 2 == 0 {
                                    lo_rhs <= u && u <= hi_rhs
                                } else {
                                    lo_rhs < u && u < hi_rhs
                                }
                            }
                        };
                        if sd_ok {
                            matched = true;
                            break 'outer;
                        }
                    }
                }
                if matched {
                    *total += 1;
                    for i in 0..counts.len() {
                        min_c[i] = min(min_c[i], counts[i]);
                        max_c[i] = max(max_c[i], counts[i]);
                    }
                    if !*any_unimodal && is_unimodal(counts, counts.len()) {
                        *any_unimodal = true;
                    }
                }
                return;
            }
            for c in 0..=rem {
                counts[idx] = c;
                rec(
                    idx + 1,
                    rem - c,
                    scale_min,
                    n128,
                    p_m,
                    p_s,
                    m_scaled,
                    s_scaled,
                    rms,
                    sms,
                    counts,
                    min_c,
                    max_c,
                    total,
                    any_unimodal,
                );
            }
        }

        rec(
            0,
            n,
            scale_min,
            n128,
            p_m,
            p_s,
            m_scaled,
            s_scaled,
            &rms,
            &sms,
            &mut counts,
            &mut min_c,
            &mut max_c,
            &mut total,
            &mut any_unimodal,
        );
        if total == 0 {
            min_c.fill(0);
            max_c.fill(0);
        }
        (total, any_unimodal, min_c, max_c)
    }

    #[test]
    fn exact_grim_and_bhatia_davis_pass_but_closure_proves_impossible() {
        // N = 4, scale 1..5, M = 3.00 (L = 12 passes GRIM), SD = 0.50 (passes Bhatia-Davis <= 2.31),
        // yet smallest nonzero sample SD is sqrt(2/3) = 0.8165 and pop SD is sqrt(0.5) = 0.7071.
        assert_eq!(
            check_feasible(3.00, 0.50, 4, 1, 5, 2, 2, ROUNDING_BOTH, SD_BOTH, 500_000),
            STATUS_IMPOSSIBLE
        );

        // N = 10, scale 1..5, M = 3.00 (L = 30), SD = 0.25 -> impossible under all 4 modes
        assert_eq!(
            check_feasible(3.00, 0.25, 10, 1, 5, 2, 2, ROUNDING_BOTH, SD_BOTH, 500_000),
            STATUS_IMPOSSIBLE
        );

        // N = 10, scale 1..5, M = 3.00, SD = 0.50 -> gap between 0.4714 (sum_sq=2) and 0.6325/0.6667 (sum_sq=4)
        assert_eq!(
            check_feasible(3.00, 0.50, 10, 1, 5, 2, 2, ROUNDING_BOTH, SD_BOTH, 500_000),
            STATUS_IMPOSSIBLE
        );

        // Feasible sample: [1, 2, 3, 4, 5] -> M = 3.00, sample SD = sqrt(2.5) = 1.5811
        assert_eq!(
            check_feasible(3.00, 1.58, 5, 1, 5, 2, 2, ROUNDING_HALF_AWAY_FROM_ZERO, SD_SAMPLE, 500_000),
            STATUS_FEASIBLE
        );
    }

    #[test]
    fn rounding_tie_distinction_and_pop_sd_guard() {
        // N = 4, values [2, 2, 3, 3] -> exact mean = 2.5, sample SD = sqrt(1/3) = 0.5774, pop SD = 0.5000
        // At d_M = 0: M = 2.5 rounds to 3 under HalfAwayFromZero, and to 2 under HalfToEven!
        assert_eq!(
            check_feasible(2.0, 0.58, 4, 2, 3, 0, 2, ROUNDING_HALF_AWAY_FROM_ZERO, SD_SAMPLE, 500_000),
            STATUS_IMPOSSIBLE
        );
        assert_eq!(
            check_feasible(2.0, 0.58, 4, 2, 3, 0, 2, ROUNDING_HALF_TO_EVEN, SD_SAMPLE, 500_000),
            STATUS_FEASIBLE
        );
        assert_eq!(
            check_feasible(2.0, 0.58, 4, 2, 3, 0, 2, ROUNDING_BOTH, SD_SAMPLE, 500_000),
            STATUS_FEASIBLE
        );

        // Population SD guard: [2, 2, 3, 3] has M = 2.50, pop SD = 0.50, sample SD = 0.58
        assert_eq!(
            check_feasible(2.50, 0.50, 4, 2, 3, 2, 2, ROUNDING_BOTH, SD_SAMPLE, 500_000),
            STATUS_IMPOSSIBLE
        );
        assert_eq!(
            check_feasible(2.50, 0.50, 4, 2, 3, 2, 2, ROUNDING_BOTH, SD_POPULATION, 500_000),
            STATUS_FEASIBLE
        );
        assert_eq!(
            check_feasible(2.50, 0.50, 4, 2, 3, 2, 2, ROUNDING_BOTH, SD_BOTH, 500_000),
            STATUS_FEASIBLE
        );
    }

    #[test]
    fn ffi_scratch_buffer_and_invalid_inputs() {
        assert_eq!(closure_abi_version(), ABI_VERSION);
        let ptr = closure_scratch_ptr();
        let cap = closure_scratch_cap();
        assert!(!ptr.is_null());
        assert_eq!(cap as usize, SCRATCH_CAP);

        let status = analyze_bounds(
            3.00,
            1.58,
            5,
            1,
            5,
            2,
            2,
            ROUNDING_HALF_AWAY_FROM_ZERO,
            SD_SAMPLE,
            500_000,
            ptr,
            cap,
        );
        assert_eq!(status, STATUS_FEASIBLE);
        unsafe {
            assert_eq!(*ptr.add(0), STATUS_FEASIBLE);
            assert!(*ptr.add(1) >= 1);
            assert_eq!(*ptr.add(2), 1); // [1,2,3,4,5] is unimodal (flat counts 1,1,1,1,1)
        }

        // Invalid inputs
        assert_eq!(
            check_feasible(f64::NAN, 1.0, 10, 1, 5, 2, 2, 0, 0, 500_000),
            STATUS_INVALID_INPUT
        );
        assert_eq!(
            check_feasible(3.0, -0.1, 10, 1, 5, 2, 2, 0, 0, 500_000),
            STATUS_INVALID_INPUT
        );
        assert_eq!(
            check_feasible(3.0, 1.0, 1, 1, 5, 2, 2, 0, 0, 500_000),
            STATUS_INVALID_INPUT
        );
        assert_eq!(
            check_feasible(3.0, 1.0, 10, 5, 5, 2, 2, 0, 0, 500_000),
            STATUS_INVALID_INPUT
        );
        assert_eq!(
            analyze_bounds(3.0, 1.0, 10, 1, 5, 2, 2, 0, 0, 500_000, ptr, 3),
            STATUS_INVALID_INPUT
        );

        // Node budget enforcement (REQ-CL-07)
        let budget_status = check_feasible(4.00, 1.85, 80, 1, 7, 2, 2, ROUNDING_BOTH, SD_BOTH, 1);
        assert_eq!(budget_status, STATUS_BUDGET_EXCEEDED);
    }

    #[test]
    fn brute_force_oracle_1500_random_cases() {
        // Deterministic LCG PRNG (zero external crates)
        let mut seed: u64 = 0x5EED_C105_0000_0001;
        let mut next_u64 = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            seed
        };

        let mut feasible_count = 0usize;
        let mut impossible_count = 0usize;

        for case_idx in 0..1500 {
            let n = 2 + ((next_u64() >> 32) as u32 % 8); // N in [2, 9]
            let k = 2 + (((next_u64() >> 32) as u32 % 4) as i32); // K in [2, 5]
            let scale_min = (((next_u64() >> 32) as u32 % 5) as i32) - 2; // in [-2, 2]
            let scale_max = scale_min + k - 1;
            let d_m = ((next_u64() >> 32) as u32) % 3; // 0..=2
            let d_s = ((next_u64() >> 32) as u32) % 3; // 0..=2
            let rm = ((next_u64() >> 32) as u32) % 3; // 0..=2
            let sm = ((next_u64() >> 32) as u32) % 3; // 0..=2

            let (mean, sd) = if case_idx % 2 == 0 {
                // Half the cases: sample a random real histogram (possibly slightly perturbed)
                let mut sum = 0.0f64;
                let mut sum_sq = 0.0f64;
                for _ in 0..n {
                    let v = (scale_min + (((next_u64() >> 32) as u32 % (k as u32)) as i32)) as f64;
                    sum += v;
                    sum_sq += v * v;
                }
                let raw_m = sum / (n as f64);
                let denom = if sm == SD_POPULATION { n as f64 } else { (n - 1) as f64 };
                let var = ((sum_sq - sum * sum / (n as f64)) / denom).max(0.0);
                let raw_sd = var.sqrt();
                let pm = 10f64.powi(d_m as i32);
                let ps = 10f64.powi(d_s as i32);
                let perturb = if case_idx % 4 == 0 { 0.0 } else { 1.0 / ps };
                ((raw_m * pm).round() / pm, ((raw_sd + perturb) * ps).round() / ps)
            } else {
                // Half the cases: uniform random (M, SD) inside scale & Bhatia-Davis range
                let pm = 10f64.powi(d_m as i32);
                let ps = 10f64.powi(d_s as i32);
                let u1 = ((next_u64() >> 11) as f64) / ((1u64 << 53) as f64);
                let u2 = ((next_u64() >> 11) as f64) / ((1u64 << 53) as f64);
                let m = scale_min as f64 + u1 * ((k - 1) as f64);
                let max_sd = ((scale_max as f64 - m).max(0.0) * (m - scale_min as f64).max(0.0)
                    * (n as f64)
                    / ((n - 1) as f64))
                    .sqrt();
                let s = u2 * (max_sd + 0.25);
                ((m * pm).round() / pm, (s * ps).round() / ps)
            };

            let (oracle_cnt, oracle_uni, oracle_min, oracle_max) =
                brute_force_oracle(mean, sd, n, scale_min, scale_max, d_m, d_s, rm, sm);

            let feas = check_feasible(mean, sd, n, scale_min, scale_max, d_m, d_s, rm, sm, 500_000);
            let expected_status = if oracle_cnt > 0 {
                feasible_count += 1;
                STATUS_FEASIBLE
            } else {
                impossible_count += 1;
                STATUS_IMPOSSIBLE
            };
            assert_eq!(
                feas, expected_status,
                "check_feasible mismatch on case {case_idx}: M={mean} (d={d_m}), SD={sd} (d={d_s}), N={n}, [{scale_min},{scale_max}], rm={rm}, sm={sm}"
            );

            let bounds = run_closure(
                mean, sd, n, scale_min, scale_max, d_m, d_s, rm, sm, 500_000, false,
            );
            assert_eq!(bounds.status, expected_status);
            assert_eq!(
                bounds.count_found, oracle_cnt,
                "count_found mismatch on case {case_idx}: M={mean} SD={sd} N={n} [{scale_min},{scale_max}] rm={rm} sm={sm}"
            );
            assert_eq!(bounds.can_be_unimodal, oracle_uni, "unimodal mismatch on case {case_idx}");
            assert_eq!(&bounds.min_c[..bounds.width], &oracle_min[..], "min_c mismatch on case {case_idx}");
            assert_eq!(&bounds.max_c[..bounds.width], &oracle_max[..], "max_c mismatch on case {case_idx}");
        }

        assert!(feasible_count > 400, "expected diverse feasible cases, got {feasible_count}");
        assert!(impossible_count > 400, "expected diverse impossible cases, got {impossible_count}");
    }

    #[test]
    fn benchmark_typical_likert_queries() {
        let queries = [
            // (label, mean, sd, n, min, max)
            ("N=10 1..5 impossible", 3.00, 0.25, 10u32, 1, 5),
            ("N=25 1..5 feasible", 3.40, 1.12, 25, 1, 5),
            ("N=60 1..5 impossible", 3.00, 0.08, 60, 1, 5),
            ("N=120 1..5 feasible", 3.25, 1.05, 120, 1, 5),
            ("N=40 1..7 impossible", 4.00, 0.12, 40, 1, 7),
            ("N=120 1..7 feasible", 4.15, 1.42, 120, 1, 7),
        ];
        let start = Instant::now();
        let iters = 100;
        for _ in 0..iters {
            for &(_, m, s, n, vmin, vmax) in &queries {
                let st = check_feasible(m, s, n, vmin, vmax, 2, 2, ROUNDING_BOTH, SD_BOTH, 500_000);
                assert!(st == STATUS_FEASIBLE || st == STATUS_IMPOSSIBLE);
            }
        }
        let elapsed = start.elapsed();
        let per_query_us = elapsed.as_secs_f64() * 1e6 / ((iters * queries.len()) as f64);
        eprintln!(
            "Rust CLOSURE benchmark: {} queries in {:?} ({:.2} us/query)",
            iters * queries.len(),
            elapsed,
            per_query_us
        );
        assert!(per_query_us < 5_000.0, "expected < 5ms/query, got {per_query_us} us");
    }
}
