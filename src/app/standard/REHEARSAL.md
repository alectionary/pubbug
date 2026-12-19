# The 21 experiments

The illustration on the Open Result page is a still. Each square stands for one of the 21 experiments in [Camerer et al.](https://pubmed.ncbi.nlm.nih.gov/31346273/). The 13 blue squares show the count that met the authors’ test. The arrangement carries no information about the order of the experiments.

I adapted Stageshow’s `static-card` example. The cropped window holds the study and the count. The smaller card shows how the percentage rounds. The published page uses four PNGs, so this illustration has no script, animation or separate playback controls. The interactive page uses the actual calculation from the published example.

I compared the reference and the new frames at 960 and 390 CSS pixels. I moved the window edge under the middle of the calculation, aligned the study heading and tightened the gap above 62%. The four final light and dark captures at 400 × 278 and 358 × 278 passed `film.mjs --still --gate --pad 0` with no reported issues. All 21 squares, labels and values stayed in view. The illustration uses Newsreader and PubBug’s blue.

I reviewed the frames myself. I haven’t tested comprehension with readers or checked a physical phone.
