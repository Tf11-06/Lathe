# CLAUDE.md

Guidance for AI agents (and people) working in this repo.

## What this is

Lathe: automation intake that sizes itself. A chat intake on one side, a triage pipeline with an assistant on the other. Read `README.md` and `PRODUCT.md` first, then `docs/ARCHITECTURE.md` and `docs/ADR.md`.

## Hard rules

- **Fictional data only.** The demo company, its people and every idea, reply and note are made up. Never add a real company, person, customer, email address or credential.
- **No live external calls by default.** Every adapter defaults to its local stand-in. Tests never reach the network; real-model providers are tested with fake clients.
- **Access control is enforced on the server.** Never send a stored ticket to the client: go through `server/lib/views.js`. Requesters must never receive internal notes, the transcript, assignee details, activity, the triage brief, or any idea they didn't send and don't follow.
- **The assistant suggests; people decide.** Model output is cleaned in `server/lib/assist.js` and `adapters/llm/index.js` before it is stored or shown. It never writes a triage field, posts a reply, moves a stage or affects access. A model is never given names, comments, notes or transcripts (`toAssistIdea`).
- **No eval, no inline script, no `innerHTML`.** The CSP is `script-src 'self'`. Views are htm tagged templates, which escape by default. Do not add `dangerouslySetInnerHTML` or a CDN.
- **Store mutations go through `store.mutate(fn)` with a synchronous `fn`.** The functions in `server/lib/ideas.js` are written to run inside it.

## Commands

```bash
npm run check   # lint + tests, run before every commit
npm run smoke   # end-to-end pass through the HTTP API
npm run dev     # server with restart on change (chat sessions reset on restart)
npm run reset   # fresh demo data
npm run preview # second copy on :3217 with its own data file
npm run e2e     # browser tests (local Edge or Chrome; nothing downloaded)
npm run screenshots # regenerate docs/images from the real app
```

## Conventions

- JavaScript only (ESM), no TypeScript, no build step, **no semicolons**, single quotes, 2-space indent.
- kebab-case file names, camelCase functions and variables, UPPER_SNAKE constants.
- Catch errors only at boundaries (the Express error handler, adapter edges). Inside, throw `appError()` from `server/lib/errors.js`, or return safe fallbacks.
- Default-first, single-exit functions (`let x = fallback; if (...) x = ...; return x`).
- Every user-facing string lives in `shared/strings.js`; `{team}`, `{assistant}` and `{company}` are filled from workspace settings. Requester-facing copy says "idea", never "ticket".
- Option lists live only in `shared/catalog.js`; the hours formula and payback live only in `shared/hours.js`. Server and browser both import these.
- Adapters live in `server/adapters/<kind>/` and default to the local stand-in. New adapters keep the same function names and return shapes. A new model provider only supplies `askJson` to `createPromptedLlm`.
- A change to the stored shape bumps `SCHEMA_VERSION` and adds a step to `migrate()` in `server/lib/json-store.js`.
- Comments explain why, not what.

## Front end

- Preact + htm from `/vendor/preact.js`; everything a view needs is re-exported by `public/js/lib.js`.
- One file per screen in `public/js/views/`. Shared state (user, workspace, route, toasts) is the small store in `lib.js`; everything else is component state.
- Data comes from `useResource(url, { everyMs })`, which polls while the tab is visible and drops out-of-order responses.
- Colours, type and spacing are tokens in `public/css/tokens.css`. Components never use a raw colour.

## Commits

Semantic commits, `<type>(<scope>): <subject>`, for example `feat(board): add list layout`. No tool co-author lines. Each finished feature gets a README/ADR update and a CHANGELOG entry.

## Where things are

- Chat flow: `server/lib/intake-agent.js` (state diagram at the top), parsing in `server/lib/sizing-parser.js`
- Ticket rules (moves, Not a Fit reason, reply clock, pings, audit): `server/lib/ideas.js`, `server/lib/sla.js`
- Assistant: `server/lib/assist.js` (built-in rules and cleaners), `server/adapters/llm/` (providers and prompts), `server/lib/similarity.js`
- Metrics definitions: `server/lib/metrics.js`
- Sign-in: `server/adapters/auth/session.js` (cookie), `oidc.js` (single sign-on), routes in `server/routes/auth.js`; who someone becomes in `server/lib/people.js`
- Directory (departments, team, SSO people): `server/adapters/directory/workspace.js`
- Browser tests and the screenshot harness: `e2e/`

## Never in automation

CI is manual-only (`workflow_dispatch`) and there is no Dependabot, on purpose: nothing in this repo should run or spend resources on its own. Don't add schedules, bots or automatic triggers without the owner asking.
