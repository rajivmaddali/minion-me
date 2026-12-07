# STAR STUDIO 6.9 - Direct mode (no QStash)

## What changed
- `EXECUTION_MODE` (default `direct`). In direct mode admission records the job in Redis exactly as before,
  returns 202, then runs the existing worker inside the same function with `waitUntil` (`@vercel/functions`).
  A guest closing the browser does not cancel the job.
- A background run claims up to 6 jobs in sequence and starts no new job after `DIRECT_BUDGET_MS`
  (default 120 s). `api/transform.js` `maxDuration` is 300 s (Hobby maximum with fluid compute).
- Guest status polls (and admin "Wake queue workers") reconcile expired claims and start workers for
  queued jobs, throttled to once per 5 s. This replaces the QStash watchdog schedule.
- Concurrency stays bounded by the event slot cap (1-20) via the existing atomic claim script.
- No change to Redis keys, counters, credits, device cookies or the paid-boundary rule.

## Unchanged safety rules
A job past the paid marker is never re-submitted. If Vercel stops a function mid-request the image is lost
and the job is reported failed after its lease expires; no automatic repeat of a paid call.

## Roll back
Set `EXECUTION_MODE=qstash` in Vercel and redeploy (needs valid QSTASH_* values), or revert the merge.

## Not verified
`waitUntil` behaviour on the hosted platform, real OpenAI latency and provider rate limits at 10-20
parallel image requests. Start with a slot cap of 8-10 and raise it after a live test.

## Event-day watchdog

- `GET /api/health` is public and read-only: Redis latency, queue depth, oldest waiting job, expired leases, paused flag, `status` of `ok`, `degraded` or `down`.
- `GET /api/health?heal=1` with `Authorization: Bearer $WATCHDOG_TOKEN` also runs the dispatcher. That requeues unpaid work, expires stale work and restarts workers. It never unpauses the event, never retries a job past the paid boundary, and never calls OpenAI.
- `.github/workflows/watchdog.yml` checks every 5 minutes. A failed run emails the repo owner. For the event, run it manually with `hours=5` to check every 30 seconds.
- Setup: add `WATCHDOG_TOKEN` in Vercel env and as a GitHub Actions secret (same value, 16+ chars). Optional repo variable `WATCHDOG_URL`.
- It cannot fix a Vercel, Upstash or OpenAI outage. For a bad deploy, use Vercel's Instant Rollback.
