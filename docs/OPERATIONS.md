# Operations

Running Lathe day to day: starting it, checking it, backing it up and fixing it. For a first deployment see [DEPLOYING.md](DEPLOYING.md); for every setting see [CONFIGURATION.md](CONFIGURATION.md).

## Start and stop

```bash
npm start                      # node server/index.js
docker compose up -d --build   # container, data on a named volume
```

On start the server prints its version, URL, assistant provider, data file and idea count. Ctrl+C or SIGTERM stops it cleanly: it stops accepting requests, lets in-flight ones finish, waits for the last write, then exits (forced after 8 seconds).

## Health

| Check | Path | Returns |
|---|---|---|
| Liveness | `GET /api/health` | `{ ok, version }`; signed in, also schema version, idea count, open chat sessions and adapters |
| Readiness | `GET /api/ready` | `{ ready: true }`, or 503 before the data file is loaded |

The Docker image's health check polls `/api/ready`.

## Logs

One JSON object per line on stdout:

```json
{"t":"2026-12-03T15:04:05.000Z","lvl":"info","msg":"intake.filed","app":"lathe","sessionId":"…","ticketId":1045,"durationMs":41000,"sized":true}
```

Every request carries `requestId`, which matches the `x-request-id` response header and the id shown in API errors. Messages worth alerting on:

| Message | Meaning |
|---|---|
| `request.failed` (error) | An unexpected server error; includes the stack |
| `adapter.fallback` (warn) | A real model failed and the built-in assistant answered instead |
| `llm.call_failed`, `llm.bad_response` (warn) | Why the model call failed: timeout, rate limit, authentication, refusal, truncation |
| `assist.brief_failed` (warn) | A background triage brief could not be written; the drawer offers to retry |
| `data file invalid, recovered from backup` (warn) | The live file was unreadable and the backup was used |

Funnel events for intake (`intake.started`, `intake.answered`, `intake.filed`, `intake.cancelled`) can be counted for adoption reporting.

## Backup and restore

All state is one file, `data/lathe.json` by default (`DATA_FILE`). Beside it:

| File | What it is |
|---|---|
| `lathe.json.bak` | The previous good write, kept automatically |
| `lathe.json.corrupt-<timestamp>` | A file that failed to load and was moved aside |

**Back up** by copying `lathe.json` while the server runs; every write replaces the file atomically, so a copy is always a complete file.

**Restore** by stopping the server, putting the backup in place as `lathe.json`, and starting again.

The **audit log** inside the file records who changed settings, exported data or reset the workspace (Settings → Audit log, or `GET /api/workspace/audit`).

## Upgrading

Stop, update the code, run `npm install`, start. Data files from older versions are upgraded in place on load (each step adds fields; nothing is removed). Keep a backup from before the upgrade, since an upgraded file can't be read by an older version.

## Resetting the demo

```bash
npm run reset
```

Replaces the data file with fresh demo data; restart the server afterwards. Admins can also do this from Settings → Demo data, which is recorded in the audit log. Both discard every change.

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| "Port 3210 is busy" | Another process has the port. Set `PORT` |
| "… is not valid data and there is no usable backup" | Both the file and its backup are unreadable. Restore a backup, or `npm run reset` |
| 421 "Unexpected host" | The URL's host isn't allowed. Add it to `ALLOWED_HOSTS` |
| 403 "Request blocked" on every write behind a proxy | The origin check sees http while the browser used https. Set `TRUST_PROXY=1` |
| 429 "Too many requests" | A rate limit. Raise `RATE_LIMIT_PER_MINUTE` if it is legitimate traffic |
| Chat says "I lost our conversation" | The server restarted; chat sessions live in memory. The text is put back in the box |
| Triage briefs all say "Built-in rules" with a real provider | Every model call is failing. Check the log for `llm.call_failed` and its reason |
| Page looks stale after an update | Hard refresh; responses are sent with `no-store`, but an open tab keeps its old code |
