# Recheck an analysis on your computer

Use this runner only with your own trusted code, input files, plan and installed image. A container shares the host kernel. Do not run downloaded paper bundles or unreviewed code. No part of this command uploads your files to PubBug.

Use Node 22 and a local Docker Engine or Linux Podman runtime with resource limits enabled. Docker uses a local Unix socket at `/var/run/docker.sock` or the Unix socket selected in `DOCKER_HOST`. Podman runs locally. The runner never installs software or pulls an image. Use an existing image that contains your analysis tools and declares no volumes.

## Try a small project

Put four files together. Save the exact sentence `The mean score was 3.33.` in `draft.txt` and the three values 2, 3 and 5 on separate lines in `scores.txt`.

Save this as `analysis.py`.

```python
from pathlib import Path
from statistics import mean

values = [float(line) for line in Path("/inputs/scores.txt").read_text().splitlines()]
print(f"PUBBUG mean={mean(values):.8f}")
```

Save this as `plan.json`. Set the runtime, image and executable path to match your local setup.

```json
{
  "runtime": "docker",
  "image": "python:3.12-alpine",
  "command": ["/usr/local/bin/python", "/inputs/analysis.py"],
  "files": ["analysis.py", "scores.txt"],
  "manuscript": "draft.txt",
  "results": [
    {
      "key": "mean",
      "quote": "The mean score was 3.33.",
      "printed": "3.33",
      "tolerance": "0.005"
    }
  ]
}
```

From the PubBug checkout, run

```sh
node bin/reproduce.mjs /path/to/plan.json > report.txt
```

The example compares 3.33333333 with 3.33. The author allows an absolute difference up to 0.005 for rounding. Choose tolerances before inspecting results. Omit tolerance for an exact comparison. Use the same units in the manuscript and script. The runner never converts proportions to percentages.

Supply unique quotes from a plain UTF-8 manuscript. Each printed number must occur once within its quote. The analysis must emit one line per declared key in the form `PUBBUG key=decimal`. Use ordinary decimal strings, with no thousands separators or exponents. Duplicate, undeclared, missing and malformed results stop the check. Other output stays out of the report.

Exit code 0 means every declared output was within tolerance. Code 1 means at least one difference. Code 2 means no usable comparison. If cleanup cannot be confirmed, inspect the named container before retrying.

## Privacy and limits

Only the listed analysis files go into a temporary read-only input directory. Use simple filenames beside the plan, no links or directories. The runner accepts up to 100 input files totalling 128 MiB, an 8 MiB manuscript, a 128 KiB plan and 100 results. It requests a non-root user, no network access, no capabilities, no writable host mount, a read-only root filesystem and temporary scratch space. It limits the analysis to one CPU, 1 GiB memory, 64 processes, two minutes and 1 MiB per output stream. Runtime support for these limits is required.

The report includes file names, content hashes, result keys, printed and computed numbers and tolerances. Inspect it before sharing. Add it as a supporting text file in PubBug Review with the manuscript first. Agreement only covers the declared numbers. A hard-coded answer, an inappropriate method or a wrong dataset can also match.

To exercise the local runtime check with an existing image containing `/bin/sh` and `id`, run

```sh
PUBBUG_LOCAL_RUNTIME=docker PUBBUG_LOCAL_TEST_IMAGE=alpine:3.21 node --test scripts/reproduce.test.mjs
```
