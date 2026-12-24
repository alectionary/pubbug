# Open Result 0.1 · A five-minute exercise

Open the interactive example at https://pubbug.org/standard#example. Change the hypothetical value and see which inference needs another look. The published estimates are in example.json. The two other result files below are teaching exercises. Neither represents a correction from the researchers.

Using Node.js 22 or later, from this folder, run

    node run.mjs example.json --review review.json
    node run.mjs simulation.json --previous example.json
    node run.mjs derivative.json --upstream example.json
    node run.mjs derivative.json --upstream simulation.json
    node --test conformance.mjs

1. The original arithmetic matches. The interpretation needs human review. The review is an illustrative self-check.
2. The simulation changes a copied number. The checker deliberately returns exit code 1. The maximum differs and its dependent argument needs another look. The original 1988 calculation stands.
3. The second record uses the published maximum to ask a new question. Its dependency on the original matches.
4. Supply the changed record instead. The maximum and the claim about half the original estimate now need reassessment, even though the arithmetic on the second record’s local copy still matches.
5. The conformance examples exercise the reference checker, including cycles, missing sources and attempts to reuse a review after an edit.

A fresh question deserves a fresh record address. Use the private editor at https://pubbug.org/standard#write or start from example.json. The portable files in this folder can be hosted anywhere. The MIRA export is a partial projection of the record. See spec.md for the precise contract.

Data credits and locations appear beside each source in example.json. The original 2016 plot is available in Figure 4 at https://www.ejwagenmakers.com/2016/WagenmakersEtAl2016Strack.pdf#page=7 under https://creativecommons.org/licenses/by/2.0/. This example transcribes the point estimates and draws a different comparison.
