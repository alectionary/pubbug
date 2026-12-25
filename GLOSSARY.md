# PubBug

PubBug helps readers check specific claims in research and share evidence.

## Language

**Paper**:
A research work. Its record collects all related **cases** and the paper discussion.

**Case**:
A public question about a specific result, with its source, location and evidence. One **paper** can have several cases with different outcomes.
_Avoid_: Bug, confirmed error

**Check**:
An attempt to answer a **case** or examine a paper. A private check creates no public record.

**Finding**:
An observation from a **check**. It may still have a benign explanation.

**Reproduction**:
A report that a contributor obtained the same result for a particular **case**.

**Challenge**:
Evidence against a particular **case**, such as an alternative calculation or explanation.

**Paper discussion**:
Comments and replies about a **paper**. Only assessments tied to a specific **case** count toward its status.

**Mission reading** is a leased reviewer’s submission after a blind commitment. An omitted lens defaults to Math / Tables for discrepancies. Invalid evidence must be rejected before the lease changes.

**Paper matching** associates a paper with cases through identifiers of primary or companion works. Each case slug appears once.

**Triage preset** is a named filter in the case directory. The cited preset requires at least 100 citations. An explicit triage count, including zero, takes precedence over the primary work’s count.

**Explanation**
The reader’s account of what a **paper** studied, what a **finding** changes and what remains uncertain. A correction can resolve one **case** while other questions remain open.

**Reader feedback**
A response about the clarity of an **explanation** or access to the source. It carries no weight in a **case** decision.

**Review**
A contributor’s account of their own **check**, tied to the relevant **case** and evidence. Publication alone establishes neither agreement nor independence.

**Claim revision**:
The wording and evidence for a **case** at a particular point in its history. A **review** of an earlier revision stays in the record.

**Case discussion**:
Comments on the current **claim revision** and the replies in their threads. A reply can explain a result without counting as a separate assessment.

**Assessment**:
A **reproduction** or **challenge** submitted as a **review** or a top-level comment on a specific **claim revision**. A question or an undecided check leaves the case status unchanged.

**Claim revision** is one version of the question and supporting evidence. Earlier reviews stay with the version their readers saw.

**Resolution** records what happened to the question. A correction, retraction, withdrawal or overturned finding can close a case while readers still disagree.

**Proposed explanation** is a reader’s account of why a result might differ. Other readers can attach supporting evidence or counterevidence to that explanation.

**Downstream dependency** is a later conclusion that relies on a particular result. A reader proposing a dependency links to the later work and explains how it uses the result. A citation alone establishes only that one work mentions another.

**Citation** is a reference from one work to another. A citation may supply background alone.

**Possible study use** is a passage near a reference that describes using data, estimates or another part of the cited study.

**Possible result match** is a possible study use that also matches details of the claim under review. Readers must still check which result the later conclusion relies on.

**Follow-up** is a question raised by a change in a **case**, a shared method or a possible use of the result. A **resolution** on the original case can leave its follow-ups open.

**Reference monitor** is a reader’s private list of identifiers for recurring checks. A saved browser list remains separate until the reader chooses daily checks.

**Applicability** describes whether the source meets the assumptions a check needs. Reproducing a calculation alone cannot establish applicability.

## Open Result

**Result record** means a public or private account of an answer to a research question. It names the claims covered, their evidence, their limits and what would change them.

**Premise** means a claim whose loss would require reconsidering a particular conclusion. A **citation** alone cannot establish that relationship.

**Reassessment** means a fresh decision about a specific conclusion after a **premise** changed. Keeping the conclusion requires an explanation too.

## Patterns and Context Graph

**Work graph** is the normalized bibliographic index linking **papers** to canonical external identifiers for research fields, venues, publishers, funding awards, institutions, and authorships. It provides context and cross-links without altering any **case** verdict.

**Failure mode** describes the recurring structural pattern observed in a **finding** (for example, an impossible metric bound, a base-rate mismatch, a scaled spectral trace, or a software defect), distinct from the detector that surfaced it and from any inference about cause or intent.

**Funding award** links a **paper** to a canonical funding organization and optional grant identifier from Crossref or OpenAlex. Counts reflect what PubBug has inspected, not an error rate across a funder’s portfolio.

**Research field** classifies a **paper** by its OpenAlex domain, field, subfield, and topic so readers and scientists can see which **failure modes** recur within their own discipline.

**Sampling caveat** states the selection boundary of any aggregate view: PubBug’s ledger covers open-access records and targeted checks, so counts cannot be read as prevalence across science or as rankings of researchers, institutions, or funders.
