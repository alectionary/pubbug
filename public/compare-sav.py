import argparse
import hashlib
import json
import math
from pathlib import Path

import pyreadstat


def read(path):
    data, metadata = pyreadstat.read_sav(str(path), output_format="dict")
    if not metadata.number_rows:
        raise ValueError("No rows to compare")
    return data, {"sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
                  "rows": metadata.number_rows}


def compare(left, right, pairs):
    a, first = read(left)
    b, second = read(right)
    if first["rows"] != second["rows"]:
        raise ValueError("Different row counts. Establish alignment before comparing.")
    results = []
    for pair in pairs:
        x, y = pair.split("=", 1)
        if x not in a or y not in b:
            raise ValueError(f"Unknown column in {pair}. Check spelling with --columns.")
        values = list(zip(a[x], b[y]))
        if any(isinstance(v, str) for row in values for v in row):
            raise ValueError(f"Only numeric columns are supported ({pair})")
        valid = [(i, j) for i, j in values if i is not None and j is not None
                 and math.isfinite(i) and math.isfinite(j)]
        results.append({"columns": pair, "comparable": len(valid),
                        "excluded": len(values) - len(valid),
                        "exact_matches": sum(i == j for i, j in valid),
                        "distinct_pairs": len(set(valid))})
    return {"first": first, "second": second, "comparisons": results,
            "scope": "Stored numeric values in file order. Verify units, arm codes, row order and shared sources. Matches alone cannot establish identity or cause."}


def main():
    parser = argparse.ArgumentParser(description="Compare two SPSS files locally in stored row order.")
    parser.add_argument("first", type=Path)
    parser.add_argument("second", type=Path)
    parser.add_argument("pairs", nargs="*", metavar="LEFT=RIGHT")
    parser.add_argument("--columns", action="store_true")
    args = parser.parse_args()
    try:
        if args.columns:
            result = [list(read(path)[0]) for path in (args.first, args.second)]
        elif args.pairs:
            result = compare(args.first, args.second, args.pairs)
        else:
            parser.error("Use --columns or specify pairs such as height=height")
        print(json.dumps(result, indent=2, ensure_ascii=False))
    except (ValueError, OSError, pyreadstat.ReadstatError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
