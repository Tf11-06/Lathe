# Contributing

Thanks for helping. This page is the short version; [CLAUDE.md](CLAUDE.md) has the full rules, and it applies to people as much as to coding agents.

## Set up

```bash
git clone https://github.com/Tf11-06/Lathe.git
cd Lathe
npm install
npm run dev
```

Open http://127.0.0.1:3210. Node 20.12 or newer (`.nvmrc` pins 22).

## Before you open a pull request

```bash
npm run check   # lint + every test
npm run smoke   # end-to-end pass through the HTTP API
npm run e2e     # every user flow in a browser (local Edge or Chrome)
```

Both must pass. Automated CI is switched off for now, so run them yourself; the workflow can be started by hand from the Actions tab.

If you changed anything a person sees, add or update a browser test in `e2e/flows.test.js`, look at it at 375px and 1280px wide in light and dark, try it with the keyboard only, and run `npm run screenshots` if the README images changed.

## Rules that are easy to miss

- **Fictional data only.** No real company, person, customer, email address or credential anywhere, including tests and seed data.
- **Access is decided on the server.** Every response goes through a view in `server/lib/views.js`. A requester must never receive internal notes, transcripts, assignee details, activity, the triage brief or another department's ideas.
- **The assistant suggests; people decide.** Model output is cleaned before it is stored or shown and never writes a field, posts a reply, moves a stage or affects access.
- **No eval, no inline script, no `innerHTML`.** The CSP is `script-src 'self'`.
- **One home for each thing.** Copy lives in `shared/strings.js`, option lists in `shared/catalog.js`, the hours formula in `shared/hours.js`.
- **Changing the stored shape** means bumping `SCHEMA_VERSION` and adding a step to `migrate()` in `server/lib/json-store.js`, with a test that upgrades an old file.

## Style

JavaScript (ESM), no TypeScript, no build step. No semicolons, single quotes, 2-space indent, kebab-case file names. Catch errors only at boundaries. Comments explain why, not what. `npm run lint` enforces most of it.

## Commits and pull requests

Semantic commits: `<type>(<scope>): <subject>`, for example `feat(board): add list layout` or `fix(intake): keep answers after an edit`. Types: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`.

One change per pull request. Update the docs that describe what you changed (README, `docs/`, CHANGELOG) in the same pull request. The template asks for the rest.

## Where to start

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces fit
- [docs/TESTING.md](docs/TESTING.md) for how tests are built
- [docs/ROADMAP.md](docs/ROADMAP.md) for open work
