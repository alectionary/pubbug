# PubBug Distributed Colab Compute Pool: Domain-Driven Design & Formal Statechart

## 1. Strategic Context Map

PubBug operates four bounded contexts inside `store.pubbug.org` and the Next.js workbench:

1. **Scientific Record & Peer Review** (`entries`, `votes`, `assessments`, `reproductions`, `data/cases.json`, `data/checks.json`).
2. **Forensic Workbench** (`Studio`, `Forensic Lab`, `src/lib/forensics/*`, `bin/pubbug.mjs`, remote MCP).
3. **Product Ideas & Roadmap** (`ideas`, `idea_votes`, `idea_comments`, `/ideas`, `/api/ideas`).
4. **Distributed Compute Pool** (`compute_campaigns`, `compute_shards`, `compute_nodes`, `compute_attempts`, `compute_leads`, `src/lib/domain/compute.ts`, `/compute`, `/api/compute/*`).

### Anti-Corruption Boundary

- **Never writes to the public scientific ledger**: Volunteer Google Colab runtimes run deterministic detectors over public open-access literature (Europe PMC, Crossref, OpenAlex, PMC Open Access S3) and emit strictly `epistemic_status = "unverified_lead"` rows into `compute_leads`. Pool workers never write to `entries`, `votes`, `assessments`, or published `InvestigationCase` pages.
- **Zero Google Credential Custody**: Google Colab compute units are non-transferable across Google accounts. Instead of asking donors for Google OAuth tokens, passwords, or billing access, donors mint a revocable per-node PubBug bearer token (`pb_wk_...`, stored only as SHA-256 `token_hash`) and run an open, auditable Python worker directly inside their own Google Colab notebook or `colab-job` session.
- **Byzantine / Untrusted Volunteer Protection**: Untrusted community Colab nodes cannot unilaterally finalize findings or farm false-positive credits. Shards default to `requiredQuorum = 2` distinct workers matching on canonical `resultDigest`, protected by monotonic fencing tokens (`leaseEpoch` + `leaseToken`) and outcome-neutral credit accounting (credits measure verified shards and papers screened, never raw flag counts).

---

## 2. Ubiquitous Language

| Term | DDD Kind | Definition |
| --- | --- | --- |
| **ScanCampaign** | Aggregate Root | Named large-scale open-access forensic sweep (`figures-s3`, `statcheck-grim`, `supplement-prng`, `spectra-gpu`) with `requiredQuorum`, `leaseTtlMs`, `maxAttempts`, and shard batch progress. |
| **ScanShard** | Aggregate Root | Bounded slice of public DOIs/PMCIDs with lifecycle state, monotonic fencing epoch (`leaseEpoch`), active `leaseOwner`, and `verifiedDigest`. |
| **ComputeNode** | Aggregate Root | Donor Google Colab (Free/Pro/Pro+/Gemini Ultra) or local GPU/CPU runtime identified by `id` (`node_...`), authenticated via SHA-256-hashed `pb_wk_...` token, bounded by donor-chosen `maxConcurrency`, `budgetCapShards`, and `budgetCapMinutes`. |
| **ShardLease** | Value Object | Time-bounded exclusive claim `(shardId, nodeId, leaseToken, leaseEpoch, expiresAt)`. Stale epochs are rejected with HTTP `409`. |
| **ShardAttempt** | Entity | Immutable record of one worker's execution of a shard (`UNIQUE(shard_id, node_id)`), enforcing that no single worker can self-corroborate a multi-worker quorum. |
| **CandidateLead** | Entity | Probabilistic finding emitted by a shard attempt with `epistemic_status = "unverified_lead"` and `quorumStatus` (`single_worker` \| `quorum_verified` \| `disputed`). |
| **PoolOverview** | Read Model | Live aggregate projection of online Colab nodes, effective concurrent GPU/CPU slots, throughput speedup multiplier vs. 1 baseline worker, campaign progress, and outcome-neutral donor leaderboard. |

---

## 3. Formal Statecharts (`$statechart`)

Verified against the formal TLA+ specification in [docs/formal/ComputePool.tla](formal/ComputePool.tla) and [docs/formal/ComputePool.cfg](formal/ComputePool.cfg).

### 3.1 ComputeNode (Donor Colab Runtime) Lifecycle

```mermaid
stateDiagram-v2
    [*] --> registered : Mint worker token on /compute
    registered --> online : First heartbeat from Colab
    online --> online : Heartbeat / lease renewal
    online --> draining : Donor clicks Drain or hits cap
    draining --> online : Donor clicks Resume
    online --> offline : Heartbeat TTL expires (leases released)
    draining --> offline : In-flight shards finish / disconnect
    offline --> online : Colab reconnects and heartbeats
    registered --> revoked : Donor or admin revokes token
    online --> revoked : Revoke (immediate lease release)
    draining --> revoked : Revoke (immediate lease release)
    offline --> revoked : Revoke permanently
    revoked --> [*]
```

### 3.2 ScanShard (Distributed Forensic Work Unit) Lifecycle

```mermaid
stateDiagram-v2
    [*] --> pending : Enqueued in ScanCampaign
    pending --> leased : ClaimShard (epoch++)
    leased --> awaiting_verification : SubmitSuccess (count < requiredQuorum)
    leased --> verified : SubmitSuccess (distinct digest matches >= requiredQuorum)
    leased --> disputed : SubmitSuccess (conflicting digest, attempts < maxAttempts)
    leased --> pending : LeaseTimeout / SubmitFailure / NodeOffline (0 prior submissions)
    leased --> awaiting_verification : LeaseTimeout / NodeOffline (prior agreeing submission)
    leased --> disputed : LeaseTimeout / NodeOffline (prior conflicting submissions)
    leased --> exhausted : LeaseTimeout / SubmitFailure (attempts >= maxAttempts)
    awaiting_verification --> leased : Distinct worker ClaimShard (epoch++)
    disputed --> leased : Distinct 3rd worker tie-breaker ClaimShard (epoch++)
    pending --> cancelled : Campaign cancelled
    leased --> cancelled : Campaign cancelled
    awaiting_verification --> cancelled : Campaign cancelled
    disputed --> cancelled : Campaign cancelled
    verified --> [*]
    exhausted --> [*]
    cancelled --> [*]
```

---

## 4. Safety Invariants (TLA+ Verified)

| Invariant | Guarantee | Enforcement Layer |
| --- | --- | --- |
| `SingleActiveOwnerPerShard` | Every `leased` shard has exactly one owner; non-leased shards have `NoOwner`. | SQLite `BEGIN IMMEDIATE` transaction in `store/store.mjs`. |
| `ActiveOwnerIsEligible` | Lease holder is `online` or `draining` and holds `workerEpoch == shardEpoch`. | Fencing check on `compute_node_heartbeat` and `compute_shard_submit` (HTTP `409` on mismatch). |
| `RevokedOrOfflineHoldsNoLease` | Offline or revoked nodes hold zero active leases; revoking immediately releases leases and bumps `leaseEpoch`. | Atomic `releaseWorkerLeases` helper in `store/store.mjs`. |
| `CapacityBound` | Active leases per node never exceed `maxConcurrency` (`1..4`). | Checked atomically inside `compute_shard_claim`. |
| `DistinctWorkerQuorum` | A `verified` shard has at least `requiredQuorum` distinct workers agreeing on `resultDigest`. | `UNIQUE(shard_id, node_id)` on `compute_attempts` + `evaluateQuorumTransition`. |
| `NoDuplicateWorkerSubmission` | No worker can submit twice on the same shard. | `UNIQUE(shard_id, node_id)` + `NOT EXISTS` filter during claim. |
| `NoCrossContextWrite` | Compute pool actions never mutate `entries` or published `InvestigationCase` records. | Isolated `compute_*` tables; zero SQL writes to scientific ledger tables. |

### TLC Model-Checking Evidence

- **Command**: `java -XX:+UseParallelGC -cp tla2tools.jar tlc2.TLC -workers auto -config docs/formal/ComputePool.cfg docs/formal/ComputePool.tla`
- **Model parameters**: `Workers = {"w1", "w2", "w3"}`, `Shards = {"s1"}`, `Digests = {"d1", "d2"}`, `MaxEpoch = 4`, `MaxAttempts = 3`, `MaxInFlight = 1`, `RequiredQuorum = 2`.
- **Result**: `Model checking completed. No error has been found.`
  - `1,592,997` states generated, `148,132` distinct reachable states verified, `0` states left on queue, complete state graph depth `15` (finished in `12s` on TLC2 v2.19).
  - All 7 safety invariants (`TypeOK`, `SingleActiveOwnerPerShard`, `ActiveOwnerIsEligible`, `RevokedOrOfflineHoldsNoLease`, `CapacityBound`, `DistinctWorkerQuorum`, `NoDuplicateWorkerSubmission`, `NoCrossContextWrite`) held across every reachable state.
  - **Negative control (mutation proof)**: Removing `w \notin SubmittersOf(s)` from `ClaimShard` caused TLC to produce a 6-state counterexample trace in `<1s` (`w1` submitting twice on `s1`, violating `Safety` / `NoDuplicateWorkerSubmission`).

---

## 5. Architecture Decision Record (ADR-002)

- **Decision**: Coordinate volunteer Google Colab compute via an HTTP pull-lease scheduler (`store/store.mjs` SQLite WAL tables + `/api/compute/*` + self-contained Python worker `public/colab/pubbug_colab_worker.py` + dynamic `.ipynb` generator `/api/compute/notebook`).
- **Alternatives Considered**:
  1. *Collect donor Google OAuth / Colab cookies*: Rejected — violates Google ToS, creates catastrophic credential custody risk, and breaks trust with academic donors.
  2. *Push jobs over WebSockets / ngrok tunnels into Colab*: Rejected — Colab VMs sit behind ephemeral NATs and drop connections on idle; HTTP pull + monotonic fencing leases survive disconnects natively.
  3. *Separate RabbitMQ / Redis / Postgres cluster*: Rejected — `store.pubbug.org` already serves WAL-mode SQLite with sub-millisecond `BEGIN IMMEDIATE` transactions and automated deployment via `scripts/deploy-store.sh`.
- **Consequences**: Donors connect any Google Colab notebook (Free T4, Pro L4, Pro+/Gemini Ultra A100) in under 60 seconds with zero new infrastructure, full horizontal concurrency scaling, automatic failover on disconnect, and formally verified quorum safety.
