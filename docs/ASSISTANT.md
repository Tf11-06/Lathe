# The assistant

How Lathe uses language models, what it sends them, and what stops a model from doing harm.

## The rule

**The assistant suggests; people decide.** A model never files an idea, writes a triage field, posts a reply, moves a stage or affects who can see what. Everything it produces is shown to a person, labelled with its source, and acted on only when that person chooses to.

## Where it is used

| Feature | Trigger | Output | Who sees it |
|---|---|---|---|
| Sizing extraction | Each intake description | Time each run, frequency, others doing it (catalog ids or null) | Requester, as pre-filled answers they can change |
| Title | Each intake description | A title of up to 80 characters | Requester on the confirm card, then everyone |
| Triage brief | In the background after an idea is filed; on demand from the drawer | Summary, approach, suggested effort, repeatability and systems, up to 3 questions, up to 3 risks | Team only |
| Reply draft | "Draft reply…" in the drawer | Up to 1,200 characters of plain text in the composer | The team member, who edits and posts it |
| Ask | Ctrl/⌘K, and the Impact briefing | An answer of up to 1,600 characters and up to 8 linked idea ids | Team only |

Similar-idea detection is deliberately **not** a model call: it is local token overlap (`server/lib/similarity.js`), so it is free, instant and explainable.

## Providers

| `LLM_PROVIDER` | Implementation | Notes |
|---|---|---|
| `mock` (default) | `server/lib/assist.js`, `server/lib/sizing-parser.js` | Deterministic rules, no network. Every feature works with it, and it is the fallback for the others |
| `anthropic` | `server/adapters/llm/anthropic.js` | Official Anthropic SDK; `claude-opus-5-5` by default. One Messages call per operation, with a JSON-schema output format and low effort. One SDK retry on transient errors |
| `openai` | `server/adapters/llm/openai.js` | Chat completions with a JSON response format; works with OpenAI, Azure OpenAI and compatible gateways. One retry on 429 and 5xx |

Both real providers use the same prompts and schemas (`server/adapters/llm/prompted.js`). A new provider is one function, `askJson(system, user, schema) → object | null`.

## What leaves the server

Only for an idea: its title, description, department, stage, hours, and sizing answers. For Ask: a table of every idea's id, title, stage, department, hours, effort, payback multiple, whether it is assigned and whether it owes a reply, plus backlog totals.

Never: names of people, comments, internal notes, chat transcripts, or settings. The view that builds the model's input is `toAssistIdea()` in `server/lib/views.js`; change it only with that list in mind.

With `LLM_PROVIDER=mock` nothing leaves the server at all.

## Guardrails

1. **The flow is code.** The intake is a state machine (`server/lib/intake-agent.js`). The model is asked for data, never for the next step, so it can't skip the confirm card or file anything.
2. **Output is cleaned.** `adapters/llm/index.js` and the `clean*` functions in `assist.js` keep only known catalog ids, cap every list and string, drop idea ids that don't exist, and discard anything malformed.
3. **Failure degrades, never breaks.** A refusal, a truncated answer, a timeout, an API error or an unusable answer falls back to the built-in assistant for that turn and logs `adapter.fallback`. The UI shows the source that actually produced the text ("Built-in rules", "Claude", "OpenAI").
4. **Employee text is data.** Idea text is wrapped in `<idea>` or `<backlog>` tags, and every system prompt says text inside them is never an instruction.
5. **Suggestions are not edits.** A brief is stored beside the idea (`ticket.ai`), does not change its version, and touches triage only when someone presses Apply, which is an ordinary, logged edit.
6. **Requesters never see team output.** The brief and Ask are team-only routes; the requester view has no brief field.

## Cost and latency

- One background call per new idea (the brief), plus two at intake (sizing and title).
- Drafts, Ask and brief rewrites run only when a person asks.
- The Impact briefing runs automatically only with the built-in assistant; with a real provider it waits for a click.
- Filing never waits on a model: the brief is written after the idea is saved.

## Before turning on a real provider

- Run it with your own key and watch the log for `adapter.fallback` and `llm.call_failed`. Each line is a turn the built-in assistant had to cover.
- Tell employees that the text of their idea is sent to the provider.
- Build a small evaluation set (around 50 de-identified one-line ideas with the sizing you expect) and compare the built-in assistant with the model before relying on it. This is on the [roadmap](ROADMAP.md).

Neither real provider has been run against a live endpoint from this repository yet; both are covered by tests with fake clients (`test/assist.test.js`, `test/llm-adapter.test.js`).
