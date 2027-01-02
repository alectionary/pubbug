# Atlas web releases

Run `fleet ship pubbug`. The build runs on Agent37 and ships a fresh standalone directory to Atlas. The host keeps one serving process between deployments. Never restart the serving process to install a build.

## Routing

The two instances of `pubbug-web@.service` listen on 127.0.0.1 ports 3279 and 3280. Each has a separate cache. Under `/opt/pubbug-web`, `active` points to one of `slots/3279` and `slots/3280`. Each slot has a release symlink, a Caddy upstream directive and a copy of its own static assets. The next release also serves the preceding build's chunks for readers who still have an older page open.

`current` always points to `active/release` for intake and editorial reads. Caddy imports `active/upstream.caddy` for pubbug.org and the local editorial listener on 127.0.0.1 port 3278. The loopback version response includes the selected port in `X-PubBug-Port`. The former single-process unit is retired.

## Checks and recovery

Compare `readlink -f /opt/pubbug-web/active`, `cat /opt/pubbug-web/current/revision`, `curl -fsSi http://127.0.0.1:3278/api/version` and `curl -fsS https://pubbug.org/api/version`. The serving unit should be enabled and active. Check its journal with `journalctl -u pubbug-web@PORT`, replacing PORT with the selected port.

The activator holds the same lock as release retention. It checks the standby version, homepage and community response before switching. On failure it restores the prior pointer and checks the routed revision before retiring the candidate. If rollback verification fails, both processes stay available. Resolve the routing discrepancy before stopping either one. Validate the Caddyfile and run Atlas's HTTPS bind check before any manual reload.

To restore a prior revision, make a fresh copy of the retained build under `/opt/pubbug-web` with its exact 40-character revision followed by a dot and eight random alphanumerics. Keep it root-owned with mode 0755. Run `python3 scripts/activate-atlas.py REVISION ABSOLUTE_COPY_PATH` as root on Atlas. The active release is never a valid candidate.

Run `python3 scripts/test-activate-atlas.py` on Linux to exercise promotion, bad revisions, incomplete community responses, config rejection, reload errors and failed post-switch verification without contacting Atlas.

## Public delivery

Caddy serves immutable Next assets from the active release, including the previous release’s chunks. The loopback service on 3281 prepares compressed copies of three public GETs, the bare homepage, the paper directory and the unfiltered audit directory. It only requests fixed paths with an anonymous origin request. Search queries, account requests, RSC navigations and discussion writes stay on the normal route. All personal ranking happens in the browser.

On Atlas, install the tracked `ops/pubbug-front.mjs` as `/opt/pubbug-web/pubbug-front.mjs` and `ops/pubbug-front.service` under `/etc/systemd/system`. Run `systemctl daemon-reload` and `systemctl enable --now pubbug-front`. After changing the script restart only `pubbug-front`. Confirm the snapshot release matches the active revision on all three paths before installing `ops/pubbug-web.caddy` under `/etc/caddy/sites`. Run the HTTPS bind check and Caddy validation before reloading. The existing release switch invalidates snapshots by revision. The audit directory uses only release data and stays warm for the whole revision. Caddy serves the precompressed search catalogue from the build output at /report-index, keyed by revision in the browser. For the other two paths, refresh starts after 15 seconds and the service stops serving a snapshot at 60 seconds. If the service is down or returns 503, Caddy falls back to the active app. To bypass it, stop `pubbug-front`. Verify the page, assets and directory as well as the version.

The main app splits its 12 concurrent upstream connections between two Caddy transports. Recognised crawlers making GET or HEAD requests for papers, citations, dependencies, previews and screening use three connections. Other dynamic requests use nine. Both serve the same content. The snapshot service and its fallback each retain their separate 12-connection limit. The loopback release check has its own path.

The staging directory stays under a private parent. Before transfer the ship script makes each artifact readable by the web service and each directory traversable. The activator rejects unreadable candidates before switching slots. The app unit reserves space above the V8 heap for native allocations and model data. Install unit changes and run `systemctl daemon-reload` before a slot switch. They take effect as the standby starts. Check `MemoryCurrent`, `MemorySwapCurrent`, `NRestarts` and the journal after traffic reaches the new slot.

Automated GET and HEAD requests to /dependencies with an id share three initial requests and one additional request every five seconds. Caddy asks the loopback front service for admission before rendering. Excess requests receive 429 and Retry-After. Browsers, the worked example, paper pages and APIs bypass this check. Install the front script before loading the Caddy rule. To roll back, remove the forward_auth directive before reverting the front service.
