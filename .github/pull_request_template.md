## Why

<!-- The problem, and what should be true instead. -->

## What changed

<!-- One bullet per change — what it does now, not a walk through the diff. -->

-

## Compatibility

<!-- Delete what does not apply, and the whole section if only the first line survives. -->

- No behavior change for existing clients.
- Migration included — additive: an image rollback keeps the data, after resetting the database version.
- Migration included — it rewrites existing rows, so an image rollback is not safe on its own.
- Migration included — destructive, so it is not.
- API contract regenerated (`make contracts`) and committed.
- Touches auth, sharing, SSE audience or the retention sweeps.

## Test plan

<!-- `command — result, with numbers`, and anything still unverified. Screenshots of the rendered
     states if this changes UI — drag-dropped, never committed to the repo. -->

-
