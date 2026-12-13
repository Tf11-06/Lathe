# Testing

## Commands

```bash
npm test        # Jest: unit and HTTP API tests (about 200)
npm run lint    # ESLint
npm run check   # both; run before every commit
npm run smoke   # the full story through the real HTTP API, on a throwaway data file
npm run e2e     # every user flow in a real browser (local Edge or Chrome)
```

The CI workflow (`.github/workflows/ci.yml`) runs lint, tests, smoke and a production dependency audit on Node 20 and 22. It is **manual only** for now: nothing runs on push or pull request. Start it from the Actions tab with "Run workflow"; the file says how to turn the automatic triggers back on.

## What is covered

| File | Covers |
|---|---|
| `test/hours.test.js` | The hours formula and its published sample (15–30 min, daily, one person = 94) |
| `test/sizing-parser.test.js` | Reading sizing out of free text, answer parsing, titles |
| `test/intake-agent.test.js` | The intake state machine: questions, skips, change, edit, cancel, status, idempotent send, lost sessions |
| `test/sla.test.js` | Business-day arithmetic across weekends and daylight-saving changes, reply-clock states |
| `test/json-store.test.js` | Serialized writes, rollback on error, backup recovery, refusing to overwrite corrupt data |
| `test/llm-adapter.test.js` | The OpenAI-compatible provider with a fake `fetch`: headers, retries, timeouts, fallback |
| `test/assist.test.js` | Built-in brief, replies and answers; output cleaning; similarity; payback; rate limiter; the Claude provider with a fake SDK client |
| `test/api.test.js` | The HTTP API: the sample conversation, access control, triage, request hygiene, department sign-in, Impact, Settings |
| `test/assist-api.test.js` | Assistant routes, the audit log, CSP and rate limits over HTTP, startup checks, data-file upgrade |
| `test/sso.test.js` | OpenID Connect against a fake provider: the full sign-in, department choice, team and admin matching, people admin, every refused callback (state, nonce, audience, issuer, expiry, signature, provider down), ID token algorithms, startup checks |
| `test/features.test.js` | Merging duplicates and followers, withdrawing, measured hours, holidays, team emails, the schema 3 upgrade |
| `e2e/flows.test.js` | Every user flow in a browser: chat filing and withdrawal, keyboard and drag moves, the triage drawer, what a requester can and can't see, merging, search and ask, list and filters, Impact and Settings, phone layouts, themes, SSO with a fake provider on localhost |
| `scripts/smoke.js` | One end-to-end story: file an idea by chat, triage it, reply, check the requester's view, use the assistant, check hardening |

## How the tests are built

- **No network.** Real model providers get a fake `fetch` or a fake SDK client. Nothing in the suite can reach an outside service.
- **Real HTTP.** API tests start the actual app (`buildServer()`) on a random port with a temporary data file, and call it with `fetch`.
- **Fixed time.** API tests inject a clock set to a Monday morning, so reply-clock results are stable.
- **Signing in.** With `NODE_ENV=test` only, the `x-mock-user` header picks the account; outside tests it is ignored.
- **Injection, not mocking.** Modules take their collaborators as arguments, so tests pass stand-ins instead of using `jest.mock` (which does not work well with ES modules).
- **Demo data is the fixture.** Most API tests start from the seeded demo workspace, and count from `SEED_IDEAS.length` so adding a seeded idea doesn't break them.

## Writing a test

- A domain rule: a unit test beside the existing ones for that module.
- Anything that changes what a role can see: an API test that asserts the field is **absent** from the requester's response, not only present in the team's.
- A change to the stored shape: a test that loads a file in the old shape and checks the upgrade.
- A new assistant feature: a test of its cleaner with hostile input (unknown ids, oversized lists, wrong types), and a fake-client test of the provider call.

## Browser tests

`npm run e2e` starts a fresh server for each test and drives it with `playwright-core` in the Edge or Chrome already on the machine (nothing is downloaded). Choose the browser with `E2E_CHANNEL=msedge|chrome`, or `E2E_BROWSER_PATH=/path/to/chromium`; watch it with `E2E_HEADED=1`.

Every test fails on any browser console error or uncaught exception (expected 4xx responses the app handles are allowed), and the main pages are checked for one `h1`, named controls, labelled fields, no duplicate ids, and no sideways scrolling on a phone.

`npm run screenshots` uses the same harness to regenerate `docs/images`.

## Checking the interface by hand

The browser suite covers the flows below; a person should still look before a release. Run `npm run preview` and check:

1. Requester: file the sample idea (Procurement, "I rebuild the daily vendor backorder list in Excel from three emails", 15–30 min, Skip, Send it) and see about 94 hours a year.
2. Team: move it with the mouse and with Shift+→; open it; apply the brief; draft and post a reply; post an internal note.
3. Requester again: the reply and the stage change are in the inbox and the thread; the internal note is not.
4. Ctrl+K: find an idea by number, and ask "What should we build next?".
5. Impact and Settings load; a settings change appears in the audit log.
6. Repeat the board and drawer at 375px wide, in dark and high-contrast themes, and with the keyboard only.
