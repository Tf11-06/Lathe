# Roadmap

What is deliberately not built yet, and why. Shipped work is in [CHANGELOG.md](../CHANGELOG.md).

## Before a large rollout
- [ ] **Run single sign-on against your real provider.** It is tested end to end against a fake provider (unit, API and browser tests), not yet against a live one.
- [ ] **Run a real model provider against a live endpoint.** Claude and the OpenAI-compatible provider are tested with fake clients only. Then build an evaluation set of about 50 de-identified one-line ideas for sizing extraction and brief quality.
- [ ] **Trademark check on the name** before selling.

## Integrations
- [ ] Microsoft Teams sign-in adapter (Teams SSO token per request), so the Teams tab template works inside Teams.
- [ ] Notifier adapter for email or chat (today: the in-app inbox).
- [ ] Idea importer (CSV), for moving an existing backlog in.

## Scale
- [ ] Database store adapter with one transaction per `mutate` (today: one JSON file, one process).
- [ ] Shared rate-limit store, or limits in the proxy, for several instances.
- [ ] Persist chat sessions (today they live in memory; the client restores the text after a restart).
- [ ] Multi-tenant workspaces. Out of scope so far; the workspace record is the seam.
- [ ] Server-sent events instead of polling, if polling load ever matters.

## Product
- [ ] "Me too" for requesters: say you have the same task without filing it again (today the team merges duplicates).
- [ ] Embedding-based similarity (today: weighted word overlap, which misses paraphrases that share no words).
- [ ] Per-department or per-person reply targets.

## Engineering
- [ ] Automated accessibility audit (axe) in the browser suite; today it checks names, labels, headings and duplicate ids.
- [ ] Visual regression on the generated screenshots.
