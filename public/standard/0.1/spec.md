# Open Result Standard 0.1

Public working draft · PubBug · 19 December 2026

A result should come with enough information for someone else to disagree precisely. A change to the evidence should leave a trail to the conclusions that used it. Anyone who follows that trail should be able to publish what they learned.

## The publishing agreement

1. Publish one answer at a time. State a question, scope and omissions. Give each material observation, calculation and interpretation in that answer an identifier. A paper can assemble many such records. An annotation of an existing paper MUST identify its contributor and distinguish their analysis from the authors’ claims.
2. Expose the reasoning. Each claim MUST reach a named source through explicit premises. State how to check the claim, what it assumes, how uncertain it is and what observation or argument would require revision. A reviewer SHOULD be able to propose the next discriminating test without guessing what the author meant.
3. Preserve disagreement. Publish checks, objections, replication attempts and documented decisions to retain a conclusion as separate, attributable objects. A publisher MUST distinguish a failed check, a check that could not run, and a check nobody has attempted. Conclusions do not inherit truth or falsity from a vote, an author, a venue or a linked record.
4. Keep a history. Archive every published revision and its reviews. A new revision MUST identify what changed. A publisher tracking dependencies MUST flag affected claims for reassessment and keep the original citation resolvable. A flag is a request to look again. It MUST NOT silently rewrite a downstream result.
5. Keep the record portable. Any repository can host the files. Readers MUST be able to obtain the exact public bytes and inspect the method without an account with PubBug. Keep protected materials with their custodian. State access conditions and publish only disclosable information.

MUST denotes a requirement for the relevant role. SHOULD denotes a recommendation. A well-formed file alone cannot establish that a publisher has kept these commitments.

## Smallest useful publication

One author, one question, one source, one observation and one way that observation could be wrong are enough. An inaccessible source still needs a public description or access procedure. An unavailable dataset must never be treated as evidence against a claim. A design, conjecture or proposed experiment without observations can be cited as background, but falls outside this result format.

Use the [author form](https://pubbug.org/standard#write) or inspect [the worked example](https://pubbug.org/standard/0.1/example.json). The example is retrospective. A timestamp or hash alone cannot establish preregistration. For prospective work, cite the dated registration, distinguish planned from exploratory analyses and disclose deviations in the method.

## File contract

The normative shapes are [result JSON Schema](https://pubbug.org/standard/0.1/schema.json) and [review JSON Schema](https://pubbug.org/standard/0.1/review.schema.json), draft 2020-12. Apply the semantic rules below as well. A producer MUST emit UTF-8 JSON with unique member names, nonblank required text, finite binary64 numbers and no executable payload. Unknown fields are invalid for this version. Optional files outside the core may accompany it. Treat file contents as data, never as instructions. The reference reader uses JSON.parse and cannot detect duplicate member names after parsing.

### Identity and scope

- The format tag is open-result/0.1. The record field is a stable author-controlled HTTPS identifier without embedded credentials. A draft can reserve its intended location. The publication must identify where its exact versions are archived.
- Revision starts at integer 1, with no previous or change fields. Each later revision increments by one, keeps the record identifier, names the SHA-256 of the previous file in previous and explains the change in change. Hash the exact bytes, including whitespace, as 64 lowercase hex characters. No canonicalization. Record identifier, file digest and local claim ID together name a citable claim. A digest identifies bytes. Authorship and time need separate evidence.
- The contributors list assigns roles. Disclose automation. A pseudonym or an explicit anonymous credit is allowed. The scope names relevant population or materials, comparison, outcome, conditions and time frame. The omissions field bounds coverage. A selected example MUST NOT be presented as coverage of an entire paper or field.
- A claim ID persists for revisions of the same proposition. Give a materially different question a new record. Never recycle removed IDs. Source and claim IDs are unique across the file. References in one list cannot repeat.

### Evidence and premises

- A source needs a public HTTPS address, a precise locator, credit, access status and a lineage identifier describing the underlying data. Reuse the same lineage for repeated analyses of the same inputs. Prefer a stable dataset accession. Disclose overlap or uncertainty about shared inputs. Access can be open, restricted or unavailable. Include sha256 for an exact artifact where possible. A reader claiming to have verified a file MUST compare its bytes or describe the version actually examined.
- Each claim has a kind (observation, calculation or interpretation), statement, method, assumptions, uncertainty, wouldChange, sources and requires. An empty assumptions list means the contributor identified none. State a plausible counterexample or a condition that would narrow the answer. For estimates, give units and uncertainty or explain what is missing. For logical claims, specify the premises and where the argument would cease to apply.
- Sources name direct evidence. Requires names indispensable local premises. At least one of the two lists must be nonempty. Resolve all references by ID. Reject cycles. Alternative arguments may coexist as separate claims. A background citation does not belong in requires.
- For an external premise include upstream on its source, giving another record URL, file digest and claim ID. A consumer comparing the pinned file MUST verify that the claim exists. A different digest triggers reassessment of the dependent branch. A consumer without the file MUST describe the link as unchecked. The reference checker compares one supplied external file at a time. It does not crawl the web or detect cycles across repositories.

### Replay profile

A calculation MAY supply a replay. Other claims require human review. Replay names a direct source with a nonempty series of uniquely labelled values, exact matching unit, operation, expected value and nonnegative absolute tolerance. The method MUST justify tolerance and rounding. Applications MUST show values and tolerance when presenting a comparison. A large tolerance can make a check uninformative.

Use binary64 arithmetic in input order. Difference means first minus second and needs exactly two entries. Maximum and minimum select the greatest or least entry. Sum adds from zero. Mean divides that sum by the count. Reject nonfinite results. Match when the absolute difference from expected is at most tolerance. Otherwise report mismatch. A mismatch is a valid, reportable result. Without replay, return manual. Never execute submitted code.

A replay checks the embedded values. Record any inspection of the original source separately. Every transitive dependent of a mismatch gets reconsider=true, independently of its own replay status. A match never certifies the source, experimental design, author intent, causal interpretation or independence.

### Reviews, reuse and correction

A detached open-result-review/0.1 names the record, exact SHA-256 and claim ID, contributor and role, method, evidence, data lineage and limits. It declares one kind (reanalysis, replication, critique or reassessment) and one outcome (supports, challenges, inconclusive or blocked). Credit the work regardless of direction. A blocked review explains what would enable the check. A reassessment MUST identify the event, previous reasoning and why its conclusion changes or survives.

A replication requires fresh observations. Reject an empty lineage list or a declared lineage in common with the target record, comparing trimmed lower-case labels. Distinct labels do not establish independence. Reanalysis of a shared dataset can still be valuable. A service MUST disclose known common data, methods, agents or authors before describing a check as independent. Reviews stay with their original bytes even when two revisions say the same thing.

For adjacent versions, verify the revision link first. Compare sources and claims by ID and parsed value, ignoring object member order. Array order matters. Report removals and flag new or changed claims, claims using changed sources and their transitive dependents. Revisit all claims if the question, scope or omissions change. A change of contributor credit alone leaves the local reasoning intact. The external check conservatively flags every use of a changed snapshot until someone reassesses the target. Record decisions separately, including reasons for no change.

## Implement and test

Download [the complete starter kit](https://pubbug.org/standard/kit.zip) or get [check.mjs](https://pubbug.org/standard/0.1/check.mjs), [run.mjs](https://pubbug.org/standard/0.1/run.mjs), [conformance.mjs](https://pubbug.org/standard/0.1/conformance.mjs), [example.json](https://pubbug.org/standard/0.1/example.json) and [review.json](https://pubbug.org/standard/0.1/review.json) together. No package installation is needed with Node.js 22 or later.

```sh
node --test conformance.mjs
node run.mjs example.json --review review.json
node run.mjs revised.json --previous example.json
node run.mjs derivative.json --upstream example.json
```

The last two commands take your own revision or derivative. See README.md in the kit for an exercise using simulation.json and derivative.json. Exit 0 means the supplied checks completed without a numerical mismatch. Exit 1 means at least one mismatch. Exit 2 covers malformed records, invalid links and input errors. Inspect the individual results and review flags in every case. The checker does not verify identities, fetch source files, authenticate reviews or assess the quality of prose.

The [MIRA projection](https://pubbug.org/standard/0.1/mira.mjs) maps questions, claims, evidence and source documents into [MIRA](https://github.com/MIRA-science/schema) JSON-LD. It maps declared support, including required premises, to mira:supports. Readers cannot infer necessity from that projection. The original Open Result file retains the numerical recipe, exact dependency semantics, lineage, attribution and revision history. Preserve it alongside the export. No project endorsement is implied.

## How this draft can change

Anyone can propose a counterexample, fixture or competing implementation in the [public repository](https://github.com/dnncha/pubbug/issues). Include the claim a reader might misunderstand, the smallest shareable example and the behavior you expect. Do not send sensitive records. Changes that alter accepted files or the meaning of an existing outcome need a new version, migration guidance and historical fixtures. PubBug maintains this draft. There is no standards body endorsement.

Before calling this stable, seek independent readers and writers, tests across quantitative and qualitative work, a real correction tracked into a later publication and evidence that contributors can use it without specialist help. Test especially whether readers can distinguish a correct calculation from a warranted conclusion. Report failed attempts and unresolved disagreements publicly with permission.

The specification and reference code are available under the [repository MIT license](https://github.com/dnncha/pubbug/blob/main/LICENSE). Source materials retain their own terms.
