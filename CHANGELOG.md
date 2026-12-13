# Changelog

## Unreleased

- CI is manual only (no runs on push or pull request) and automated dependency updates are removed, so nothing in the repository runs or spends resources on its own.

## 1.0.0 (2026-12-03)

Lathe: the product build. The server was already rebranded and generalized; this release rebuilds the front end, adds the assistant, and hardens the app.

**Assistant**
- Triage brief for every idea: summary, simplest approach, suggested build effort, repeatability and systems, questions to ask, risks. Written in the background after filing; applied by a person with one click.
- Reply drafts (acknowledge, ask questions, progress update, decline) that land in the composer for editing.
- Ask about the backlog from the command palette (Ctrl/⌘K), and a briefing on Impact.
- Similar ideas: shown to the team in the drawer, and to a requester on the confirm card for their own ideas only.
- Claude provider through the official Anthropic SDK (`LLM_PROVIDER=anthropic`), alongside the built-in assistant and the OpenAI-compatible provider. Every answer is validated and falls back to the built-in assistant; the UI names the source that produced it.

**Product**
- Build effort in triage, with payback in weeks and the year-one multiple.
- Pipeline list layout, sortable by stage, hours, payback and age.
- Settings: workspace, departments, team, what each adapter runs on, audit log, demo reset.
- Command palette for pages, ideas and questions.
- Audit log of settings changes, exports and resets.

**Front end**
- Rebuilt on Preact + htm with no build step. The CSP is now `script-src 'self'`: no eval, no inline script.
- New design system: IBM Plex Sans and IBM Plex Mono, paper and ink with one accent, light, dark and high-contrast themes, side-rail shell, phone layouts.

**Hardening**
- Rate limits on sign-in attempts and writes; `permissions-policy`, HSTS behind a TLS proxy (`TRUST_PROXY`).
- Graceful shutdown; `GET /api/ready`.
- Data file schema 2, upgraded in place from schema 1.
- Dockerfile and a CI workflow.

**Fixed**
- `npm run reset` imported a function that no longer existed.
- CSV export contained a literal byte-order mark in the source, which failed lint.

**Removed**
- petite-vue, the previous brand's fonts and its remaining copy, and the superseded plan and handoff documents (replaced by `docs/DEPLOYING.md`).

## Earlier

Versions 0.1.0 to 0.3.0 (2026-09-28 to 2026-10-05) were an internal prototype of the intake conversation, the board and the reply clock under a different name.
