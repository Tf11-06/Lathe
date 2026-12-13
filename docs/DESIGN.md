# Design system

How Lathe looks and behaves. Tokens are in `public/css/tokens.css`, components in `public/css/app.css`, and all copy in `shared/strings.js`.

## Principles

- **Quiet tool, loud numbers.** The interface is paper, ink and hairlines. The only things given size and weight are hours a year, because that is what the product ranks by.
- **One accent, with a job.** Green marks what is live, selected or returned (the active page, a selected card, shipped hours, the assistant's suggestions). It is never decoration. Primary buttons are ink, not accent.
- **Flat at rest.** Nothing has a shadow unless it floats: menus, dialogs, the drawer, a dragged card.
- **Status is always text.** A stage or a reply clock is a word with a dot; colour only reinforces it.
- **The assistant is labelled, not dressed up.** A small spark icon and the name of the source that produced the text ("Built-in rules", "Claude"). No gradients, no glow, no chat bubble personality.
- **"Idea", never "ticket"** on the requester side.

## Type

IBM Plex Sans for everything, IBM Plex Mono for ids, hours, counts and formulas (tabular figures). Plex comes from engineering drawings and machine labels, which suits a product named after a machine tool and built around measured numbers. Both are self-hosted from `@fontsource`, served at `/vendor/fonts` under neutral file names (`sans.woff2`, `mono-*.woff2`), with no CDN.

| Use | Size |
|---|---|
| Meta, labels, badges | 12px |
| Card text, table cells | 13px |
| Base UI | 14px |
| Chat, card titles | 15 to 16px |
| Page titles | 22px, weight 600 |
| Headline figures | 30px mono, weight 500 |

## Spacing, radius, elevation

- **Spacing:** 4, 8, 12, 16, 24, 32, 48.
- **Radius:** 5px badges, 8px controls and cards, 12px panels and dialogs, full pill for chips only.
- **Controls:** 34px high; 28px for dense rows.
- **Elevation:** `--shadow-pop` for menus, dialogs and toasts; `--shadow-drawer` for the drawer.

## Colour tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--bg` | #F6F5F1 | #101214 | Page, side rail |
| `--surface` | #FFFFFF | #181B1E | Cards, inputs, drawer |
| `--surface-2` / `-3` | #EFEEE9 / #E7E5DF | #1F2326 / #272C30 | Columns, hover, tracks |
| `--border` | #E1DFD8 | #2A2F34 | Hairlines |
| `--border-strong` | #8A877E | #707780 | Control borders (3:1) |
| `--text` / `--text-2` / `--text-3` | #17191C / #55585D / #6D7075 | #ECEDEE / #A9AFB5 / #8B9198 | |
| `--ink` / `--on-ink` | #17191C / #FFFFFF | #ECEDEE / #101214 | Primary buttons, own chat bubbles |
| `--accent` | #0B7A63 | #3EC9A4 | Live, selected, returned |
| `--warn` / `--danger` | #8F5400 / #B3261E | #F0B95B / #FF8A80 | Owe a reply / overdue |
| `--note-*` | amber | amber | Internal notes |

Each stage has a dot colour (`--stage-*`). `[data-theme=contrast]` uses black on white with black borders, and `forced-colors` adds system-colour outlines.

## Layout

- **Shell:** a 232px side rail (mark, company, navigation, assistant and demo chips, account menu) and a main column with a 52px top bar (search/ask, inbox). Below 860px the rail becomes a top strip of icons.
- **Pages:** 760px for reading and forms (New idea, My ideas, Settings), 1120px for Impact, full width for the pipeline.
- **Drawer:** 540px, fixed right, full width on phones. At 1500px and wider the board makes room beside it.

## Components

- **Pipeline:** one line of totals under the title (not tiles); "owe a reply" is a filter toggle. Board and List are two layouts of the same filtered set.
  - **Card:** title (2 lines), `#id · department · age`, hours, effort size, reply clock while no reply has gone out, a reply icon when the requester answered, assignee initials.
  - **List:** sortable by stage, hours, payback and age.
- **Drawer, top to bottom:** editable title; stage and assignee; hours with the formula written out and the payback line; triage brief; sizing; triage (effort, repeatability, systems); description; similar ideas; tabs for replies and notes, transcript, activity.
  - **Triage brief:** accent rule on the left; summary, approach, a suggestion block with Apply, questions with "Draft a reply with these", risks; source and age in the header.
  - **Composer:** Public reply / Internal note switch. Internal tints amber and says who sees it. "Draft reply…" fills the box; nothing posts until Post.
- **Chat:** assistant text sits flush left under its name; the requester's words are ink bubbles on the right. Quick replies appear only under the latest message. The confirm card shows the title, the hours figure, each answer with "change", and any similar idea of their own.
- **Impact:** a five-cell KPI strip, a cumulative bar trend (the month's addition in accent on top of what was already in service), the briefing, backlog by stage, and a department table with requested and shipped bars. Every chart has a table equivalent for screen readers.
- **Single sign-on screen:** the mark, the company, one large primary button ("Sign in with …"), and a notice when the provider sent an error.
- **Department picker:** the same card on first sign-in; a dialog from the account menu afterwards.
- **Merge:** a "Merge into this" button on each similar idea, and "Merge into idea #" for any number, both confirmed in a dialog that says what the requester will see. A merged idea shows an amber notice linking to the original; the original lists "Also wanted by", and its card carries an accent "+N" tag.
- **Following and withdrawing (My ideas):** an accent "Following" tag and a quiet notice explaining why; "Withdraw idea" sits apart at the bottom, behind an inline confirm.
- **Measured hours:** a field under the hours block once an idea ships, with "Measured … against an estimate of …" beneath it.
- **Command palette (Ctrl/⌘K):** pages, ideas by number or words, and for the team "Ask". The answer appears above the list with linked ideas and a line saying what it was based on.

## States

| View | Loading | Empty | Error |
|---|---|---|---|
| Chat | "{assistant} is thinking…" | Greeting and three starters | Inline error and Retry; a lost session restores the text |
| My ideas | Skeleton | "No ideas yet…" and a button | Message and Retry |
| Pipeline | Skeleton | Column: "Nothing here"; filtered: "No ideas match…" and Clear | Message and Retry |
| Move | Optimistic | | Snaps back with a toast; 409 refreshes |
| Triage save | | | Toast, then the drawer reloads |
| Brief | "Working…" | "No brief yet" and Write brief | Toast |

## Keyboard and accessibility

- Skip link; landmarks for navigation and main; one `h1` per page.
- **Cards:** focusable with a full `aria-label`. Enter opens. Arrows move between cards and columns. **Shift+← / Shift+→ moves the card**, announced in a live region. The drawer's stage select is the touch and screen-reader path.
- Esc closes the drawer, a dialog, a menu or the palette, and focus returns to where it was.
- The chat log is `role=log`; the palette is a combobox with a listbox.
- Text contrast is AA in every theme; motion is off under `prefers-reduced-motion`.

## Responsive

Checked at 375, 800, 1280 and 1440px. Below 860px: the rail becomes a top strip, two-column forms stack, and the board becomes a stage picker plus one list. Below 560px: navigation shows icons only and the KPI strip is two columns.
