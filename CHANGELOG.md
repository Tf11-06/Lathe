# Changelog

## 1.1.0 (2026-12-12)

Ready for real use: single sign-on, a clean workspace for real installs, and the features a team needs once several departments are asking.

**Sign-in**
- Single sign-on with any OpenID Connect provider (Microsoft Entra ID, Okta, Google, Auth0, Keycloak): authorization code flow with PKCE, ID tokens verified against the provider's keys, no extra dependency. `AUTH_PROVIDER=oidc`.
- People pick their department once (or it comes from a token claim); admins can move people or turn their sign-in off under **Settings → People**.
- Team members are recognized by a verified work email and then bound to that identity; `LATHE_ADMIN_EMAILS` lets the first admin into an empty install.
- Production now runs with SSO (an https `PUBLIC_URL` and a strong session secret are checked at startup); the demo picker is still refused there.

**Product**
- **Merge duplicates.** The duplicate closes with a reply naming the original; its requester follows the original and gets its updates. Cards show the extra demand (+1). Reopening a merged idea undoes the merge.
- **Withdraw.** Requesters can take back an open idea without it counting as a team reply.
- **Measured hours.** Record real hours on shipped ideas; Impact compares them with the estimate.
- **Holidays** in the reply clock, set in Settings.
- A real install starts **empty** (`DEMO_DATA` is off with SSO), and can never be reset to demo data.
- The demo now includes a merged duplicate and measured results.

**Quality**
- 12 browser tests covering every user flow, run against the Edge or Chrome already installed (`npm run e2e`), including SSO against a local fake provider. 249 unit and API tests.
- README screenshots and the social preview are generated from the real app (`npm run screenshots`).

**Fixed** (from an independent pre-release review)
- SSO: an unverified email, `preferred_username` or `upn` could match a team member or a listed admin. Emails now count only when verified (or when `OIDC_TRUST_EMAIL` is set for a single-tenant provider), and team members are bound to their first SSO identity.
- Any team member, not only an admin, could reset the demo workspace.
- Removing a department used by SSO people deleted it instead of archiving it; those people are now asked to choose again.
- An archived team member could not sign in even as a requester.
- Removed team member ids could be reused by someone new.
- Very old data files without a workspace record failed to load.
- The drawer could drop a just-posted comment when a save finished after it, and wiped a title being typed; a stale poll could briefly hide a requester's own reply.
- A closed or withdrawn idea still showed "the team replies by …".
- Signed-in requesters could see server counts on `/api/health`.
- Scrolled chat text is no longer sliced at the top edge.

**Repository**
- CI is manual only and Dependabot is removed: nothing in the repository runs or spends resources on its own.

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
