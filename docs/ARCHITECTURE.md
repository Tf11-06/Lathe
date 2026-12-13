# Architecture

Lathe is one Node.js process that serves a JSON API and a static single-page app. There is no build step: the browser loads ES modules straight from `public/` and `shared/`.

```mermaid
flowchart LR
  subgraph Browser
    UI["Single-page app<br/>Preact + htm<br/>public/js"]
  end
  subgraph Server["Node.js + Express (server/)"]
    MW["Middleware<br/>request id · CSP · host check<br/>CSRF · sign-in · rate limit"]
    R["Routes<br/>auth · intake · submitter<br/>team · workspace · system"]
    L["Domain<br/>intake-agent · ideas · sla<br/>metrics · assist · similarity"]
    V["Views<br/>allowlisted responses"]
    S[("Store<br/>data/lathe.json")]
  end
  subgraph Adapters["Adapters (server/adapters)"]
    AUTH["auth: demo picker · OpenID Connect"]
    DIR["directory: Settings + SSO people"]
    LLM["llm: built-in · Claude · OpenAI-compatible"]
  end
  SH["shared/<br/>catalog · hours · strings"]

  UI -- "fetch JSON" --> MW --> R --> L --> S
  L --> V --> UI
  R --> AUTH
  L --> DIR
  L --> LLM
  SH -. imported by .-> UI
  SH -. imported by .-> L
```

## Layers

| Layer | Where | Job |
|---|---|---|
| Entry | `server/index.js` | Loads `.env`, runs startup checks, listens, shuts down cleanly on SIGINT/SIGTERM |
| Wiring | `server/bootstrap.js` | Builds config, logger, store, directory, assistant and auth, then the app. Shared by the server, the smoke script and the tests |
| HTTP | `server/app.js` | Middleware chain, route mounting, static files, the single error handler |
| Routes | `server/routes/*.js` | Parse input, check role, call the domain, return a view |
| Domain | `server/lib/*.js` | All rules. Functions that change state run inside `store.mutate()` |
| Views | `server/lib/views.js` | The only place responses are shaped. One view per audience |
| Adapters | `server/adapters/<kind>/` | Everything outside the process. Each defaults to a local stand-in |
| Shared | `shared/*.js` | Option lists, the hours formula and payback, all user-facing copy. Imported by server and browser |
| Front end | `public/js/` | `app.js` (shell, sign-in, inbox), `lib.js` (API client, store, router, hooks, formatters), one file per screen in `views/` |

## A request, end to end

1. **Request id** is generated and attached to a child logger and the `x-request-id` header.
2. **Security headers** are set (CSP, nosniff, referrer and permissions policy, HSTS over TLS).
3. **Host check** rejects unknown `Host` headers with 421.
4. **Body** is parsed as JSON, capped at 32 KB.
5. **CSRF**: a write without `x-requested-with: lathe`, or from another origin, gets 403.
6. **Sign-in**: `auth.resolveUser(req)` turns the session cookie into a person, or null.
7. **Rate limit**: sign-in attempts per address, writes per account.
8. **Route**: role check (`requireUser`, `requireTeam`, `requireAdmin`), then the domain call.
9. **Response**: built by a view; errors become `{ error: { code, message, hint, requestId } }`.

## State

Everything lives in one JSON document, loaded into memory at startup and written after every change.

```
{
  schemaVersion: 2,
  nextTicketId, nextCommentId, nextEventId, nextNotificationId, nextAuditId,
  workspace:     { companyName, teamName, assistantName, replyTargetDays, departments[], team[] },
  tickets:       [ idea, … ],
  notifications: [ { id, userId, ticketId, type, text, createdAt, readAt } ],
  idempotency:   { "<userId>:<key>": ticketId },
  audit:         [ { id, at, actorId, actorName, action, detail } ],  // last 500
  people:        [ { id, iss, sub, email, name, departmentId, createdAt, lastSeenAt, archived } ]
}
```

An idea:

```
{
  id, version, title, description, stage, reporterId, source,
  sizing:  { timeEach, frequency, others },          // catalog ids or null
  triage:  { headcount, systems[], repeatability, effort },
  ai:      { brief, source, generatedAt } | null,     // the assistant's suggestion
  assigneeId, createdAt, updatedAt, intakeStartedAt, firstReplyAt, closedReason,
  lastPublicActivityBy, sizedAtIntake,
  followers:     [ personId ],      // requesters whose duplicate was merged in
  duplicateOf:   ideaId | null,     // set on an idea merged into another
  measuredHours: number | null,     // real hours a year, recorded after shipping
  comments:   [ { id, authorId, body, internal, createdAt } ],
  events:     [ { id, type, from, to, field, byId, at } ],
  transcript: [ { role, text } ]
}
```

Hours are never stored; they are computed on read from sizing and headcount (`shared/hours.js`), so a triage edit can't leave a stale number.

**Writes** go through `store.mutate(fn)`: one promise chain, so writes never interleave; `fn` is synchronous; if it throws, the in-memory state is rolled back and nothing is written. A change, its notifications and its audit entry are therefore all-or-nothing. On disk: write a temp file, fsync, keep the previous file as `.bak`, rename. Older files are upgraded in place on load (`migrate()`).

**Chat sessions** are the one piece of state outside the file: in memory, 2-hour idle expiry, five per person. Filing is idempotent, so a lost session never files twice.

## Roles

| Role | Who | Can |
|---|---|---|
| Requester | A department account (the demo) or, with SSO, a person with a department | File ideas; read, reply on and withdraw their own; read and reply on ideas they follow; read their inbox |
| Team | Members listed in Settings (with SSO, matched by work email) | Everything on every idea, merging, the assistant, exports |
| Admin | Team members marked admin, or listed in `LATHE_ADMIN_EMAILS` | Settings, people, the audit log |

## Sign-in

The session is one signed cookie holding a directory id (`adapters/auth/session.js`). How someone proves who they are is the provider:

- **demo** (`AUTH_PROVIDER=demo`): pick an account on the sign-in screen. For evaluation; refused in production.
- **OpenID Connect** (`AUTH_PROVIDER=oidc`, `adapters/auth/oidc.js`): authorization code flow with PKCE. `/api/auth/oidc/start` stores state, nonce and the PKCE verifier in a short-lived signed cookie and redirects to the provider; `/api/auth/oidc/callback` exchanges the code, verifies the ID token against the provider's published keys (signature, issuer, audience, expiry, nonce), then `lib/people.js` decides who that is: a team member by work email, a listed admin (added to the team), or a requester. Requesters pick a department once.

## The assistant

Covered in [ASSISTANT.md](ASSISTANT.md). In short: the intake is a state machine the model cannot steer; the model extracts, phrases and suggests through `adapters/llm`, and `server/lib/assist.js` cleans every answer or replaces it with the built-in one.

## Front end

- **Testing:** the browser suite (`e2e/`) drives the real app in local Edge or Chrome; see [TESTING.md](TESTING.md).
- **Rendering:** Preact with htm tagged templates from one vendored file (`/vendor/preact.js`). No eval, so the CSP needs no exception, and every value is escaped.
- **State:** a small global store in `lib.js` for what several screens share (user, workspace, route, toasts, palette); component state for everything else.
- **Data:** `useResource(url, { everyMs })` loads and polls while the tab is visible (board and inbox every 15 seconds, own ideas every 20, Impact every 60) and drops responses that arrive out of order.
- **Routing:** hash routes (`#/board/1035`), so any screen is a bookmarkable URL and no server fallback is needed.
- **Styling:** design tokens in `tokens.css`, components in `app.css`; see [DESIGN.md](DESIGN.md).

## Decisions

The reasoning behind each of these choices is in [ADR.md](ADR.md).
