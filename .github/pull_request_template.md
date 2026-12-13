## What changed

<!-- One or two sentences. Link the issue if there is one. -->

## Why

## How it was checked

- [ ] `npm run check` passes
- [ ] `npm run smoke` passes
- [ ] `npm run e2e` passes
- [ ] UI changes checked in a browser at 375px and 1280px, light and dark, keyboard only (or: no UI change)

## Rules

- [ ] Requesters still receive nothing beyond `toSubmitterView` (or: no response shape changed)
- [ ] Assistant output is still cleaned before it is stored or shown (or: assistant untouched)
- [ ] New copy is in `shared/strings.js`; no real names or data anywhere
- [ ] Stored shape unchanged, or `SCHEMA_VERSION` bumped with a migration and a test
- [ ] README, `docs/` and CHANGELOG updated where they describe this
