# Instructions for Agents

Read this file first. It contains repo-wide rules that should not be hidden in path-specific
guidance. It is the only file of its kind — there are no per-stack variants, so a convention that
bites belongs here, in the relevant ADR/FDR, or in a comment at the code it governs.

`CLAUDE.md` is a symlink to this file. Edit `AGENTS.md`; tools refuse to write through the link.

## Where Context Lives

- [README.md](README.md) — general project overview.
- [CONTEXT.md](CONTEXT.md) — current project state (built / in flight / deferred). Read it first
  to orient.
- [docs/adr/INDEX.md](docs/adr/INDEX.md) — Architecture Decision Records: *why* the cross-cutting
  architecture is the way it is (context, decision, consequences).
- [docs/fdr/INDEX.md](docs/fdr/INDEX.md) — Feature Decision Records: *what* each feature does
  behaviorally and the design decisions behind it. Citations flow FDR → ADR only.
- [docs/GLOSSARY.md](docs/GLOSSARY.md) — canonical vocabulary (UI / Product / Access / Backend).
- [docs/TODO.md](docs/TODO.md) — the open remediation backlog; findings keep their numbers. Closed
  work lives in git history.
- [docs/runbooks/](docs/runbooks/) — operational procedures for the day something is broken. Prose
  aimed at a person under pressure, not architecture; the *why* still belongs in an ADR/FDR.
- `.agents/skills/**` — workflow skills. Use them when the task names one or clearly matches one,
  especially `live-verify` and `doc-checkup`. `security-audit` is the manual whole-codebase audit;
  the per-PR security pass lives in `pr-checklist`.

## Project Status

- Self-hosted household dashboard app — a "household operating system": shared where coordination
  matters, private where personal space matters, modular in layout. Monorepo: `backend/`
  (FastAPI/Python) + `frontend/` (React/TypeScript).
- **Do not infer the deployment posture from the domain.** The product is household-shaped; the
  deployment is not private. One instance is public on the internet with registration open to
  anyone holding a verifiable email, at modest scale on one backend worker today.
- **Scaling readiness is wanted, in both directions.** Adding a replica should be a config change,
  not a rewrite — so shared state, fan-out and limits belong on that footing even while the stack
  runs one. Replicas are the axis, not uvicorn workers, which break metrics collection outright.
  Don't propose deferring this work.
- Abuse, enumeration and data-privacy findings get no small-deployment discount — "only a logged-in
  user can reach it" is not a mitigation when anyone can sign up.

## Prime Directives

- Prefer simple, clear changes over clever abstractions.
- Build the common path. Code a rare case only if its failure loses or corrupts data; one that
  fails safe is written down as a tradeoff in the FDR instead.
- Before coding anything beyond a one-file fix, list the cases it handles and the ones it leaves
  alone, and get the user's OK. A case found while building goes on one list or the other by the
  user's call, never silently into the code.
- Python docstrings are [PEP 257](https://peps.python.org/pep-0257/), enforced by Ruff's
  `D2`/`D4` rules; exported TypeScript uses [TSDoc](https://tsdoc.org/)-style `/** */` blocks.
  Write one when a symbol is public API, of nontrivial size, or non-obvious — not to restate a
  name and signature.
- Comments explain *why*, never *what*. Don't restate the types; do record invariants, lifecycle
  behavior, and what a call raises when a caller must handle it.
- **Hard cap: three lines per comment.** Being a genuine *why* is no exemption — length is its own
  rule. Longer means the rationale belongs in an ADR/FDR: write it there and link it.
- Keep change history out of comments. No "this used to…", no finding or ticket numbers. Durable
  rationale belongs in the ADR/FDR; how a change came about belongs in the commit body.
- Keep tests and documentation up to date when changing behavior.
- Run verification that would actually catch a regression in the area touched, and never claim
  full verification when only a partial signal was run.
- Never silence a lint, type, or build warning as a routine fix. Fix the cause; discuss rare
  scoped exceptions before adding them.
- Never log bearer credentials: verification and reset URLs, session or CSRF tokens, invite codes,
  or password material.
- Name roles, not identities. Outward text — docs, code, comments, commit messages, PR bodies —
  carries no personal names or emails, no hostnames, and no deployment-platform branding (its
  plugin names and share paths included): "the prod host", "the maintainer". The LICENSE line and
  the repository's own URLs are the deliberate exceptions. Another product cited as precedent
  goes the same way: the reason has to stand without it. Sweep by discovery — mid-sentence
  capitals and external link domains — not by grepping names you already suspect.

## Hard Rules

Standing user constraints. Do not violate these.

- Confirm before commit **and** before push — the user reviews the files first, every time.
- **Work on a branch and open a PR. Never commit to `main` directly.** A `pre-push` hook refuses
  it, because the plan cannot enforce it: branch protection needs a public repo or GitHub Pro.
- Group commits logically: batch related work into coherent commits, don't micro-commit, don't
  lump unrelated changes together.
- **Commit at the end of a coherent unit, not as each piece arrives.** Work, show the diff, adjust,
  then commit by logical separation. Splitting on the order a conversation happened to arrive in is
  how a four-commit branch becomes seven. A commit fixing a defect another commit in the same
  unmerged branch introduced is an amend — pushed or not, a reviewer should never meet a bug and
  its fix in one PR.
- Use Conventional Commit messages (`type(scope): description`, hook-normalized and enforced).
  The **PR title** is Conventional too — a squash merge keeps it as the subject on `main`, and no
  CI gate checks it, so verify it by eye before merging. Never add a
  `Co-Authored-By` or attribution trailer.
- Never run `docker compose down -v` — it wipes the database volume. Target volumes by name if one
  must be removed.
- Prod is behind Cloudflare. A static asset not updating after a deploy means purge the Cloudflare
  cache first, not rebuild.

## Commits & PRs

- Run the `pr-checklist` skill **before opening a PR and again before asking for a merge**. It owns
  the required body shape and the docs/ADR/FDR sweep, so a hand-written body drifts from house
  standard without it. `.github/pull_request_template.md` prefills the same headings; change the
  two together.
- Open full, ready-for-review PRs. Draft only when explicitly asked.
- CI runs on every PR to `main`, and merging is what publishes images. Check CI after opening and
  fix failures that are regressions from `main`.
- Deploying is [docs/runbooks/deploy.md](docs/runbooks/deploy.md): merge, wait for the publish,
  then **check for updates and update** the stack in the host's compose UI. Production is driven
  through that UI, not `docker compose` on the host.

## Tooling

```sh
make test        # all tests (backend pytest + frontend vitest + typecheck)
make typecheck   # type checks only (backend ty + frontend tsc --build)
make contracts   # regenerate the frontend API contract from the backend schema
make lint        # backend Ruff + frontend Biome
make format      # format both sides
make dev-up      # start all services (Docker Compose)
make migrate     # run Alembic migrations
make audit       # dependency CVE audit (osv-scanner, both lockfiles)
```

- `/live-verify` runs the real production images in a browser — the only check that sees a blank
  page, a stray refetch, or a serving/caching fault. Run it for a change a user can see or one to
  how the app is built and served; any other frontend change rests on its tests and CI. After a
  deploy, verify the live site from outside with [docs/runbooks/deploy.md](docs/runbooks/deploy.md),
  read-only.
- Backend integration tests need PostgreSQL: either a Docker socket (Testcontainers) or
  `TEST_DATABASE_URL` pointing at a dedicated test database. `make test-unit` needs neither.
- The CI audit fails only on an advisory the change itself introduces; one published against what
  `main` already ships is a warning there, and Dependabot's alert and security PR are its fix.
  `make audit` is the full scan.
- CI runs lint, tests, `ty` type checking and the frontend build on every push and PR — except
  docs-only changes (`docs/**`, `**.md` at any depth), which skip it. On a PR touching only one
  side, the other side's job is skipped. Keep it green.
- Six guards are backend tests that read frontend source, so a frontend-only change can fail
  them; Repo checks runs them for either side. Run `make test` before a PR.
- MCP servers are declared once per tool — `.mcp.json` for Claude Code, `.codex/config.toml` for
  Codex. Nothing syncs them; change both or one agent silently loses the server.

## Architecture

- `backend/` — Python 3.14+, FastAPI, SQLAlchemy 2.0 (async), Alembic, PostgreSQL 17.
  `frontend/` — React 19 + TypeScript, Vite, Tailwind CSS, Zustand, react-grid-layout v3.
  Infra — Docker Compose (dev + prod), Caddy (prod), `uv` and `npm`.
- **Valkey** holds the rate-limit windows and the SSE fan-out stream — nothing durable, and both
  consumers keep serving without it. `REDIS_URL`, `redis://` and redis-py keep their names on
  purpose: they name the protocol. Don't "fix" that.
- **Sharing**: dashboards are shared with users (viewer/editor, owner = creator); lists and
  calendar events **inherit** access from the dashboard they belong to, so their
  `/shares` endpoints are deliberate 409 stubs.
- **Delete boundary**: dashboards, lists and calendar events are recoverable; list items,
  widgets and calendar tags are removed outright. Every tombstone has an endpoint that clears it
  ([ADR-007](docs/adr/ADR-007-soft-delete-boundary.md)).
- **Auth**: one opaque session cookie resolved against a `sessions` row on every request, plus an
  `Origin` check and CSRF double-submit. No JWT, no refresh token, no localStorage tokens
  ([ADR-002](docs/adr/ADR-002-httponly-cookie-csrf.md),
  [ADR-003](docs/adr/ADR-003-first-class-sessions.md)).
- **Real-time**: SSE, one multiplexed connection per tab, fanned out by user; a lost frame is
  repaired by the reader's resync rather than retried
  ([ADR-004](docs/adr/ADR-004-sse-over-websocket.md)).
- **API contract**: the backend's OpenAPI document is authoritative; the frontend's types are
  generated from it (`make contracts`, committed, CI fails on drift). Never hand-write a client
  DTO.

## Which Rules Fail the Build

Most rules in this file are judgment you are trusted with. These fourteen are not — each has a test
that fails CI, and its failure message tells you what to do. Everything else here is guidance,
so if you are wondering whether a convention bites, this table is the answer.

| Convention | Guard | Why |
|---|---|---|
| Mutating routes carry `@limiter.limit` | `test_rate_limit_coverage.py` | [ADR-013](docs/adr/ADR-013-rate-limit-cf-connecting-ip.md) |
| Auth rejections raise `auth_failure(...)` | `test_auth_failure_coverage.py` | Below, *Backend Principles* |
| Fan-out goes through `commit_and_broadcast` | `test_sse_choreography_coverage.py` | [ADR-015](docs/adr/ADR-015-sse-write-choreography.md) |
| `changed_fields` stays inside its vocabulary | `test_changed_fields_coverage.py` | [FDR-008 §10](docs/fdr/FDR-008-realtime-sse.md) |
| A labelled metric pre-creates its children | `test_observability_coverage.py` | Below, *Backend Principles* |
| Every activity type has feed copy + a category | `test_activity.py` | Below, *Frontend Principles* |
| Node is pinned once, in `.nvmrc` | `test_toolchain_coverage.py` | — |
| `react-resizable` tracks react-grid-layout | `test_frontend_pin_coverage.py` | — |
| The grid the client renders is the one the API validates | `test_grid_basis_coverage.py` | [ADR-009](docs/adr/ADR-009-canonical-layout-mobile-projection.md) |
| A container-scoped variant has an `@container` | `containerQueryCoverage.test.ts` | Below, *Frontend Principles* |
| A hand-written `@container` rule names a class that declares one | `test_css_container_coverage.py` | Below, *Frontend Principles* |
| The header reserve is released where the floating menu button hides | `hamburgerReserveCoverage.test.ts` | Below, *Frontend Principles* |
| `--breakpoint-nav` is the sum of the terms it is derived from | `test_nav_breakpoint_coverage.py` | Below, *Frontend Principles* |
| No text is set below 11px | `textSizeCoverage.test.ts` | — |

These guards read source, so a refactor can make one **pass having checked nothing**, which looks
exactly like a satisfied one. A guard that discovers what to check must fail when it discovers
nothing (`empty_parameter_set_mark = "fail_at_collect"`), router sources are enumerated through
`backend/tests/conventions.py`, and a scrape matches the exact shape it means.

## Backend Principles

- Every non-GET route needs `_csrf: None = Depends(require_csrf)` **and**
  `@limiter.limit(WRITE_LIMIT)` with a `request: Request` parameter. Both are per route: slowapi
  cannot see through included-router nesting, and neither can an audit over `app.routes`.
- A route creating a row in a table with no retention horizon takes `assert_under_quota(...)` first.
  Counts include trashed rows on purpose ([ADR-020](docs/adr/ADR-020-resource-quotas.md)).
- Reject an authentication attempt with `raise auth_failure(...)`, never a bare `HTTPException`.
  Authorization refusals are a different thing and stay out.
- Child resources reach access through `load_dashboard_access` / `list_accessible_dashboard_ids`,
  which filter trashed dashboards. Querying a child table directly breaks that invariant.
- Commit and announce a dashboard-scoped write with one `commit_event(...)` call, last, after every
  change is staged; a write to the dashboard itself, layout and widgets included, uses
  `commit_dashboard_event(...)`, which carries its version. A write that also notifies someone
  builds its frames *before* `commit_and_broadcast(...)`, addressed with `dashboard_fanout(...)`.
  Never `manager.broadcast`.
- **Anything reaching Valkey degrades; it never fails the request**, and says so with a metric.
- A new **labelled** metric names its children at import, or `increase()` reports 0 through the
  first event it counts. Only a genuinely unbounded label (route) is exempt.
- `log_event(...)` and `stage_notification(...)` only `db.add` — the unit of work owns the single
  commit. Usually that is the route; a route may instead hand a whole unit to a background task
  that opens its own session, as the retention reaper and `services/auth_email.py` do.
- A write that changes `dashboard.layout` — a layout save, adding or removing a widget — needs the
  dashboard row lock and a `dashboard.version` bump; `PUT /layout` 409s on a version mismatch. A
  widget config patch takes neither ([FDR-003 §5](docs/fdr/FDR-003-widgets.md)).
- Adding a table with a `dashboard_id` or `users` foreign key means adding it to the matching
  sweep in `services/retention.py`, and deciding in `services/accounts.py` whether an account
  deletion removes its rows or leaves them naming the tombstone. Most of those FKs don't cascade,
  so a missed one either outlives the purge or rolls back the whole tick; a deletion never removes
  the user row, so a missed one there fails silently instead.
- A new model module must be imported in `alembic/env.py` and needs its own hand-authored
  migration; the test schema is built by `alembic upgrade head`.
- Any test touching Postgres must go through the `test_database` fixture, or it is auto-marked a
  unit test and runs without a database.

## Frontend Principles

- Zustand `stores/` hold app and session state; list, calendar and agenda data live in
  `resources/*` — on `createScopedQuery`, or `occurrenceStore` for calendar occurrences. Don't put
  resource data in a store.
- A mutation's response is the truth — apply it, never refetch it. A GET right after your own
  successful write is a bug. The sanctioned refetches are 409 divergence, server-derived data the
  client cannot compute, and someone else's change arriving via a non-echo SSE event.
- A new entity type needs both its event names in `hooks/useSSE.ts` and a `handleXResourceEvent`
  router in `resources/*`. Miss either and the UI silently goes stale.
- The echo check consumes, so ask once at the router and pass the verdict down. Suppressing an
  echo obliges you to patch whatever the refetch would have refreshed.
- A wire vocabulary the client branches on — `changed_fields`, resync `scopes` — is closed and
  generated from the backend enum, and an unrecognised value must **widen** the response: refetch,
  don't suppress.
- A new activity event type needs a `formatActivityEvent` case **and** a place in one of
  `ACTIVITY_CATEGORIES`, or it renders as a raw string and no filter can reach it.
- `isOwnFeedActivity` is the only gate on live activity appends, and must keep answering exactly
  what `GET /api/activity` would, or the next reload silently deletes the row.
- A new resource cache calls `registerResourceReset(...)` at module scope, beside the cache it
  clears. `stores/auth.ts` calls the registry, not each reset by name.
- A widget responding to its own size uses a CSS container query for spacing, type and visibility;
  only what CSS cannot decide (how many rows fit, a number react-grid-layout needs) earns a
  `useContainerSize`. The variant's ancestor must declare `@container`, which jsdom cannot see.
- A pixel constant standing in for a class belongs in the file that writes the class; apart, the
  two drift with nothing to catch it.
- The sidebar has **two** states: a labelled rail, and off-canvas below `nav:`. `--breakpoint-nav`
  is a derived sum, not a picked number, and a page header applies `PAGE_HEADER_RESERVE` rather
  than spelling the reserve out again.
- Only `401` means logged out. Not `403`, which is the permission layer, and never a `5xx`,
  timeout or network rejection.
- `apiFetch` is the only network entry for `/api`; every success body goes through
  `parseJson(res, Schema)`. Retries are GET-only, for echo suppression rather than idempotency.
- Validate forms through `ui/FormField`, or `ui/ErrorMessage` tied to the field, never a toast.
  Modals go through `ui/Dialog`, row actions through `ui/OverflowMenu`, and a rename in place
  through `useInlineRename`.
- Anything a module schedules must be cancellable and cancelled in `test/setup.ts` — a worker is
  reused across files, so an uncleared timer keeps its store alive for the rest of the run.

## Testing Judgment

- Pick the lowest test layer that exercises the change, but do not stop below the layer where the
  bug could occur.
- While iterating, run the test files you touched. Run the full `make test` once before pushing;
  CI runs it again on every push.
- If a change alters *how* a result is produced rather than *what* it is, asserting on the result
  proves nothing. Assert on the mechanism — `getState` rather than the DOM, a call counter rather
  than the response body.
- Prove a test by breaking the thing back: stash the change, watch it fail, restore. Restore by
  reversing the edit or with `git stash pop` — never `git checkout <file>` while the real change is
  uncommitted, which destroys the work it sat on.
- **Break the boundary, not just the rule.** Flipping `>=` to `>` is a different mutation from
  deleting the comparison; test the value the comparison turns on.
- **A closed port is not an outage.** `connection refused` returns instantly where a downed host
  blackholes. Stop the real service, or assert on the setting that bounds it, not the clock.
- A number going into a doc must be the reproducible one — what the process holds, not what one
  sample happened to say.
- Argon2 runs at its **minimum** cost across the backend suite; take the `production_argon2`
  fixture to assert on the real profile.

## Documentation Updates

- A feature landing or being deferred → fold its *current behavior* into CONTEXT.md, in a line
  or two with a link. It is a snapshot, not a changelog, and not where reasons live.
- A cross-cutting decision → an ADR (`adr` skill); one local to a feature → its FDR, rewritten in
  place with **Last reviewed** bumped (`fdr` skill). Supersede rather than delete.
- A coined or renamed term → `docs/GLOSSARY.md` (`glossary` skill).
- A backlog finding shipping or being deferred → update `docs/TODO.md` in the same change. The
  execution detail lives in the commit; don't reproduce it in a doc.
- A new repo-wide standing rule → this file, in a line or two. A gotcha belongs at the code it
  governs or in its FDR; this file is a loose guide, not a ledger.

## Git Hooks

`make hooks`, once per clone, installs [pre-commit](https://pre-commit.com/) for every stage:
lint and secret scanning on commit, Conventional Commit enforcement on the message, and a
pre-push that refuses a push to `main`.
