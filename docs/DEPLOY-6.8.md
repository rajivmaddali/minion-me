# Deploy STAR STUDIO 6.8 Reliability Edition

## 1. Review and prepare

Merge the reliability PR only after its checks pass. Do not reset Redis, change namespaces, import old events or reset lifetime counts. Retain the existing production event ID, cookie-signing secret, Redis database, guard settings and administrator values.

Before promoting, pause generation using the existing operator controls during a quiet window and allow already submitted work to finish. This is an operator deployment step, not something the agent ran. Do not point a preview deployment at production Redis: use an isolated database and no real OpenAI key for staging. Preview `APP_BASE_URL` must be that deployment's reachable HTTPS origin, not production.

## 2. Vercel settings and environment

Use Node 22 and Fluid Compute. Framework preset remains the existing static HTML plus Node functions configuration. Do not introduce a Next.js build command. `npm ci` installs locked dependencies. `vercel.json` specifies function budgets.

Set in **Production**, then redeploy:

| Setting | Value/action |
| --- | --- |
| `APP_BASE_URL` | `https://minion-me.vercel.app` — origin only, no path/query/hash/credentials. Use the final canonical hostname without redirects. |
| `QSTASH_URL` | The QStash API origin for your token's region; default `https://qstash.upstash.io`. A regional example is `https://qstash-eu-central-1.upstash.io`. Copy the actual region from your console. |
| `QSTASH_TOKEN` | Publishing token for that QStash account/region. |
| `QSTASH_CURRENT_SIGNING_KEY` | Current receiving-signature key from the same account/region. |
| `QSTASH_NEXT_SIGNING_KEY` | Next rotation key from that same account/region. |
| `WORKER_SECRET` | Preserve existing secret for compatibility with legacy watchdog action URLs. New dedicated routes require signed delivery. |
| `VERCEL_AUTOMATION_BYPASS_SECRET` | Optional: project protection-bypass secret if protection applies. Sent only in delivery headers, including the failure callback. Never put it in URLs. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Preserve existing production database and token. |
| `OPENAI_API_KEY`, `IMAGE_MODEL` | Preserve existing approved key/model. No real key needed for connectivity probes. Default model remains `gpt-image-2`; quality remains `medium`. |
| `BOOTH_ENABLED`, `MAX_GENERATIONS` | Preserve event policy and lifetime ceiling. Do not reset or lower accounting to enable work. |
| `ADMIN_ACCESS_CODE`, `PUBLIC_EVENT_ID` | Preserve existing values; default event remains `hollyawards`. |
| `DEVICE_SIGNING_SECRET` | Preserve exactly. If not previously set, existing cookies use the OpenAI-key fallback; do not introduce a different value during this release. |

No credentials should be placed in Git, screenshots, issues or PR comments. `.env.example` contains names only. Changing environment settings requires a fresh deployment.

## 3. Deploy and verify without generating images

1. Deploy frontend and backend from the same 6.8 commit. Confirm the administrator page shows 6.8.
2. Leave guest generation paused while testing. Open administrator diagnostics and confirm settings are ready and the destination is the production hostname.
3. Click **Test delivery · zero OpenAI cost**. Then click **Refresh delivery diagnostics** after a few seconds.
4. Require **both** a worker probe receipt and a dispatch probe receipt for the latest probe ID. A publish acceptance/message ID alone is insufficient. These probes do not wake queued image jobs.
5. If publishing fails, inspect its safe HTTP status/code. A 401/403 publish response indicates publishing authentication/account configuration, not worker authorization. Check regional URL/token. A transport timeout means publish acceptance is uncertain; another probe is safe.
6. If accepted but no receipt appears, inspect the recorded message ID in QStash logs/DLQ and Vercel logs for `/api/worker`, `/api/dispatch`, and `/api/delivery`. Check final destination, redirects, deployment protection, WAF challenges and signature key pairing. Dedicated endpoints intentionally reject unsigned POSTs; an unauthenticated browser/curl 403 is not a failed diagnostic.
7. Failure callbacks record the source message ID and HTTP status when delivery retries exhaust. If Vercel protection blocks the callback too, provider logs remain necessary. No dashboard can report a request that never reaches any application endpoint unless the provider delivers a callback.

## 4. Configure the independent watchdog

After probes pass, provision the watchdog from a trusted local shell with required environment injected securely. `node --env-file=.env.local` is supported on Node 22; do not commit that file. First dry-run:

```sh
node --env-file=.env.local scripts/configure-watchdog.js
```

Then apply intentionally:

```sh
node --env-file=.env.local scripts/configure-watchdog.js --apply
```

This creates or updates stable QStash schedule ID `star-studio-68-<PUBLIC_EVENT_ID>` with cron `* * * * *`, POST destination `https://minion-me.vercel.app/api/dispatch`, JSON `{"version":"6.8","kind":"work"}`, and failure callback `/api/delivery`. The script never prints tokens. Rerunning updates the same schedule instead of adding another. Do not add a fixed `wakeId` to the recurring body: each tick must be allowed to dispatch. Schedule delivery is signed by QStash automatically.

Keep generation paused until a real **watchdog heartbeat** appears. A dispatch probe proves route connectivity but does not prove the recurring schedule exists. If an old watchdog exists, inspect it and pause the obsolete schedule only after the new schedule is verified. The old bearer-authenticated `/api/transform?action=dispatch` route remains compatible during transition.

A minute-by-minute schedule generates 1,440 messages/day even when idle. Run it for the event window and pause it in QStash afterward, or use a plan whose allowance covers it plus worker messages/retries/callbacks. Pausing guest generation does not automatically pause a provider schedule.

## 5. Resume safely

With both probes and a scheduled watchdog heartbeat verified, resume using the existing operator control. **Wake queue workers** runs safe reconciliation then publishes available worker slots. It does not resubmit uncertain paid jobs. It WILL resume legitimate queued paid work when the booth is enabled, so do not use it as a free diagnostic.

Inspect history for `admitted → published → delivery_received → claimed → paid_started → job_finished`. Wake IDs correlate worker delivery and job events. Confirm workers complete and backlog falls. A real end-to-end image test requires explicit approval and consumes the existing budgets; none was performed for this PR.

Do not requeue old processing/failed jobs manually, delete markers, clear duplicate keys, or replay old paid requests from Redis. For an uncertain request, inspect its state/history/provider logs and use the existing deliberate guest-assistance workflow if appropriate; lifetime accounting must remain intact.

## Hobby and provider capacity

- Vercel currently documents a 300-second Hobby function maximum. The 120-second worker is within that maximum; use Fluid Compute and verify the deployed function setting. The 75-second paid HTTP timeout and 180-second Redis claim lease remain unchanged. Requests taking longer than the paid timeout are uncertain and not retried. [Vercel limits](https://vercel.com/docs/functions/limitations)
- Hobby cron is limited to once daily with imprecise timing, so it cannot be the minute-level watchdog. This release uses a QStash schedule, not Vercel cron. [Cron limits](https://vercel.com/docs/cron-jobs/usage-and-pricing)
- The application permits up to 20 workers atomically. QStash's current free plan lists parallelism 10 and 1,000 messages/day, so it does not provide the desired 20 simultaneous deliveries or an all-day one-minute watchdog budget. Use an account plan/allowance suitable for the event; the code does not purchase or upgrade services. QStash can queue deliveries below the application's cap. [QStash capacity](https://upstash.com/pricing/qstash)
- 200 queued maximum-size images can require roughly 139 MB of base64 input alone, before results and metadata. Size Redis storage/bandwidth/command quotas for that working set and the event traffic. A successful simulated load test is not a cloud capacity guarantee.
- Diagnostic probes, retries, callbacks and idle dispatches consume provider operations, even though they never incur OpenAI image cost.

## Rollback

Pause generation, stop the new watchdog schedule and allow active work to finish before an application rollback. Preserve all Redis data. Rolling code back to 6.7 removes the new paid marker/recovery protections and observability; do not combine 6.7 workers with manual queue rewrites. Prefer fixing configuration or forwarding a small corrective patch to 6.8. Never restore an old Redis snapshot over lifetime accounting.

## Local verification

```sh
npm ci
npm run check
npm test
npm run test:integration
npm audit --omit=dev --audit-level=high
```

Integration tests require `redis-server` on PATH (or `REDIS_SERVER=/absolute/path/to/redis-server`). They launch a disposable Unix-socket-only Redis process with persistence disabled, replace all application environment settings, block outbound provider network calls and remove only their own temporary directory afterward. No production connection string is used.
