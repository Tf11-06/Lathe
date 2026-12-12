# Architecture decisions

Numbered, newest last. Each entry: context, decision, consequences.

## ADR-001: Every external system sits behind an adapter that defaults to a local stand-in

**Decision.** `server/adapters/{llm,auth,directory}` plus the JSON store and in-app notifications. The stand-ins are the defaults; no code path calls an outside service unless it is configured.
**Consequences.** Safe to run anywhere, and tests never touch the network. Swapping a stand-in means writing one file with the same function names (docs/DEPLOYING.md).

## ADR-002: Deterministic conversation; the model only extracts and suggests

**Context.** An intake that files things on a model's say-so is an intake nobody can trust.
**Decision.** The intake is a state machine (`intake-agent.js`). A model extracts sizing and writes a title, and its output is validated against the catalog ids; anything invalid falls back to the built-in parser.
**Consequences.** Predictable, testable flow. A model can't skip the confirm step or change who sees what.

## ADR-003: JSON file store, single process

**Decision.** In-memory state, one serialized write queue, write temp + fsync + rename with EPERM/EBUSY retry (Windows), keep a `.bak`, validate on load. If the live file and the backup are both unreadable, refuse to start rather than reseed.
**Consequences.** Good for a demo or a single-instance pilot; not safe for several server processes. A database adapter keeps the same `mutate` guarantee with a transaction.

## ADR-004: Chat sessions live in memory

**Decision.** Sessions expire after 2 hours idle and are lost on restart. The client restores the idea text on `410 SESSION_LOST`. Filing is idempotent (per-user key persisted with the idea), so a retry after a restart never files twice.

## ADR-005: ES modules and a `shared/` folder

**Decision.** `"type": "module"`. `shared/catalog.js`, `shared/hours.js` and `shared/strings.js` are imported by both the server and the browser (served at `/shared`).
**Consequences.** One formula, one set of option lists, one string catalog. Jest runs with `--experimental-vm-modules`; tests use dependency injection instead of `jest.mock`.

## ADR-006: Access control on the server, with explicit views

**Decision.** Role checks on every route (401 not signed in, 403 wrong role, 404 for someone else's idea so ids can't be probed). Responses are built by allowlist views in `views.js`; stored tickets are never serialized directly.
**Consequences.** Internal notes, transcripts, assignee details, activity and the triage brief can't leak to requesters by accident. API tests assert this.

## ADR-007: Demo sign-in with a signed cookie, plus a CSRF header

**Decision.** `POST /api/auth/login` sets an HMAC-signed, HttpOnly, SameSite=Lax cookie. Every write needs `x-requested-with: lathe` and a same-origin `Origin`. The server binds to 127.0.0.1 by default, refuses a non-loopback `HOST` without a `SESSION_SECRET`, and refuses `NODE_ENV=production` entirely.
**Consequences.** Can't be spoofed by editing a cookie, and can't be shipped by accident. SSO replaces `resolveUser()`.

## ADR-008: Seven pipeline stages

**Decision.** New, Reviewing, Scoped, Building, Testing, Shipped, Not a Fit. Any-to-any moves; Not a Fit requires a reason, which is sent to the requester as a public reply.

## ADR-009: The reply clock stops only on a public team reply

**Decision.** Due = created + the workspace's reply target in business days (`BUSINESS_TZ`, weekends skipped). "Owe a reply" starts one business day before the deadline. Moving a card or writing an internal note does not stop the clock; marking Not a Fit does, because its reason is a public reply.
**Consequences.** Matches how helpdesk first-reply SLAs behave. Holidays are not modeled.

## ADR-010: Hours computed on read

**Decision.** Store the raw sizing answers and the triage headcount; compute hours whenever a view is built. Headcount = triage override, else the default from "anyone else do this?" (just me 1, a couple 2, whole team 5, not sure 1). Irregular counts as 12 runs a year.
**Consequences.** No stale estimates after triage edits, and the formula is always shown next to the number.

## ADR-011: Hash routing

**Decision.** `#/new`, `#/ideas/:id`, `#/board/:id`, `#/impact`, `#/settings`. `?embed=teams` trims the chrome; `?theme=` forces light, dark or contrast.
**Consequences.** No server-side fallback needed, and each view can be a tab URL in a host app.

## ADR-012: Workspace settings live in the data file

**Decision.** Company name, team name, assistant name, reply target, departments and team are a `workspace` record edited in Settings. Anything an idea points at is archived, never deleted, so history keeps its names.
**Consequences.** One install fits any company without a code change. Multi-tenant is out of scope.

## ADR-013: Preact + htm, no build step, strict CSP (2026-12-03)

**Context.** The first front end used petite-vue, which evaluates templates with `new Function` and forced `'unsafe-eval'` into the CSP. That is a finding in any enterprise security review, and petite-vue is no longer maintained.
**Decision.** Replace it with Preact and htm tagged templates, served as one vendored file (`/vendor/preact.js`, about 13 KB). Templates are parsed at runtime without eval, values are escaped by default, and there is still no bundler.
**Consequences.** The CSP is `script-src 'self'` with no exceptions. Inline `style` attributes stay allowed (`style-src-attr`) because chart bars set their size at runtime; style elements must come from this origin. If the app grows a build step later, htm can be compiled away without touching the views.

## ADR-014: Three assistant providers behind one guard (2026-12-03)

**Decision.** `LLM_PROVIDER` is `mock` (built-in rules, default), `anthropic` (official SDK, `claude-opus-5-5` by default) or `openai` (any compatible endpoint). A provider supplies one function, `askJson(system, user, schema)`; prompts and schemas are shared in `prompted.js`. `adapters/llm/index.js` cleans every answer and falls back to the built-in assistant when the answer is missing or invalid, returning the `source` that actually produced it.
**Consequences.** Every assistant feature works offline and in tests. A refusal, a timeout or a malformed answer degrades to a plainer answer instead of an error. Claude calls use a JSON-schema output format and low effort, since these are short extraction and drafting tasks; server-side refusal fallback between models is not enabled, because the built-in fallback already covers a declined turn.

## ADR-015: The triage brief is a stored suggestion (2026-12-03)

**Context.** The team should open an idea and find it already read.
**Decision.** After an idea is filed, a background call writes a brief (summary, approach, effort, repeatability, systems, questions, risks) to `ticket.ai`. It never edits triage fields: the drawer shows the suggestions and a person presses Apply, which is an ordinary audited PATCH. Writing a brief does not bump the idea's version, so an open drawer never gets a 409 from it.
**Consequences.** Filing never waits on a model. A failed brief is logged and the drawer offers to write one. The brief is team-only.

## ADR-016: Build effort and payback (2026-12-03)

**Decision.** Triage gains a build effort (XS to XL, with a working-day midpoint). Payback = build hours ÷ (hours a year ÷ 52), shown in weeks with the year-one multiple.
**Consequences.** The backlog can be ranked by return as well as size. The day midpoints are rough by design and are shown next to the result.

## ADR-017: Similar ideas are found locally (2026-12-03)

**Decision.** `similarity.js` scores idea pairs by weighted token overlap, with no model call. The team sees similar ideas from any department; a requester is only shown their own.
**Consequences.** Free, instant and explainable; it will miss paraphrases that share no words. Embeddings can replace the scoring function later without changing callers.

## ADR-018: Audit log and rate limits (2026-12-03)

**Decision.** Settings changes, exports and resets append to `state.audit` in the same mutation as the change (last 500 kept; admins read the latest 100). Sign-in attempts are limited per address and writes per account, in memory, per process.
**Consequences.** Enough for a single instance. Behind several instances the limits belong in the proxy or a shared store.
