# Configuration

Everything is set through environment variables, or a `.env` file in the project folder (copy `.env.example`). Every variable is optional: with none set, Lathe runs the full demo on 127.0.0.1:3210 with local stand-ins.

The server checks its configuration before it listens and stops with a plain message if something is unsafe or incomplete.

## Server

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3210` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to bind. Anything other than loopback requires `SESSION_SECRET` |
| `NODE_ENV` | `development` | `production` requires `AUTH_PROVIDER=oidc` and an https `PUBLIC_URL`. `test` enables the `x-mock-user` header used by the test suite |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `DATA_FILE` | `data/lathe.json` | Where ideas and settings are stored, relative to the project folder |
| `SESSION_SECRET` | built-in development value | Key that signs session cookies. Required (32+ random characters) with single sign-on, and anywhere beyond your own machine |
| `PUBLIC_URL` | (none) | The address people use, such as `https://lathe.example.com`, with no path. Required with single sign-on; its host is allowed automatically |
| `DEMO_DATA` | `true` with the demo sign-in, `false` with SSO | Start a new data file with the fictional demo company. Reset to demo data is only possible when this is on |
| `BUSINESS_TZ` | `America/New_York` | Time zone for business days in the reply clock (IANA name) |

## Sign-in

| Variable | Default | Meaning |
|---|---|---|
| `AUTH_PROVIDER` | `demo` | `demo`: pick an account on the sign-in screen (evaluation only). `oidc`: single sign-on with any OpenID Connect provider |
| `OIDC_ISSUER` | (none) | Required with `oidc`. The issuer URL, exactly as the provider's tokens carry it (see [DEPLOYING.md](DEPLOYING.md) for common providers) |
| `OIDC_CLIENT_ID` | (none) | Required with `oidc` |
| `OIDC_CLIENT_SECRET` | (none) | Required with `oidc` |
| `OIDC_TOKEN_AUTH` | `basic` | How the client secret is sent: `basic` (HTTP Basic) or `post` (form body) |
| `OIDC_SCOPES` | `openid profile email` | Scopes to request |
| `OIDC_PROVIDER_NAME` | `your company account` | Shown on the button: "Sign in with …" |
| `OIDC_DEPARTMENT_CLAIM` | (none) | An ID-token claim holding the person's department name. When it matches a department in Settings, people skip the department question |
| `LATHE_ADMIN_EMAILS` | (none) | Comma-separated emails that become admins on first sign-in. How the first admin gets in |
| `OIDC_TRUST_EMAIL` | `false` | By default an email only counts (for matching team members and admins) when the token says `email_verified: true`. Set `true` to also accept an unverified `email`, `preferred_username` or `upn`: **only** for a single-tenant provider whose addresses are all set by your admins, such as Microsoft Entra ID for your own tenant |

## Network and proxy

| Variable | Default | Meaning |
|---|---|---|
| `ALLOWED_HOSTS` | (none) | Extra host names the server answers to, comma separated. Others get 421 |
| `TRUST_PROXY` | (off) | `1` (or a subnet) behind a TLS-terminating proxy, so the origin check sees https and responses carry HSTS |
| `FRAME_ANCESTORS` | `'self'` and the Microsoft Teams hosts | Who may embed the app in a frame (CSP `frame-ancestors`) |
| `RATE_LIMIT_PER_MINUTE` | `240` | Writes per account per minute |
| `RATE_LIMIT_LOGIN_PER_MINUTE` | `30` | Sign-in attempts per address per minute |

## Assistant

| Variable | Default | Meaning |
|---|---|---|
| `LLM_PROVIDER` | `mock` | `mock` (built-in rules, no network), `anthropic` (Claude) or `openai` (any OpenAI-compatible endpoint). Anything else stops startup |
| `LLM_TIMEOUT_MS` | `20000` | Time limit per model call. `OPENAI_TIMEOUT_MS` is accepted as an older name |
| `ANTHROPIC_API_KEY` | (none) | Required with `anthropic` |
| `ANTHROPIC_MODEL` | `claude-opus-5-5` | Claude model id |
| `OPENAI_BASE_URL` | (none) | Required with `openai`. For Azure, the deployment URL |
| `OPENAI_API_KEY` | (none) | Required with `openai` |
| `OPENAI_MODEL` | (none) | Required with `openai` |
| `OPENAI_AUTH_HEADER` | `bearer` | `api-key` for Azure OpenAI |

See [ASSISTANT.md](ASSISTANT.md) for what is sent to a provider.

## Scripts only

| Variable | Default | Meaning |
|---|---|---|
| `PREVIEW_PORT` | `3217` | Port for `npm run preview`, which also uses its own data file (`data/preview.json`) |

## Settings inside the app

Company name, team name, assistant name, reply target (1 to 10 business days), departments and team members are not environment variables: admins change them in **Settings**, and they are stored with the data. Changes apply to everyone immediately and are recorded in the audit log.

## What stops startup

- `NODE_ENV=production` with the demo sign-in, or with an http `PUBLIC_URL`
- `AUTH_PROVIDER=oidc` without its issuer, client id, client secret, `PUBLIC_URL`, or a 32+ character `SESSION_SECRET`
- `AUTH_PROVIDER` not one of `demo`, `oidc`
- `HOST` other than loopback without `SESSION_SECRET`
- `LLM_PROVIDER` not one of `mock`, `anthropic`, `openai`
- A provider selected without its required variables (the message names them)
- A data file that is unreadable and has no usable backup (run `npm run reset` to start over)
