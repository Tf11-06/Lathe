# Lathe

[![ci](https://github.com/Tf11-06/Lathe/actions/workflows/ci.yml/badge.svg)](https://github.com/Tf11-06/Lathe/actions/workflows/ci.yml)

Automation intake that sizes itself.

An employee describes a repetitive task in one line. Lathe asks up to three optional questions, estimates the hours a year it costs with a fixed, visible formula, and files it to the automation team. The team works a pipeline ranked by hours returned, replies on a clock, and reports what came back.

- **Requesters** have a short conversation, never a ticket form. They track replies and progress under **My ideas**.
- **The automation team** triages on a **board** (or a sortable **list**): New → Reviewing → Scoped → Building → Testing → Shipped, plus Not a Fit with a required reason. Each idea opens in a drawer with sizing, a triage brief, public replies, internal notes, the intake transcript and an activity log.
- **Leads and buyers** read **Impact**: hours returned, hours waiting, reply-time attainment, the trend by ship month and the split by department.
- **Admins** set the company name, departments, team, assistant name and reply target in **Settings**, and read the audit log.

> The workspace that ships is a demo. Ardent Supply Co., its people and every idea, reply and note are fictional. Sign-in is a demo account picker, and no external service is called unless you configure one.

## Quick start

```bash
npm install
npm start
```

Open http://127.0.0.1:3210. Pick a department to file an idea, or a team member to work the board. Node 20.12 or newer.

## Try this

1. Choose **Procurement** and continue. Type `I rebuild the daily vendor backorder list in Excel from three emails`, pick **15–30 min**, **Skip**, then **Send it**. The idea is filed at about 94 hours a year (22.5 min × 250 runs ÷ 60).
2. Sign out (account menu, bottom left) and pick **Maya Okafor**. The idea is in **New**. Drag it to **Reviewing**, or focus it and press Shift+→.
3. Open it. Read the **Triage brief**, press **Apply** to take its suggested build effort, and watch the payback line appear. Use **Draft reply… → Ask questions**, edit the text, and post it.
4. Press Ctrl+K (⌘K) and ask `Which ideas pay back fastest?`
5. Open **Impact**, then **Settings** to rename the team and see the change in the audit log.

## The assistant

Lathe uses an assistant in four places. In every one it suggests and a person decides.

| Where | What it does |
|---|---|
| Intake | Reads sizing out of the first line (so fewer questions are asked) and writes the title |
| Triage brief | One-line read of the idea, the simplest approach, suggested build effort, repeatability and systems, questions to ask, risks |
| Reply drafts | Acknowledge, ask questions, progress update or decline; the text lands in the composer for editing |
| Ask (Ctrl+K) and the Impact briefing | Answers questions about the backlog from idea titles, stages, departments and hours |

Three providers, chosen with `LLM_PROVIDER`:

| Provider | Setting | Notes |
|---|---|---|
| Built-in | `mock` (default) | Deterministic rules, no network, free. Every feature works with it |
| Claude | `anthropic` + `ANTHROPIC_API_KEY` | Official Anthropic SDK, `claude-opus-5-5` unless `ANTHROPIC_MODEL` says otherwise |
| OpenAI-compatible | `openai` + `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL` | OpenAI, Azure OpenAI or a compatible gateway |

Guardrails, in code rather than in prompts:

- The intake conversation is a state machine. A model can never skip the confirm step or file anything.
- Every model answer is validated against the option lists and length limits. Anything unusable falls back to the built-in assistant for that turn and is labelled with the source that actually produced it.
- A model never receives names, comments, internal notes or transcripts: only the idea text, department, stage and sizing.
- Requesters never see the brief, and only see similar ideas of their own.

The two real-model providers are covered by tests with fake clients. **Neither has been run against a live endpoint yet**; do that with your own key before relying on them.

## What is real and what is a stand-in

| Piece | In this build | To go live |
|---|---|---|
| Intake flow, hours formula, reply clock, access control | Real | – |
| Assistant | Built-in rules by default | Set a provider and key |
| Sign-in | Demo account picker with a signed cookie. Refuses to start with `NODE_ENV=production` | Write an SSO adapter ([docs/DEPLOYING.md](docs/DEPLOYING.md)) |
| Directory | Departments and team from Settings | Map SSO claims to a department and role |
| Idea store | One JSON file, one process, with backup and upgrade-in-place | Swap for a database adapter |
| Notifications | In-app inbox, polled | Add a chat or email notifier |

## Scripts

| Command | What it does |
|---|---|
| `npm start` | Run on 127.0.0.1:3210 |
| `npm run dev` | Same, restarting on code changes |
| `npm run check` | Lint + tests (201). Run before every commit |
| `npm run smoke` | End-to-end pass through the HTTP API on a throwaway data file |
| `npm run seed` / `npm run reset` | Create demo data if missing / replace local data with demo data |
| `npm run preview` | A second copy on port 3217 with its own data file |

## Configuration

Everything is optional; copy `.env.example` to `.env`. The server refuses to start, naming the problem, if a provider is selected without its variables, if `HOST` is not loopback without a `SESSION_SECRET`, or if `NODE_ENV=production` while sign-in is still the demo picker.

## Layout

```
server/
  index.js            entry: .env, startup checks, graceful shutdown
  bootstrap.js        wires config + adapters + store (shared by index, smoke, tests)
  app.js              Express app: request ids, CSP, host check, CSRF, rate limit, routes, error shape
  routes/             auth, intake, submitter, team (board, assistant, export), workspace, system
  lib/                intake-agent, sizing-parser, ideas, views, sla, metrics, assist, similarity,
                      workspace, json-store, seed, export, rate-limit, logger, errors
  adapters/           llm (mock | anthropic | openai), auth (mock), directory (workspace)
shared/               catalog (option lists), hours (formula + payback), strings (all copy)
public/               index.html, css/, js/ (Preact + htm, no build step)
scripts/              seed, reset, smoke, preview
test/                 Jest unit and HTTP API tests
docs/                 architecture, assistant, configuration, API, deploying, operations, testing, design, decisions, roadmap
deploy/teams/         Microsoft Teams app manifest template (not registered)
.github/              CI, Dependabot, issue and pull request templates
Dockerfile, compose.yaml
```

Full walk-through in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security posture

- CSP is `default-src 'self'; script-src 'self'`: no inline script, no eval, no third-party origin. Fonts and the view library are served from this origin.
- Access control is on the server. Responses are built from explicit allowlists (`server/lib/views.js`); a requester asking for someone else's idea gets 404.
- Writes need a custom header and a same-origin `Origin`; sign-in attempts and writes are rate limited; a host allowlist blocks DNS rebinding.
- Optimistic concurrency on every idea; idempotent filing; a workspace audit log for settings changes, exports and resets.
- WCAG 2.2 AA is the target: keyboard-operable board, visible focus, status always in text, light, dark and high-contrast themes.

## Troubleshooting

- **Port 3210 is busy**: set `PORT` in `.env`.
- **"… is not valid data"**: run `npm run reset` (discards local changes). The server never reseeds over existing data by itself.
- **"I lost our conversation"** in the chat: the server restarted. Chat sessions live in memory; your text is put back in the box.
- On Windows use `curl.exe`, not `curl`. See [docs/api.md](docs/api.md).

## Docs

Start at [docs/README.md](docs/README.md). The most used:

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how the pieces fit, the request path and the data model
- [docs/ASSISTANT.md](docs/ASSISTANT.md): what the AI does, what it is sent, and its guardrails
- [docs/CONFIGURATION.md](docs/CONFIGURATION.md): every environment variable
- [docs/DEPLOYING.md](docs/DEPLOYING.md) and [docs/OPERATIONS.md](docs/OPERATIONS.md): running it beyond one machine
- [docs/api.md](docs/api.md): API reference
- [docs/ROADMAP.md](docs/ROADMAP.md): what is deliberately not built yet
- [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md)

## License

All rights reserved; see [LICENSE](LICENSE). The source is published for viewing and evaluation.
