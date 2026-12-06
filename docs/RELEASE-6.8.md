# STAR STUDIO 6.8 Reliability Edition

## Findings and confidence

Inspected repository baseline `0f24072` (6.7). The production `/api/status` endpoint was reachable and reported its existing configuration booleans. No production Redis commands, administrator changes, QStash publications, or OpenAI image requests were issued during this work.

The confirmed reliability defect is that successful admission was treated as sufficient even though durable execution was not verified: `kick()` reduced every non-2xx response to `false`, discarded the message ID/status, and swallowed transport failures; the UI's “Configured” badge checked only three nonempty variables. The 26 simulated QA checks directly exercised Redis scripts and never published, authenticated or delivered a worker message. Therefore their success could not establish that the production execution path worked. No watchdog provisioning/configuration existed in the repository; whether an external schedule was active is unknown.

Other confirmed gaps: hard-coded global QStash origin, unvalidated application origin, no delivery failure callback, no worker receipt/completion telemetry, and no explicit distinction between a crashed pre-paid claim and an uncertain submitted request. The combined `/api/transform?action=worker` route also shared guest request processing and duration configuration; dedicated paths remove that coupling.

The exact production failure (for example invalid publishing credentials, regional endpoint mismatch, 403 authentication, deployment protection, wrong destination, or execution timeout) cannot be proven without QStash/Vercel delivery evidence. No such logs were available. It would be incorrect to assert that the old query-string URL itself necessarily failed. The new probes are intended to establish the live cause safely after deployment.

## Changes

- `api/worker.js`, `api/dispatch.js`: dedicated POST endpoints, exact raw-body QStash signature verification with current/next rotation keys and configured public URL binding. Native Node request streams are read before touching any parsed `req.body` getter. The old action routes retain authenticated watchdog compatibility.
- `api/delivery.js`: signature-verified failure callback; stores only allowlisted status and `sourceMessageId`, never source/response headers, raw bodies, selfie data or tokens.
- `lib/delivery.js`: origin validation; configurable approved regional QStash origin; explicit POST publishing; message-ID validation; stable wake IDs and deduplication; publish errors; replay suppression; optional Vercel protection-bypass headers; one-hour no-cost probes; bounded seven-day delivery/job history.
- `api/transform.js`: worker integration; atomic pre-paid boundary; lease-owner, expiry, pause and revision checks; safe pre-paid-only recovery; conservative handling of legacy processing records; history linking wake IDs to request IDs; serialized dispatch bursts; administrator diagnostics operations.
- `index.html`: 6.8 Reliability Edition label and additive administrator controls for diagnostic round trips, publish status, worker/watchdog heartbeat, completion, and recent job/delivery history. Existing guest camera, fixed three-second timer, upload, group selfies, eight character tiles, shared QR, device assistance, private recovery, gallery, souvenir and sharing code retained.
- `vercel.json`: explicit 120-second worker, 60-second dispatch, 30-second callback budgets; existing transform budget retained. No incompatible per-minute Vercel Hobby cron added.
- `.env.example`, `scripts/configure-watchdog.js`, deployment guide: repeatable QStash schedule provisioning with stable ID, dry-run by default. Never invoked against production during tests.
- Tests, CI and lockfile added. Sharp updated to 0.35.6 because the previously resolved 0.34.5 had high-severity image-decoder advisories; normalization/private JPEG recovery passed against the updated dependency. Production dependency audit has zero known vulnerabilities at verification time.

## Recovery semantics

Existing `minion-me:`, `q66` queue/job/current/duplicate keys, `q67` device/audit keys, cookies and accounting counters remain unchanged. New delivery metadata uses `minion-me:q68:*`. No migration, deletion, counter reset or namespace replacement is required.

A 6.8 worker writes `workerVersion` at claim and `paidStarted` atomically before calling OpenAI. The watchdog may requeue an expired 6.8 claim only if there is no paid marker, its original input is still present and its original queue deadline has not passed. The previous owner then cannot cross the paid boundary. This does not increment another admission attempt or reset any accounting.

Anything after `paidStarted`, including a transport timeout or ambiguous Redis finalization failure, is never automatically retried as an image request. Legacy processing records cannot prove non-submission and are not requeued. They are terminalized after lease expiry under existing failure accounting. Same-image duplicate suppression is retained for uncertain outcomes until its existing expiration. A lost result cannot always be recovered; “exactly once billing” across Redis and an external provider is not promised.

Ordinary still-queued jobs can be awakened by dispatch without re-admission. Expired queued inputs cannot be resurrected. The existing administrator reset/grant operations remain available but are not invoked by recovery. Existing 400 daily/event attempts, lifetime limit, 2-success default, 4-attempt default, 200 outstanding cap and 20 worker cap are retained.

Diagnostic probes are a separate message kind handled before claim/reconcile/dispatch. Even with real guests waiting, probes do not change their queue, budgets or cookies, and cannot reach OpenAI. They use QStash messages and Redis metadata, so “zero OpenAI cost” does not mean all providers are free.

## Verification performed

On Node **22.23.5** with real disposable **Redis 7.2.7**, private Unix sockets, persistence disabled and outbound network intercepted:

- All server files and frontend inline scripts passed syntax checks; configuration parsed successfully.
- 13 unit tests passed: configuration, regional URL validation, exact-byte signatures, rotation, expired/altered/wrong-URL signatures, lazy parsed-body avoidance, bearer compatibility, publish errors/timeouts, response validation, probe isolation and duplicate wake suppression.
- 10 integration tests passed. These include the existing **26/26** simulated QA assertions with **200 admitted requests and 20 concurrent claims**.
- A second load test drained **200 guest jobs through signed native HTTP worker endpoints in batches of 20**, then replayed each batch. There were exactly 200 mocked provider requests and no duplicates.
- Tested real Lua leases/recovery, stale owners, emergency stop at paid boundary, simulated provider timeout, publish failure followed by dispatch recovery, failure-callback redaction, native guest admission, cookie-bound private status and image recovery.
- Browser smoke test: administrator login and both diagnostic receipts displayed correctly using an isolated local Redis and simulated QStash delivery. All external image calls were blocked.
- Dependency audit: zero reported production vulnerabilities. `git diff --check` passed.

**No paid OpenAI request was made. No production Redis data was changed.** These tests prove application contracts, not hosted QStash connectivity, Vercel protection settings or real model latency. Actual mobile cameras/sharing and a hosted paid creation were not retested. Live delivery must pass the deployment gate below before reopening the booth.
