# Deploying

How to run Lathe for real people: single sign-on, a server or container, a reverse proxy, and the first sign-in. For day-to-day running see [OPERATIONS.md](OPERATIONS.md); for every setting see [CONFIGURATION.md](CONFIGURATION.md).

## What is ready, and what to know first

| Area | State |
|---|---|
| Intake, pipeline, reply clock, merge, Impact, Settings, audit log | Built and tested |
| Single sign-on (OpenID Connect) | Built and tested against a fake provider, in unit tests and in the browser. **Try it with your own provider before rollout**: this repository has not been run against a real one |
| Assistant on Claude or an OpenAI-compatible endpoint | Built and tested with fake clients. **Not yet run against a live endpoint** |
| Store | One JSON file, one process. Right for one team and thousands of ideas behind a single instance; not for several instances |
| Notifications | In-app inbox only. Email or chat delivery is a small adapter (below) |

## 1. Register Lathe with your identity provider

Lathe uses the OpenID Connect authorization code flow with PKCE. Create a **web application** with:

- **Redirect URI:** `https://<your host>/api/auth/oidc/callback`
- **Scopes:** `openid profile email`
- A **client secret**

Then note the issuer, client id and secret.

| Provider | Issuer (`OIDC_ISSUER`) | Notes |
|---|---|---|
| Microsoft Entra ID | `https://login.microsoftonline.com/<tenant-id>/v2.0` (your tenant id, never `common`) | App registrations → New registration → Web, single tenant. Entra doesn't send `email_verified`, so set `OIDC_TRUST_EMAIL=true`; that is safe here because your admins set every address in your tenant. To fill departments automatically, add the optional `department` claim and set `OIDC_DEPARTMENT_CLAIM=department` |
| Okta | `https://<your-org>.okta.com` (or your custom authorization server) | Applications → Create → OIDC → Web Application, grant type Authorization Code |
| Google Workspace | `https://accounts.google.com` | Google Cloud console → Credentials → OAuth client ID → Web application. Set the consent screen to Internal so only your domain can sign in |
| Auth0 | `https://<tenant>.auth0.com` | Applications → Regular Web Application |
| Keycloak | `https://<host>/realms/<realm>` | Client authentication on, standard flow on |

The client secret is sent with HTTP Basic auth by default; set `OIDC_TOKEN_AUTH=post` if your provider wants it in the form body.

**How emails are trusted.** Team members and listed admins are recognized by email, so Lathe only uses an email the provider has verified (`email_verified: true`), unless you set `OIDC_TRUST_EMAIL=true` for a single-tenant provider (above). The first identity to sign in as a team member is then bound to that member: another account claiming the same address later is refused until an admin changes the member's email. Without a usable email, a person still signs in, as a requester.

**Who can sign in is decided by your provider.** Anyone your provider lets through can file ideas, so restrict the app to your organization there (assignment required in Entra, an Internal consent screen in Google, group assignment in Okta).

## 2. Configure

```bash
NODE_ENV=production
AUTH_PROVIDER=oidc
PUBLIC_URL=https://lathe.example.com
OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
OIDC_CLIENT_ID=<client id>
OIDC_CLIENT_SECRET=<client secret>
OIDC_PROVIDER_NAME=Microsoft
OIDC_TRUST_EMAIL=true          # Entra, single tenant only (see above)
SESSION_SECRET=<32+ random characters, kept secret>
LATHE_ADMIN_EMAILS=you@example.com
BUSINESS_TZ=America/Chicago
```

Generate a session secret with `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

The server checks this before it listens and stops with a plain message if anything is missing or unsafe: an http `PUBLIC_URL` in production, a short secret, a missing provider setting. With single sign-on the workspace starts **empty** (no demo data) and can never be reset to demo data.

## 3. Run

**Docker Compose** (reads `.env` beside `compose.yaml`):

```bash
docker compose up -d --build
```

**Plain Node** (Node 20.12 or newer):

```bash
npm ci --omit=dev
HOST=0.0.0.0 npm start
```

Use a process manager (systemd, pm2, a container platform) to restart it. It shuts down cleanly on SIGTERM, finishing in-flight requests and the last write.

Put it behind a TLS-terminating reverse proxy (nginx, Caddy, a cloud load balancer) and set:

- `TRUST_PROXY=1`, so the app sees https, checks origins correctly and sends HSTS.
- Nothing else for the host check: the host in `PUBLIC_URL` is allowed automatically. Add other names to `ALLOWED_HOSTS`.

Health checks: `GET /api/health` (liveness) and `GET /api/ready` (readiness).

## 4. First sign-in

1. Sign in with an address listed in `LATHE_ADMIN_EMAILS`. You're added to the team as an admin (recorded in the audit log).
2. In **Settings**: set the company name, rename or replace the starter departments, set the reply target and holidays, and add your team members **with their work emails**. A team member is recognized by that email when they sign in.
3. Tell people the URL. Everyone else who signs in is a requester and picks their department once; you can move people between departments, or turn their sign-in off, under **Settings → People**.

## 5. Optional: turn on a real assistant

```bash
LLM_PROVIDER=anthropic
ANTHROPIC_API_KEY=<key>
```

Tell employees that the text of their idea is sent to the provider; names, comments, notes and transcripts never are. Watch the log for `adapter.fallback`. Details in [ASSISTANT.md](ASSISTANT.md).

## Writing an adapter

Each adapter keeps the function names and return shapes of the one it replaces. Paths are relative to `server/`.

**Sign-in** (`adapters/auth/`). `session.js` turns a signed cookie into a person; a provider only has to prove who someone is and then call `auth.loginCookie(userId)`. `oidc.js` and the `/api/auth/oidc/*` routes are the worked example. `lib/people.js` decides who a signed-in identity becomes (team member by email, listed admin, or requester).

**Directory** (`adapters/directory/workspace.js`). `list()`, `get(id)`, `getOrUnknown(id)`, `team()`, `teamByEmail(email)`, `departments()`, `departmentOptions()`. A version backed by your HR system or SCIM returns the same person shape: `{ id, kind, name, firstName, greetName, department, departmentId, title, email, roles, archived, initials }`.

**Assistant** (`adapters/llm/`). One function, `askJson(system, user, schema) → object | null`, passed to `createPromptedLlm`. Prompts, schemas and validation are shared.

**Store** (`lib/json-store.js`). `load`, `read`, `mutate(fn)`, `reset`. Routes rely on `mutate` being atomic and serialized: a change, its notifications and its audit entry are written together or not at all. A database adapter keeps that with one transaction per `mutate`.

**Notifications.** Rows are written in the same mutation as the change that caused them (an outbox). A notifier reads new rows and delivers them; the texts live in `shared/strings.js`.

## Microsoft Teams

`deploy/teams/manifest.template.json` has three personal tabs with placeholder ids. The CSP `frame-ancestors` already lists the Teams hosts, there is no `X-Frame-Options`, `?embed=teams` trims the app chrome, and `?theme=dark|contrast` follows the Teams theme.

One limit: inside a Teams tab the session cookie is a third-party cookie and the OpenID Connect redirect can't run in the frame. A Teams deployment needs a small sign-in adapter that validates the Teams SSO token (`microsoftTeams.authentication.getAuthToken()`) on each request instead. That adapter is not built yet ([ROADMAP.md](ROADMAP.md)).

## Importing and exporting

- `GET /api/export/ideas.csv` and `.json` (team only, audited). CSV cells that start with `=`, `+`, `-` or `@` are neutralized.
- `POST /api/tickets` files an idea from your own form, bot or workflow tool: `{ text, sizing, idempotencyKey }`.
