# Deploying

Lathe runs complete on one machine with local stand-ins. This page says what has to change before real employees use it, and how to write each adapter. Nothing here has been run in production; treat it as the plan, not a record.

## What is production-ready and what is not

| Area | State |
|---|---|
| Intake flow, hours formula, reply clock, access control, audit log | Built and tested |
| Strict CSP, CSRF check, host allowlist, rate limiting, graceful shutdown, readiness probe | Built and tested |
| Assistant on real models (Claude, OpenAI-compatible) | Built, tested with fake clients, **not yet run against a live endpoint** |
| Sign-in | **Demo only.** The server refuses `NODE_ENV=production` until an SSO adapter replaces it |
| Store | **Single process, single file.** Fine for a pilot behind one instance; replace before scaling out |
| Notifications | In-app only |

The two blockers for a real rollout are sign-in and, beyond a pilot, the store.

## Running it

```bash
docker build -t lathe .
docker run -p 3210:3210 -v lathe-data:/app/data -e HOST=0.0.0.0 -e SESSION_SECRET=<32+ random bytes> lathe
```

Behind a TLS-terminating proxy set `TRUST_PROXY=1` and add the public hostname to `ALLOWED_HOSTS`. Without both, the Origin check (https vs http) and the Host check refuse requests. With `TRUST_PROXY` set, responses over HTTPS carry HSTS.

- Liveness: `GET /api/health`. Readiness: `GET /api/ready`.
- Logs are one JSON object per line on stdout, each request tagged with the id returned in `x-request-id`.
- Back up the data file (`data/lathe.json`); the store keeps the previous good write beside it as `.bak`.
- An older data file is upgraded in place on load (`migrate()` in `server/lib/json-store.js`).

## Adapters

Each adapter keeps the function names and return shapes of its stand-in. Paths are relative to `server/`.

### Sign-in (`adapters/auth/`)

Surface: `resolveUser(req) → person | null`, `loginCookie(userId)`, `logoutCookie()`, `name`.

1. Validate the identity your proxy or IdP gives you (an OIDC ID token, or a Teams tab token: issuer, audience, tenant, expiry, signature via JWKS).
2. Map the subject to a directory person. Team members are matched to the list in Settings; everyone else is a requester.
3. Remove the `NODE_ENV=production` refusal in `config.js` only when `resolveUser` no longer trusts a picker.
4. Inside a Teams tab the session cookie is third-party and will not be sent: use the bearer token on each request and keep the CSRF header check.

Open product decision: the demo files ideas under a department account. With SSO each person has an identity; decide whether an idea shows the person or only the department (the store keys ideas by `reporterId`, so either works).

### Directory (`adapters/directory/`)

Surface: `list()`, `get(id)`, `getOrUnknown(id)`, `team()`, `departments()`. Return `{ id, kind, name, firstName, greetName, department, title, roles, archived, initials }`. `roles` is `['submitter']`, plus `'team'` and `'admin'` from a security group.

### Assistant (`adapters/llm/`)

A provider is one function: `askJson(system, user, schema) → object | null`, passed to `createPromptedLlm`. Prompts and JSON schemas are shared (`prompted.js`), validation is shared (`index.js`). Add the provider's required variables to `REQUIRED_VARS`.

Before enabling a real model:

- Run it with your own key and read the log for `adapter.fallback`; each line is a turn the built-in assistant had to cover.
- Tell employees their idea text is sent to the provider. Only idea text, department, stage and sizing leave the server; names, comments, notes and transcripts never do.
- A new idea triggers one background brief. Budget one call per idea, plus drafts and questions on demand.

### Store

`lib/json-store.js` exposes `load`, `read`, `mutate(fn)`, `reset`. The routes rely on `mutate` being atomic and serialized: a change, its notifications and its audit entry are written together or not at all. A database adapter keeps that guarantee with a transaction per `mutate`. `lib/views.js` stays the only place responses are built.

### Notifications

Notifications are rows written in the same mutation as the change that caused them (an outbox). A notifier reads new rows and delivers them to chat or email; the texts are in `shared/strings.js` (`movedPing`, `notAFitPing`, `replyPing`).

## Microsoft Teams

`deploy/teams/manifest.template.json` has three personal tabs and placeholder ids. The CSP `frame-ancestors` already lists the Teams hosts (`FRAME_ANCESTORS`), there is no `X-Frame-Options`, and `?embed=teams` trims the app chrome. `?theme=dark|contrast` applies the host's theme. Tabs need HTTPS on a real domain and the sign-in adapter above.

## Importing and exporting

- `GET /api/export/ideas.csv` and `.json` (team only, audited). CSV cells that start with `=`, `+`, `-` or `@` are neutralized.
- `POST /api/tickets` files an idea from your own form, bot or workflow tool with `{ text, sizing, idempotencyKey }`.
