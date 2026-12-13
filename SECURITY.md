# Security

## Reporting a vulnerability

Please do not open a public issue for a security problem.

Use **Report a vulnerability** on the repository's Security tab (GitHub private vulnerability reporting). If that button is not there, open an issue titled "Security contact" with no details, and you will be given a private channel.

Include what you found, how to reproduce it, and what an attacker could do with it. You will get an acknowledgement within a few business days.

## Supported versions

Only the latest release on `main` receives fixes.

## Security model

What the code enforces today:

| Area | Control |
|---|---|
| Access | Role checks on every route. Responses are built from explicit allowlists (`server/lib/views.js`). A requester asking for someone else's idea gets 404, so ids can't be probed |
| Browser | CSP `default-src 'self'; script-src 'self'`: no inline script, no eval, no third-party origin. `nosniff`, `same-origin` referrer, a restrictive `permissions-policy`, HSTS behind TLS |
| Requests | Writes need `x-requested-with: lathe` and a same-origin `Origin` (CSRF). A host allowlist answers 421 to unknown hosts (DNS rebinding). JSON bodies are capped at 32 KB |
| Abuse | Sign-in attempts are rate limited per address and writes per account |
| Sign-in | OpenID Connect authorization code flow with PKCE; state and nonce checked; ID tokens verified against the provider's published keys (issuer, audience, expiry, nonce; RS, PS and ES algorithms only). Return addresses are limited to pages inside the app. Team members and admins are matched only on a verified email, and a team member is bound to the first identity that signs in as them |
| Sessions | HMAC-signed, HttpOnly, SameSite=Lax cookie with a 12-hour lifetime; Secure over https. Archived accounts can't sign in |
| Data | Every idea has a version for optimistic concurrency; filing is idempotent; settings changes, exports and resets go to an audit log. CSV export neutralizes formula cells |
| Assistant | Model output is validated against fixed option lists and length limits before it is stored or shown. A model never receives names, comments, internal notes or transcripts, and never writes a field, posts a reply or changes access |
| Rendering | Views are htm tagged templates, which escape every value. There is no `innerHTML` in the app |

## Known limitations

These are deliberate and documented, not oversights:

- **The demo sign-in lets anyone be anyone.** It is for evaluation: the server binds to 127.0.0.1 by default, refuses any other `HOST` without a `SESSION_SECRET`, and refuses `NODE_ENV=production` unless `AUTH_PROVIDER=oidc`.
- **Who may sign in with SSO is decided by your identity provider.** Restrict the app to your organization there; see [docs/DEPLOYING.md](docs/DEPLOYING.md).
- **Rate limits and chat sessions are in memory, per process.** Behind several instances, limits belong in the proxy.
- **The data file is not encrypted at rest.** Protect it with disk encryption and file permissions.

## Dependencies

Automated dependency updates are switched off for now. Check for advisories with `npm audit --omit=dev`; the manual CI workflow fails on any high-severity advisory in a production dependency.
