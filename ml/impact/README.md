# How PubBug orders numerical findings

The model asks which rows the authors appear to emphasize. A separate comparison checks what the discrepancy does to the numbers. Neither determines the authors’ intent, the true value, or a probability of retraction.

## Historical records

The source is Europe PMC’s open access index and the corresponding version 1 JATS files in the PMC Open Data bucket. The December 2026 run searched for 2012 through October 2026 notices, taking up to 3,000 hits per publication type and display query. This convenience sample cannot estimate population rates. We required a link to a single original paper, a named table or figure and language about reliability in a retraction or an unchanged result in a correction. Text matching gives imperfect labels. Publisher practice, field and selection effects can all influence them. Several notices can refer to the same article, so we exclude repeated original IDs and the current numerical feed from training.

The historical comparison fits separate logistic models to tables and figures. It uses the count and share of displays mentioned, references in the original article and caption overlap with its abstract. A mention in a notice can refer to an unaffected display. The historical comparison stays offline.

The deployed model learns from numerical rows in the original articles. Its training target is whether at least two distinct decimal strings in the row also occur in the abstract. It drops some common constants, rows with fewer than two eligible decimals, and ambiguous one-match examples. This proxy can miss rounding and mistake coincidental matches for the same result. Features cover table position, references, caption, subject and discussion overlap with the title and abstract, row position and analysis type. Numbers, notice language, journal, citation counts and editorial outcome never enter the row predictor. Each paper carries the same total weight. The test split holds out journals. The separate transfer test uses papers from the live feed, including rows without flags. Its labels measure number overlap. They do not measure correctness of the four reader priorities.

## Reader priorities

A contradiction in direction takes precedence. We also call attention to two matching values in the abstract, with a reminder to check the link. The upper tenth of model scores on the historical training rows identifies prominent rows. Large discrepancies on these rows receive more attention. For intervals, a small gap must be at most 5% of the smaller of the estimate and nearest endpoint and at most one tenth of the interval width. Both must be on the same side of one. Repeated small discrepancies move up for review. These are editorial sorting choices, with no claim of clinical or statistical significance.

We match source XML hashes, table anchors, row numbers and the three printed values before using a context vector. New or revised papers lacking context get an explicit unknown unless the direction conflict is clear from the numbers. The checked cases use PubBug’s existing impact assessment. The model makes no inference about the contents of an image or workbook.

## Reproduce

Use Python with requests and lxml for source collection. Keep the public feed snapshot and XML cache outside the checkout. The training bundle contains identifiers and derived features. The private Drive folder for the first run is `@drive/pubbug/impact-v1`. Repeating a search can yield different papers as the index changes.

```sh
python3 ml/impact/fetch.py notices
python3 ml/impact/notices.py fetch
python3 ml/impact/fetch.py "$FEED"
python3 ml/impact/context.py live "$FEED"
python3 ml/impact/context.py history "$FEED"
python3 ml/impact/pack.py
ml-guards check .
gate-run -C "$PWD" --only agent37 --sync-path ml -- 'python3 -m unittest discover -s ml/impact'
colab-job status
colab-job preflight
colab-job run --project pubbug --job impact-v1 --gpu CPU -C "$PWD" --max-code-file-mb 0.025 --upload "$HOME/.cache/pubbug-impact/inputs.gz:inputs.gz" --download "trained.json:$HOME/.cache/pubbug-impact/trained.json" --budget-units 1 --max-hours 0.35 --cmd "python3 ml/impact/train.py"
cp "$HOME/.cache/pubbug-impact/context.json" data/row-context.json
python3 ml/impact/export.py
node ml/impact/parity.mjs "$HOME/.cache/pubbug-impact/trained.json" "$UNITS_SPENT"
ml-guards parity parity.json --min-real-samples 10
ml-guards audit-manifest manifest.json
```

Refreshing context for new feed records only requires the feed fetch, live extraction and context copy. Rerun the priority tests and inspect the coverage before shipping. Never populate the live feed from the training set.
