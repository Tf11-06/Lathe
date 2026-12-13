# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Employees (requesters)** at a 200 to 5,000 person company, in any department. They have a repetitive task eating their week and no idea who to ask. They describe it in one line, answer up to three optional sizing questions, and track what happens to it. They visit rarely and briefly, often from inside Microsoft Teams.
- **The automation team** (an internal automation group, CoE, IT or ops engineering team of roughly 2 to 10 people). They triage every request on a board, size it in hours per year, reply to the requester, and move it from New to Shipped. They live in this screen daily.
- **The workspace admin** (usually the automation lead) sets the company name, departments, team members, assistant name and reply-time target.
- **The buyer** (ops, IT or automation leader) evaluates it from the Impact view: how many hours the backlog represents, how many were delivered, which departments are asking.

## Product Purpose

Lathe turns "I re-key this every day" into a sized, tracked automation. A chat assistant collects the idea in plain language, estimates the hours per year it costs, and files it to the automation team. The team triages on a pipeline board with a reply-time clock, and leadership sees hours reclaimed. Success: every employee idea gets a reply within the target, and the team works the highest-hours ideas first.

## Positioning

Intake that sizes itself. Every request arrives with an hours-per-year estimate from a fixed, visible formula (minutes per run x runs per year / 60 x people doing it), so the backlog is ranked by time returned to the business, not by who shouted loudest. Requesters never see a ticket form; they have a short conversation.

## Operating Context

- Requesters arrive from chat (Teams-first) or the web app; the app embeds as a Teams tab (`?embed=teams`).
- The automation team works the board on desktop all day; requesters use phones and laptops.
- Pipeline stages: New, Reviewing, Scoped, Building, Testing, Shipped, Not a Fit (a reason is required and sent to the requester).
- A public reply stops the reply-time clock; internal notes never reach requesters.

## Capabilities and Constraints

- Node/Express server, Preact + htm front end with no build step and a strict CSP (no eval), JSON-file store; single workspace per install (multi-tenant is out of scope for this pass).
- Sign-in is single sign-on with any OpenID Connect provider (`AUTH_PROVIDER=oidc`), or a demo account picker for evaluation. A real install starts empty; demo data is opt-in.
- AI is behind an adapter with three providers: the built-in deterministic assistant (default), Claude through the Anthropic SDK, and any OpenAI-compatible endpoint. The assistant sizes ideas at intake, writes a triage brief, drafts replies and answers questions about the backlog; it only suggests, and a person applies or sends. 
- Ticketing export is a dry-run JSON payload (generic, not tied to one helpdesk vendor). No live integrations.
- Admin settings (company name, departments, team, assistant name, reply target) are editable in-app.

## Brand Commitments

- Name: **Lathe** (chosen 2026-12-02; trademark check still owed before selling).
- No real company branding, names, people, customers or systems anywhere. The demo company and every person, idea and reply are fictional and labeled as demo data.
- Requester-facing language says "idea", never "ticket".

## Evidence on Hand

- None. No customers, testimonials, benchmarks or pricing exist; do not invent them. Demo numbers in the app are synthetic and labeled.

## Product Principles

1. The requester's effort is one sentence; everything else is optional.
2. Rank by hours returned, and show the math.
3. Every idea gets a human reply on a clock.
4. Requesters see replies and progress, never internal notes.
5. Configurable for any company without code.

## Accessibility & Inclusion

WCAG 2.2 AA: keyboard-operable board (move cards without dragging), visible focus, status always in text, light, dark and high-contrast themes, usable at 375px.
