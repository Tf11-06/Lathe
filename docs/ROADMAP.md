# Roadmap

Deliberately not built yet. Each has a reason. Shipped work is in [CHANGELOG.md](../CHANGELOG.md).

## Before real employees use it
- [ ] **SSO adapter** (OIDC or a Teams tab token). The demo picker refuses `NODE_ENV=production` until this exists. docs/DEPLOYING.md has the recipe.
- [ ] **Run a real model provider against a live endpoint.** Claude and the OpenAI-compatible provider are tested with fake clients only. Then build an eval set of about 50 de-identified one-liners for sizing extraction and brief quality.
- [ ] **Decide identity:** with SSO, does an idea show the person or only the department?
- [ ] **Trademark check on the name** before selling.

## Beyond a single-instance pilot
- [ ] Database store adapter with a transaction per `mutate` (the JSON store is one process, one file).
- [ ] Shared rate-limit store, or limits in the proxy.
- [ ] Persist chat sessions (they live in memory and reset on restart).
- [ ] Multi-tenant workspaces. Out of scope so far; the workspace record is the seam.

## Product
- [ ] Notifier adapter for chat or email (today: in-app inbox).
- [ ] "Add my voice" on a similar idea, so a second department raises the headcount instead of filing a duplicate.
- [ ] Holiday calendar for the reply clock.
- [ ] Measured hours after shipping, to compare with the estimate.
- [ ] Embedding-based similarity (today: token overlap, which misses paraphrases that share no words).
- [ ] Idea importer (CSV).

## Engineering
- [ ] Browser end-to-end suite. The UI was verified by hand in a real browser at four widths and two themes; the API has 201 automated tests.
- [ ] Server-sent events instead of polling, if polling load ever matters.
- [ ] Automated accessibility checks in CI.
