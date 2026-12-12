# Configuration

Everything is set through environment variables, or a `.env` file in the project folder (copy `.env.example`). Every variable is optional: with none set, Lathe runs the full demo on 127.0.0.1:3210 with local stand-ins.

The server checks its configuration before it listens and stops with a plain message if something is unsafe or incomplete.

## Server

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3210` | Port to listen on |
| `HOST` | `127.0.0.1` | Address to bind. Anything other than loopback requires `SESSION_SECRET` |
| `NODE_ENV` | `development` | `production` is refused until an SSO adapter replaces the demo sign-in. `test` enables the `x-mock-user` header used by the test suite |
| `LOG_LEVEL` | `info` | `debug`, `info`, `warn` or `error` |
| `DATA_FILE` | `data/lathe.json` | Where ideas and settings are stored, relative to the project folder |
| `SESSION_SECRET` | built-in development value | Key that signs session cookies. Set 32+ random characters anywhere beyond your own machine |
| `BUSINESS_TZ` | `America/New_York` | Time zone for business days in the reply clock (IANA name) |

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

- `NODE_ENV=production` with the demo sign-in
- `HOST` other than loopback without `SESSION_SECRET`
- `LLM_PROVIDER` not one of `mock`, `anthropic`, `openai`
- A provider selected without its required variables (the message names them)
- A data file that is unreadable and has no usable backup (run `npm run reset` to start over)
