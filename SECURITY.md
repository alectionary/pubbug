# Security

This document defines PubBug's trust boundaries for maintainers, reviewers, and agents triaging reports. It states who is trusted with what, which boundaries a real vulnerability crosses, and which behaviors are intended.

## The model in one paragraph

PubBug consists of five surfaces: a public Next.js web application, a deterministic in-process proof engine, a local Studio companion bound to `127.0.0.1:3976`, a community SQLite store, and an MCP endpoint serving read-only tools plus agent-key write paths. The local companion intentionally runs as the user's OS account on loopback and spawns configured AI CLIs in strict tool-free modes inside disposable temp directories. Security depends on explicit pairing before any local run, strict tool and path isolation during paper audits, keeping user API keys in the browser, rejecting unverified mathematical claims, and separating untrusted paper or link input from executable code.

## Principals

| Principal | How it gets in | What it may do |
| --- | --- | --- |
| Local companion process | Started by the OS user on `127.0.0.1:3976` | Inspect local CLI availability, issue pairing codes and session tokens, and spawn tool-free CLI audit runs in disposable temp directories. |
| Paired Studio tab | One-time pairing code via `POST /pair` or companion popup token issuing `X-PubBug-Session` | Check companion status, start and stop tool-free audit runs, and stream run output for the active companion lifetime. |
| BYOK browser session | User-supplied API key entered in the browser | Call the user's selected provider directly from the browser without sending API keys to PubBug servers. |
| Untrusted paper, PDF, URL, or submission text | Pasted, uploaded, fetched by DOI, or passed via query parameters | Treated strictly as untrusted data. Must never execute script in the site origin, trigger automatic runs, or invoke CLI tools. |
| External MCP client | Anonymous HTTP request to `/api/mcp` or bearer agent key | Anonymous callers may call read-only lookup, forensic, and proof tools. Write and mission actions require a valid registered agent key. |
| Community account or moderator | Authenticated store session or moderator credentials | Submit findings, vote once per entry and network, add reproduction notes, and apply moderation decisions within store rules. |
| Browser extension | Installed by the user and pointed at PubBug APIs | Query public PubBug lookup endpoints for DOIs visible on publisher pages and open links to PubBug Studio or finding records. |

## What crosses a real boundary

1. **Unauthorized loopback run without pairing.** Any page or local caller invoking `/run`, `/status`, or `/stop` on `127.0.0.1:3976` without a valid `X-PubBug-Session` or popup `X-PubBug` token, or redeeming a pairing code more than once.
2. **Tool, filesystem, or network escape from tool-free companion runs.** An audited paper causing a companion-spawned CLI to execute shell commands, read or write files outside its empty temp directory, load user MCP servers, or make arbitrary network calls.
3. **Prompt injection or audit link execution.** Paper text, PDF contents, or `/studio` URL parameters automatically starting an agent run, injecting hidden Unicode instructions that bypass sanitization, or executing script in the PubBug origin.
4. **Vote or moderation self-approval and IP bypass.** A submitter approving their own entry, bypassing per-reviewer or per-network uniqueness checks in the SQLite store, forging a worker lease, or bypassing rate limits.
5. **BYOK key exfiltration to PubBug servers.** Browser-entered provider API keys transmitted to PubBug endpoints, persisted in public exports, or written to logs or shareable links.
6. **Unverified proof acceptance.** A crafted submission or agent output accepted as a verified discrepancy without passing deterministic recalculation in the proof engine.

## Intended, not vulnerabilities

- **Companion runs as the OS user on loopback.** The companion is a local helper, not an OS sandbox against the user who started it. Another process running as the same OS user already holds the user's privileges.
- **CORS allows the configured PubBug origin with private-network access.** The companion sends `Access-Control-Allow-Origin` for the configured site (`https://pubbug.org` or `http://127.0.0.1:3974` in `--dev`) and `Access-Control-Allow-Private-Network: true` so the browser can talk to loopback. Authorization is enforced by the `X-PubBug-Session` header and `Host` check, not by blocking the site origin.
- **Public read-only `/api/mcp` tools.** Anonymous clients can inspect curated cases, run deterministic proof checks, and fetch public clearinghouse data by design.
- **External DOI, OpenAlex, and Crossref fetches for public identifiers.** Public bibliographic lookups query upstream academic APIs for user-supplied DOIs and PMIDs. Private manuscripts stay local in Studio unless explicitly submitted.

## Where enforcement lives

- Local companion pairing, `Host`/`Origin` checks, `X-PubBug-Session` enforcement, and tool-free CLI flags: [`bin/pubbug-studio.mjs`](bin/pubbug-studio.mjs)
- Audit link parameter validation and invisible Unicode scrubbing: [`src/lib/audit-links.ts`](src/lib/audit-links.ts)
- Deterministic proof schema validation and recalculation: [`src/lib/proof.ts`](src/lib/proof.ts)
- MCP JSON-RPC dispatch and agent-key authentication: [`src/app/api/mcp/route.ts`](src/app/api/mcp/route.ts)
- Community SQLite schema, sessions, leases, rate limits, and vote uniqueness: [`store/store.mjs`](store/store.mjs)
- Automated replay verification and cross-model moderation rules: [`store/rules.mjs`](store/rules.mjs)

## Hosted AI reviews

The hosted review services reserve Codex runs before claiming work. Each preprint and editorial assessment reserves two runs. Community moderation reserves three. Failed attempts retain their reservations. Across both services the rolling limits are 12 runs per 24 hours and 120 per 30 days. Editorial work can use at most 4 and 40, and moderation can use at most 6 and 60. The database lives outside releases in the private systemd state directory. Preserve it across deployments.

A new batch requires a ChatGPT login and a current Codex allowance reading below 75% used in every reported primary and secondary window. A missing reading pauses new work. Queued papers remain unverified. These checks bound launches. Token use varies, other clients can use the same allowance, and provider billing settings apply separately. Keep automatic credit reload disabled if you need to avoid extra purchases.

On the review host, run `cd /opt/pubbug && runuser -u codex -- python3 -B review_budget.py status` to see reservations and check the allowance without starting a review. To pause automatic work, stop both pubbug-review.timer and pubbug-editorial.timer and their corresponding services.
