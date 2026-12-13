<h1 align="center">
  <img src="public/img/favicon.svg" width="44" alt=""><br>
  Lathe
</h1>

<p align="center"><strong>Automation intake that sizes itself.</strong><br>
Employees describe a repetitive task in one sentence. The automation team gets a pipeline ranked by the hours each idea would give back.</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#what-it-does">What it does</a> ·
  <a href="#the-assistant">The assistant</a> ·
  <a href="#run-it-for-real">Run it for real</a> ·
  <a href="docs/README.md">Docs</a>
</p>

<p align="center"><img src="docs/images/board.png" alt="The Lathe pipeline: idea cards in seven stages, each showing its hours a year, reply clock and owner, with backlog totals above."></p>

---

Most automation teams take requests from hallway conversations, email threads and a spreadsheet nobody trusts. Nothing is sized, so the loudest request wins, and the people who asked never hear back.

Lathe fixes the intake. A short chat collects the task and three optional answers, turns them into **hours a year** with a formula anyone can check, and files it. The team works the highest-value ideas first, replies on a clock, merges duplicates so demand is visible, and shows leadership what came back.

```
hours a year = minutes per run × runs per year ÷ 60 × people doing it
                     22.5      ×     250        ÷ 60 ×        1         = 94
```

## What it does

**For the person with the idea**
- A one-sentence chat instead of a form. Sizing it already mentioned ("every morning", "about 20 minutes") isn't asked again.
- A confirm card with the estimate before anything is sent; a reply date the moment it is.
- **My ideas** with every reply and stage change, an inbox, and the option to withdraw.
- If they've already sent something similar, they're told before sending it twice.

**For the automation team**
- A **pipeline** of seven stages, ranked by hours, as a board or a sortable list. Drag, or move cards with the keyboard.
- A **reply clock** on every idea: business days, your holidays, your target. "Owe a reply" is one click away.
- A **triage drawer** with the formula written out, build effort and **payback in weeks**, public replies and internal notes, the intake transcript and a full activity log.
- **Merge duplicates**: the second requester follows the original, gets its updates, and the card shows the extra demand.
- **Search and ask** (Ctrl/⌘K): jump to any idea, or ask "what should we build next?".

**For leaders**
- **Impact**: hours returned, hours waiting, reply-time attainment, hours **measured after shipping** against the estimate, the trend by month and the split by department. Every ratio shows its numerator and denominator.

**For admins and IT**
- **Single sign-on** with any OpenID Connect provider: Microsoft Entra ID, Okta, Google, Auth0, Keycloak.
- Settings for the company, departments, team, reply target and holidays; an **audit log** of every change and export.
- Strict security headers, server-side access control, rate limits, CSV and JSON export, one small dependency tree and no build step.

<table>
  <tr>
    <td width="50%"><img src="docs/images/intake.png" alt="The intake chat: a one-line idea, two quick answers, and a confirm card showing 94 hours a year."><br><sub><b>Intake.</b> One sentence, up to three optional questions, the estimate before sending.</sub></td>
    <td width="50%"><img src="docs/images/drawer.png" alt="The triage drawer: 375 hours a year with the formula, a payback line, and the assistant's triage brief with a suggestion to apply."><br><sub><b>Triage.</b> The math, the payback, and the assistant's brief, applied with one click.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/impact.png" alt="Impact: six headline figures, a bar chart of hours returned by month, a briefing, backlog by stage and a department table."><br><sub><b>Impact.</b> What the backlog is worth and what has come back.</sub></td>
    <td width="50%"><img src="docs/images/ask.png" alt="The search and ask palette answering 'Which ideas pay back fastest?' with a ranked list of ideas."><br><sub><b>Ask.</b> Questions about the backlog, answered from its own numbers.</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/images/board-dark.png" alt="The pipeline in the dark theme."><br><sub><b>Dark and high-contrast themes</b>, or follow the system.</sub></td>
    <td width="50%" align="center"><img src="docs/images/phone.png" width="46%" alt="The pipeline on a phone: a stage picker above one column of cards."><br><sub><b>Works on a phone</b>, and can embed as a Microsoft Teams tab (manifest template included).</sub></td>
  </tr>
</table>

## Quick start

```bash
git clone https://github.com/Tf11-06/Lathe.git
cd Lathe
npm install
npm start
```

Open **http://127.0.0.1:3210**. Node 20.12 or newer; nothing else to install.

It starts with a fictional demo company, Ardent Supply Co., and a few dozen ideas in every stage. Try this:

1. Pick the **Procurement** department. Type `I rebuild the daily vendor backorder list in Excel from three emails`, choose **15–30 min**, **Skip**, then **Send it**: about 94 hours a year.
2. Sign out (account menu, bottom left) and pick **Maya Okafor**, the team lead. Your idea is in **New**. Move it with **Shift+→**, open it, press **Apply** on the triage brief, then **Draft reply… → Ask questions** and post it.
3. Open **#1038**: a duplicate merged into #1024. Leadership now follows #1024, and its card shows **+1**.
4. Press **Ctrl/⌘K** and ask `Which ideas pay back fastest?`
5. Look at **Impact**, then **Settings** → audit log.

## The assistant

The assistant reads sizing out of the first sentence, writes a **triage brief** for every new idea (summary, simplest approach, suggested effort, questions to ask, risks), **drafts replies**, and answers **questions about the backlog**.

| Provider | Setting | |
|---|---|---|
| Built-in | `LLM_PROVIDER=mock` (default) | Deterministic rules. Free, offline, and every feature works |
| Claude | `LLM_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` | Official Anthropic SDK; `claude-opus-5-5` by default |
| OpenAI-compatible | `LLM_PROVIDER=openai` + base URL, key and model | OpenAI, Azure OpenAI or a compatible gateway |

It only ever **suggests**. The guardrails are code, not prompt wording:

- The intake is a state machine. A model can't skip the confirm step or file anything.
- Every answer is checked against the option lists and length limits. A refusal, timeout or bad answer falls back to the built-in assistant, and the UI says which one produced the text.
- A model sees idea text, department, stage and sizing. Never names, comments, internal notes or transcripts.
- A brief changes nothing until someone presses **Apply**.

Details: [docs/ASSISTANT.md](docs/ASSISTANT.md).

## Run it for real

The demo picker is for evaluation and refuses to run with `NODE_ENV=production`. A real install uses single sign-on and starts with an empty workspace:

```bash
AUTH_PROVIDER=oidc
OIDC_ISSUER=https://login.microsoftonline.com/<tenant-id>/v2.0
OIDC_CLIENT_ID=<client id>
OIDC_CLIENT_SECRET=<client secret>
OIDC_TRUST_EMAIL=true    # single-tenant Entra only; see docs/DEPLOYING.md
PUBLIC_URL=https://lathe.example.com
SESSION_SECRET=<32+ random characters>
LATHE_ADMIN_EMAILS=you@example.com
```

Register `https://lathe.example.com/api/auth/oidc/callback` as the redirect URI with your provider. The first person listed in `LATHE_ADMIN_EMAILS` to sign in becomes an admin; everyone else picks their department once. Team members are recognized by the work email an admin enters in Settings.

```bash
docker compose up -d --build
```

Provider-by-provider steps, reverse proxies, backups and upgrades: [docs/DEPLOYING.md](docs/DEPLOYING.md) and [docs/OPERATIONS.md](docs/OPERATIONS.md). Every setting: [docs/CONFIGURATION.md](docs/CONFIGURATION.md).

## Built to be trusted

- **Access is decided on the server.** Every response is built from an allowlist; a requester asking for someone else's idea gets 404, and never receives internal notes, transcripts or the brief.
- **Strict browser policy.** `script-src 'self'` with no exceptions: no inline script, no eval, no third-party code. Fonts and the view library are served from the app itself.
- **Signed sessions, CSRF checks, a host allowlist and rate limits.** SSO uses the authorization code flow with PKCE, and ID tokens are verified with the provider's published keys.
- **Durable data.** Atomic writes with a backup, optimistic concurrency on every idea, idempotent filing, in-place upgrades of older data files, and an audit log.
- **Tested.** 249 unit and API tests, an end-to-end smoke script, and 12 browser tests that walk every user flow, including SSO against a local fake provider.

See [SECURITY.md](SECURITY.md) for the full model and how to report a problem.

## How it's built

Node.js and Express on the server; Preact with htm tagged templates in the browser, with **no build step**. Data lives in one JSON file. Everything outside the process (sign-in, directory, assistant, store, notifications) sits behind a small adapter, so swapping one doesn't touch the rest.

```
server/   routes, domain rules, views, adapters (auth, directory, llm)
shared/   option lists, the hours formula, every user-facing string
public/   the app: index.html, css/, js/views/
e2e/      browser tests        test/   unit and API tests
docs/     architecture, assistant, configuration, API, deploying, operations
```

| Command | |
|---|---|
| `npm start` / `npm run dev` | Run on 127.0.0.1:3210 / restart on changes |
| `npm run check` | Lint and every unit and API test |
| `npm run e2e` | Browser tests, using the Edge or Chrome already installed |
| `npm run smoke` | One end-to-end story through the HTTP API |
| `npm run screenshots` | Regenerate the images in this README |
| `npm run reset` | Fresh demo data |

Start with [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), and [CONTRIBUTING.md](CONTRIBUTING.md) before a pull request.

## License

All rights reserved; see [LICENSE](LICENSE). The source is published for viewing and evaluation. The demo company, its people and every idea in it are fictional.
