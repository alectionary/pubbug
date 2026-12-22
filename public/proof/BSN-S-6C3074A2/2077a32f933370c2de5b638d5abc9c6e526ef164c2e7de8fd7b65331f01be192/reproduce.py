import math
from scipy import stats
from MACS3.Signal import Prob


def main():
    print("=== Part A: Prob.poisson_cdf(k, lam, lower=True, log10=True) vs scipy.stats.poisson.logcdf ===")
    cases = [
        (0, 1.0),
        (1, 1.0),
        (2, 1.0),
        (5, 5.0),
        (10, 10.0),
        (100, 10.0),
        (1000, 10.0),
        (10000, 10.0),
    ]
    for k, lam in cases:
        got = Prob.poisson_cdf(k, lam, True, True)
        exp = stats.poisson.logcdf(k, lam) / math.log(10)
        print(
            f"  k={k:5d}, lam={lam:5.1f} | "
            f"MACS3 log10(P)={got:9.5f} (P={10**got:10.6g}) | "
            f"exact log10(P)={exp:9.5f} (P={10**exp:10.6g}) | "
            f"ratio={10**(got - exp):.4g}"
        )

    print("\n=== Part B: Prob.poisson_cdf_Q_inv vs scipy.stats.poisson.isf (Wrong Tail) ===")
    for q, lam in [(0.05, 10.0), (0.01, 20.0), (0.95, 10.0)]:
        q_inv = Prob.poisson_cdf_Q_inv(q, lam)
        p_inv = Prob.poisson_cdf_inv(q, lam)
        exact_q_inv = int(stats.poisson.isf(q, lam))
        print(
            f"  tail_prob={q:4.2f}, lam={lam:4.1f} | "
            f"MACS3 poisson_cdf_Q_inv={q_inv:2d} (identical to lower-tail poisson_cdf_inv={p_inv:2d}) | "
            f"exact upper-tail isf={exact_q_inv:2d}"
        )


if __name__ == "__main__":
    main()
