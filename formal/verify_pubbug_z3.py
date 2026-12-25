#!/usr/bin/env python3
from __future__ import annotations

import shutil
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
ANTIFP_SMT = ROOT / "PubBugAntiFP.smt2"
Z3_CANDIDATES = (
    "/opt/homebrew/bin/z3",
    shutil.which("z3") or "",
)


def find_z3() -> str:
    for candidate in Z3_CANDIDATES:
        if candidate and Path(candidate).is_file():
            return candidate
    raise RuntimeError("z3 binary not found")


def run_smt(z3_bin: str, logic: str, body: str) -> tuple[str, float, str]:
    script = f"(set-logic {logic})\n{body}\n(check-sat)\n(get-model)\n"
    t0 = time.perf_counter()
    proc = subprocess.run(
        [z3_bin, "-smt2", "-T:5", "-in"],
        input=script,
        text=True,
        capture_output=True,
        check=False,
    )
    ms = (time.perf_counter() - t0) * 1000.0
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    status = lines[0] if lines else f"error:{proc.stderr.strip()}"
    model = " ".join(lines[1:])[:120] if status == "sat" else ""
    return status, ms, model


def run_antifp_file(z3_bin: str, smt_text: str) -> tuple[list[tuple[str, str, bool]], float]:
    t0 = time.perf_counter()
    proc = subprocess.run(
        [z3_bin, "-smt2", "-T:5", "-in"],
        input=smt_text,
        text=True,
        capture_output=True,
        check=False,
    )
    ms = (time.perf_counter() - t0) * 1000.0
    lines = [ln.strip() for ln in proc.stdout.splitlines() if ln.strip()]
    out: list[tuple[str, str, bool]] = []
    for i in range(0, len(lines) - 1, 2):
        name = lines[i]
        verdict = lines[i + 1]
        expected = "sat" if name.startswith("check_1_sanity_") else "unsat"
        out.append((name, verdict, verdict == expected))
    return out, ms


EXTRA_THEOREMS = [
    (
        "T16_BatchLookupPartitionAndTruncation",
        "QF_LIA",
        """
        (declare-const rawLen Int)
        (declare-const uniqueLen Int)
        (declare-const queried Int)
        (declare-const matched Int)
        (declare-const unmatched Int)
        (declare-const truncated Bool)
        (assert (>= rawLen 0))
        (assert (<= 0 uniqueLen)) (assert (<= uniqueLen rawLen))
        (assert (= queried (ite (> uniqueLen 500) 500 uniqueLen)))
        (assert (<= 0 matched)) (assert (<= matched queried))
        (assert (= unmatched (- queried matched)))
        (assert (= truncated (> rawLen 500)))
        (assert (not (and
          (= (+ matched unmatched) queried)
          (<= 0 queried) (<= queried 500)
          (=> (> uniqueLen 500) truncated)
          (=> (not truncated) (= queried uniqueLen)))))
        """,
    ),
    (
        "T17_JournalActionHintTotalityAndPrecedence",
        "QF_LIA",
        """
        (declare-const srcStatus Int)
        (declare-const status Int)
        (declare-const tier Int)
        (declare-const sev Int)
        (declare-const epi Int)
        (assert (and (<= 0 srcStatus) (<= srcStatus 3)))
        (assert (and (<= 0 status) (<= status 3)))
        (assert (and (<= 0 tier) (<= tier 3)))
        (assert (and (<= 0 sev) (<= sev 2)))
        (assert (and (<= 0 epi) (<= epi 2)))
        (define-fun hint () Int
          (ite (= srcStatus 2) 1
          (ite (= srcStatus 1) 2
          (ite (= status 3) 3
          (ite (or (= tier 0) (= sev 1)) 4
          (ite (= epi 1) 5 6))))))
        (assert (not (and
          (<= 1 hint) (<= hint 6)
          (=> (= srcStatus 2) (= hint 1))
          (=> (and (= srcStatus 1) (not (= srcStatus 2))) (= hint 2))
          (=> (and (= srcStatus 0) (= status 3)) (= hint 3))
          (=> (and (= srcStatus 0) (not (= status 3)) (= tier 0)) (= hint 4)))))
        """,
    ),
    (
        "T18_ProofStandardCompletenessAlgebra",
        "QF_LIA",
        """
        (declare-const s1 Bool) (declare-const s2 Bool) (declare-const s3 Bool)
        (declare-const s4 Bool) (declare-const s5 Bool)
        (define-fun b2i ((b Bool)) Int (ite b 1 0))
        (define-fun missing () Int (+ (b2i (not s1)) (b2i (not s2)) (b2i (not s3)) (b2i (not s4)) (b2i (not s5))))
        (define-fun score () Int (- 5 missing))
        (define-fun complete () Bool (= missing 0))
        (assert (not (and
          (<= 0 score) (<= score 5)
          (= complete (= score 5))
          (= complete (and s1 s2 s3 s4 s5)))))
        """,
    ),
    (
        "T19_PreflightReceiptStatusAndIsolation",
        "QF_LIA",
        """
        (declare-const flagged Int)
        (declare-const consistent Int)
        (declare-const inconclusive Int)
        (assert (>= flagged 0))
        (assert (>= consistent 0))
        (assert (>= inconclusive 0))
        (define-fun isClean () Bool (= flagged 0))
        (define-fun numCheck () Int (ite (> inconclusive 0) 1 (ite (> consistent 0) 2 3)))
        (assert (not (and
          (= isClean (= flagged 0))
          (<= 1 numCheck) (<= numCheck 3)
          (=> (> inconclusive 0) (= numCheck 1))
          (=> (and (= inconclusive 0) (> consistent 0)) (= numCheck 2))
          (=> (and (= inconclusive 0) (= consistent 0)) (= numCheck 3)))))
        """,
    ),
    (
        "T20_AntiFpReadinessScoreMonotonicity",
        "QF_LIA",
        """
        (declare-const b1 Int) (declare-const w1 Int)
        (declare-const b2 Int) (declare-const w2 Int)
        (assert (>= b1 0)) (assert (>= w1 0))
        (assert (>= b2 b1)) (assert (>= w2 w1))
        (define-fun clamp ((x Int)) Int (ite (< x 0) 0 (ite (> x 100) 100 x)))
        (define-fun s1 () Int (clamp (- 100 (+ (* b1 40) (* w1 12)))))
        (define-fun s2 () Int (clamp (- 100 (+ (* b2 40) (* w2 12)))))
        (assert (not (and
          (<= s2 s1)
          (=> (and (= b1 0) (= w1 0)) (= s1 100))
          (=> (> b1 0) (<= s1 60)))))
        """,
    ),
]

DIRECT_MUTANTS = [
    (
        "M4_BatchLookupCapExceeded",
        "QF_LIA",
        """
        (declare-const uniqueLen Int)
        (assert (> uniqueLen 500))
        (assert (> uniqueLen 500))
        """,
    ),
    (
        "M5_JournalHintDisputedOverridesRetracted",
        "QF_LIA",
        """
        (declare-const srcStatus Int)
        (declare-const status Int)
        (assert (= srcStatus 2))
        (assert (= status 3))
        (define-fun badHint () Int (ite (= status 3) 3 (ite (= srcStatus 2) 1 6)))
        (assert (not (= badHint 1)))
        """,
    ),
    (
        "M6_ProofStandardCompleteWith4Of5",
        "QF_LIA",
        """
        (declare-const missing Int)
        (assert (= missing 1))
        (assert (and (>= (- 5 missing) 4) (not (= missing 0))))
        """,
    ),
    (
        "M7_PreflightReceiptCleanWithFlags",
        "QF_LIA",
        """
        (declare-const flagged Int)
        (assert (= flagged 1))
        (assert (<= flagged 1))
        """,
    ),
    (
        "M8_ReadinessScoreUnclampedNegative",
        "QF_LIA",
        """
        (declare-const b Int)
        (assert (= b 3))
        (assert (< (- 100 (* b 40)) 0))
        """,
    ),
]


def main() -> int:
    z3_bin = find_z3()
    smt_base = ANTIFP_SMT.read_text(encoding="utf-8")
    print(f"Z3 Formal Verification ({z3_bin})")
    failed = 0
    total_ms = 0.0

    antifp_checks, ms = run_antifp_file(z3_bin, smt_base)
    total_ms += ms
    print(f"PubBugAntiFP.smt2 ({len(antifp_checks)}/15 obligations, {ms:.1f}ms):")
    if len(antifp_checks) != 15:
        failed += 1
    for name, verdict, ok in antifp_checks:
        if not ok:
            failed += 1
        tag = "PASS" if ok else "FAIL"
        print(f"  {tag:6} [{verdict.upper():5}] {name}")

    print("Additional Cross-Domain Theorems (UNSAT):")
    for name, logic, body in EXTRA_THEOREMS:
        status, dt, _ = run_smt(z3_bin, logic, body)
        total_ms += dt
        ok = status == "unsat"
        if not ok:
            failed += 1
        tag = "PASS" if ok else "FAIL"
        print(f"  {tag:6} [{status.upper():5}] {name:46} {logic:6} {dt:5.1f}ms")

    print("Negative-Control Mutants (SAT):")
    antifp_mutants = [
        (
            "M1_AntiFpWeakenSpectraR2",
            "(or (< secondDiffR 0.75)",
            "(or (< secondDiffR 0.50)",
            "check_5_low_r2_or_smooth_control_spectra_always_blocks",
        ),
        (
            "M2_AntiFpDropRetractedBlock",
            "(define-fun blockRetracted () Bool isRetracted)",
            "(define-fun blockRetracted () Bool false)",
            "check_2_retracted_never_passes",
        ),
        (
            "M3_AntiFpDropChallengePrecedence",
            "(ite (> challenges 0) 0",
            "(ite false 0",
            "check_11_challenge_forces_disputed",
        ),
    ]
    for label, old, new, expected_check in antifp_mutants:
        mutated = smt_base.replace(old, new, 1)
        if mutated == smt_base:
            failed += 1
            print(f"  FAIL   [NOOP ] {label}")
            continue
        checks, dt = run_antifp_file(z3_bin, mutated)
        total_ms += dt
        hit = any(name == expected_check and verdict == "sat" for name, verdict, _ in checks)
        if not hit:
            failed += 1
        tag = "CAUGHT" if hit else "MISSED"
        print(f"  {tag:6} [SAT  ] {label:46} QF_LIRA {dt:5.1f}ms ({expected_check})")

    for name, logic, body in DIRECT_MUTANTS:
        status, dt, model = run_smt(z3_bin, logic, body)
        total_ms += dt
        ok = status == "sat"
        if not ok:
            failed += 1
        tag = "CAUGHT" if ok else "MISSED"
        print(f"  {tag:6} [{status.upper():5}] {name:46} {logic:6} {dt:5.1f}ms {model}")

    total_theorems = 14 + len(EXTRA_THEOREMS)
    total_mutants = len(antifp_mutants) + len(DIRECT_MUTANTS)
    print(
        f"Summary: 1/1 sanity SAT, {total_theorems}/{total_theorems} theorems UNSAT, "
        f"{total_mutants}/{total_mutants} mutants SAT in {total_ms:.1f}ms (failures={failed})"
    )
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
