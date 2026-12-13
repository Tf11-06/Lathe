# API reference

JSON over HTTP on `http://127.0.0.1:3210`. All writes need the header `x-requested-with: lathe` (CSRF check) and a signed-in session cookie from `POST /api/auth/login`.

Errors always look like:

```json
{ "error": { "code": "VERSION_CONFLICT", "message": "…", "hint": "", "requestId": "a1b2c3d4" } }
```

Codes: `NOT_SIGNED_IN` 401, `FORBIDDEN_ROLE` 403, `NOT_YOURS` 403, `DEMO_ONLY` 403, `CSRF` 403, `DEPARTMENT_REQUIRED` 409, `CANNOT_MERGE` 400, `NOT_FOUND` 404, `VALIDATION` 400/413, `REASON_REQUIRED` 400, `VERSION_CONFLICT` 409, `SESSION_LOST` 410, `BAD_HOST` 421, `RATE_LIMITED` 429 (with `retry-after`), `INTERNAL` 500. Every response carries an `x-request-id` header that matches the server log line.

## Try it with curl (Windows)

Use `curl.exe`, not `curl` (PowerShell aliases that to `Invoke-WebRequest`).

```bash
curl.exe -s -c cookies.txt -H "content-type: application/json" -H "x-requested-with: lathe" -d "{\"userId\":\"dept-procurement\"}" http://127.0.0.1:3210/api/auth/login
curl.exe -s -b cookies.txt http://127.0.0.1:3210/api/my/ideas
curl.exe -s -b cookies.txt -H "content-type: application/json" -H "x-requested-with: lathe" -d "{\"text\":\"I copy invoice totals into a spreadsheet every Friday\",\"sizing\":{\"timeEach\":\"30-60\",\"frequency\":\"weekly\",\"others\":\"just-me\"},\"idempotencyKey\":\"demo-1\"}" http://127.0.0.1:3210/api/tickets
```

## Sign-in

| Method | Path | Notes |
|---|---|---|
| GET | `/api/auth/me` | `{ user, workspace, ai, aiModel, auth, signInLabel, demoData, departments }`. `user` is null when signed out; `user.needsDepartment` is true for an SSO person who hasn't picked one |
| POST | `/api/auth/logout` | Clears the cookie |
| POST | `/api/auth/department` | `{ departmentId }`. An SSO person sets or changes their own department |
| GET | `/api/auth/people` | Demo only: sign-in choices (department accounts and team members) |
| POST | `/api/auth/login` | Demo only: `{ userId }` → sets `lathe_session` (HMAC-signed, HttpOnly, SameSite=Lax; Secure over https). Rate limited per address |
| GET | `/api/auth/oidc/start?returnTo=#/…` | SSO only: redirects to the provider (state, nonce, PKCE in a short-lived signed cookie) |
| GET | `/api/auth/oidc/callback` | SSO only: verifies the code and ID token, signs the person in, redirects back. Failures redirect to `/?signin_error=denied\|expired\|disabled\|conflict\|unavailable\|failed` |

## Intake (chat)

| Method | Path | Body |
|---|---|---|
| POST | `/api/intake/start` | `{ seedText? }`. `seedText` lets another channel open the flow with a forwarded message |
| POST | `/api/intake/:sessionId/message` | One of `{ text }`, `{ choice: { field, value } }` (value null = skip), `{ action: 'send' \| 'edit' \| 'cancel' \| 'change', field?, idempotencyKey? }` |

Every reply returns `{ sessionId, state, pendingField, messages: [{ id, role, text, quickReplies[], card? }] }`.

- `state` is one of `describe`, `asking`, `confirm`, `editing`, `filed` or `cancelled`.
- A card is `confirm`, `filed`, `status` or `edit`. The confirm card carries `similar`: up to two of the requester's own ideas that look like this one.
- Replies are channel-neutral, so they map onto chat-platform cards.
- A missing or expired session returns 410, except a `send` whose idempotency key already filed an idea, which returns that idea.

## Requester (own ideas only)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/my/ideas` | Own ideas and followed ones (`following: true`), newest first |
| GET | `/api/my/ideas/:id` | Public replies and the timeline, `duplicateOf`, `canWithdraw`, `measuredHours` once shipped. Any other idea → 404 |
| POST | `/api/my/ideas/:id/comments` | `{ body }`. Always public; pings the assignee (or the whole team if unassigned). Followers may reply too |
| POST | `/api/my/ideas/:id/withdraw` | Only the person who sent it, only while open. Closes it without counting as a team reply |
| POST | `/api/tickets` | `{ text, sizing: { timeEach, frequency, others }, idempotencyKey? }` → 201. SSO people need a department first (409) |
| GET | `/api/notifications?since=<id>` | `{ items, unread, latestId }` |
| POST | `/api/notifications/read` | `{ ids? }`; no ids = mark all read |

## Team only

| Method | Path | Notes |
|---|---|---|
| GET | `/api/board` | `{ cards, metrics, team, departments, now }`. A card carries `hours`, `effort`, `payback { buildHours, weeks, leverage }`, `sla`, `hasBrief` |
| GET | `/api/impact` | Totals, reply-time attainment, six-month trend, by department, by stage |
| GET | `/api/ideas/:id` | Full view: triage, formula, reply clock, comments including internal, activity, transcript, `brief`, `similar` |
| PATCH | `/api/ideas/:id` | Any of `stage`, `reason` (required for `not-a-fit`), `assigneeId`, `title`, `timeEach`, `frequency`, `others`, `headcount` (1 to 500 or null), `systems[]`, `repeatability`, `effort`, `measuredHours` (whole hours a year, or null), plus `expectedVersion` (409 when stale) |
| POST | `/api/ideas/:id/merge` | `{ intoId, expectedVersion? }`. Closes this idea as a duplicate with a public reply; its requester and followers follow `intoId`. Returns `{ idea, merged }`. Only open ideas, never into a closed or already-merged one |
| POST | `/api/ideas/:id/comments` | `{ body, internal }`. A public reply stops the reply clock and pings the requester |
| POST | `/api/ideas/:id/brief` | (Re)writes the triage brief and returns the idea. Does not change triage fields or the version |
| POST | `/api/ideas/:id/draft-reply` | `{ kind: 'acknowledge' \| 'clarify' \| 'update' \| 'decline' }` → `{ draft: { text, kind, source } }`. Nothing is posted |
| POST | `/api/assist/ask` | `{ question }` (3 to 400 characters) → `{ answer: { question, text, source, ideas[] } }` |
| GET | `/api/export/ideas.csv`, `/api/export/ideas.json` | Every idea as flat rows; the JSON form includes comments with an `internal` flag. Audited |
| POST | `/api/admin/reset` | Reset to demo data. Only when `DEMO_DATA` is on (403 `DEMO_ONLY` otherwise). Audited |

`source` is the provider that actually produced the text: `mock`, `anthropic` or `openai`. When a real provider fails or returns something unusable, the built-in assistant answers and `source` says `mock`.

## Workspace

| Method | Path | Notes |
|---|---|---|
| GET | `/api/workspace` | Public brand fields; no sign-in needed |
| GET | `/api/workspace/admin` | Admins: the full record plus `system` (version, adapters, business time zone) |
| PATCH | `/api/workspace` | Admins: any of `companyName`, `teamName`, `assistantName`, `replyTargetDays` (1 to 10), `holidays[]` (`YYYY-MM-DD`), `departments[]`, `team[]` (with `email`). Items left out are archived when history points at them |
| GET | `/api/workspace/people` | Admins: everyone who has signed in with SSO |
| PATCH | `/api/workspace/people/:id` | Admins: `{ departmentId?, archived? }`. Archived people can't sign in |
| GET | `/api/workspace/audit` | Admins: the latest 100 entries, newest first: `{ id, at, actor, action, detail }` |

## System

| Method | Path | Notes |
|---|---|---|
| GET | `/api/health` | `{ ok, version }`; signed in, also `schemaVersion`, `tickets`, `intakeSessions`, `adapters` |
| GET | `/api/ready` | `{ ready }`, 503 until the store is loaded |

## Option ids

Defined in `shared/catalog.js`.

- **timeEach:** `under-15`, `15-30`, `30-60`, `1-2h`, `2h-plus`
- **frequency:** `multiple-daily`, `daily`, `few-weekly`, `weekly`, `monthly`, `quarterly`, `irregular`
- **others:** `just-me`, `couple`, `whole-team`, `not-sure`
- **repeatability:** `same`, `exceptions`, `judgment`
- **effort:** `xs`, `s`, `m`, `l`, `xl`
- **systems:** `spreadsheets`, `email`, `erp`, `crm`, `helpdesk`, `hris`, `documents`, `chat`, `other`
- **stage:** `new`, `reviewing`, `scoped`, `building`, `testing`, `shipped`, `not-a-fit`
