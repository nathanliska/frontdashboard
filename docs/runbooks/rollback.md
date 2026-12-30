# Runbook: Rolling Back a Deploy

For when a deploy shipped something broken and the fastest fix is the previous build. This is an
image swap — it does **not** undo a migration, and after one the old build needs a step first. Read
[the migration warning](#the-migration-warning) before running it.

## What makes this possible

CI tags every build on `main` twice: the mutable `latest` and an immutable `:<short-sha>`. Moving
`latest` leaves its predecessor unnamed, so the sha tag is the only durable handle on a previous
build. Both images are pushed at `:<short-sha>` before either `latest` moves, and nothing is
published unless the whole suite is green — so the build you roll back to passed the same gates as
the one that replaced it.

**This is not retroactive.** Only builds published to GHCR carry usable sha tags; anything older
has no target and still has to be rebuilt from its commit.

## Roll back

1. **Find the sha you want.** `git log --oneline` — the tag is the short sha of the commit the
   image was built from. The one you want is usually the deploy before the bad one.

2. **Pin it** in the prod compose. Both images move together — a frontend and backend from
   different commits is the one runtime failure the contract gate cannot catch
   ([ADR-018](../adr/ADR-018-generated-validated-contracts.md)).

   ```yaml
   backend:
     image: ghcr.io/nathanliska/frontdashboard-backend:abc1234
   frontend:
     image: ghcr.io/nathanliska/frontdashboard-frontend:abc1234
   ```

3. **Update the stack** in the host's compose UI — the same action as a deploy. The tags changed, so
   that is what it pulls and recreates against. Nothing here is driven from a shell on the host:
   this repo's compose file and `.env.prod` are not the ones the box runs.

4. **Verify from outside.** Document served with `Cache-Control: no-cache`, the bundle it names
   answers `200 text/javascript`, `/api/health/ready` answers `200`.

5. **Un-pin once fixed.** Put the tag back to `latest` when the fix ships, or the next deploy will
   appear to do nothing. If you reset the database version, set it back first.

## The migration warning

**Rolling the image back does not roll the database back, and the old build will not start against
a newer database.** Its startup `alembic upgrade head` exits with `Can't locate revision identified
by …` when the database names a migration it does not contain. That holds for every migration, however
harmless, so look before touching the image:

```sh
git diff --name-only --diff-filter=A <old-sha> <bad-sha> -- backend/alembic/versions/
```

Nothing listed: there is no migration to deal with. Otherwise read each one, because what it did
decides the way back.

- **Additive** (new nullable column, new table, or a trigger discarding only writes older code never
  relied on). The common case, and safe: the old code ignores what it does not know. Reset the
  version as below, then roll back.
- **Rewrote existing rows** — rescaled a coordinate, renormalized a value. The old build starts once
  the version is reset, but the *data* no longer means what it reads it as, and it will reject or
  misdraw rows it wrote itself. Go forward instead.
- **Dropped or renamed** something the old code reads. The old code will fail against the new schema.
  Rolling back makes things worse, not better.

For the last two the honest path is forward — fix and deploy again — or a restore, which is
[its own runbook](database-restore.md).

### Resetting the version, for an additive migration

This changes only the number the database reports. The new tables and columns stay, and so does
everything people put in them.

`<db-container>` is the Postgres container the backend's `DATABASE_URL` points at, and the user and
database names are the ones in that URL. This repo's compose files do not define it.

1. **Stop the backend.** It re-runs its migrations on every start, so a crash-looping one could move
   the version forward again after you reset it. Updating the stack starts the old build.

   ```sh
   docker stop frontdashboard-backend
   ```

2. **Read the current version**, and note it:

   ```sh
   docker exec <db-container> psql -U <user> -d <database> \
     -c "SELECT version_num FROM alembic_version;"
   ```

   If it is not the `revision` of any file listed above, the migration never applied. Leave the
   version alone, now and when un-pinning, and just roll back.

3. **Set the old one**, then go back to [the rollback](#roll-back) and update the stack. It is the
   `down_revision` that is not itself the `revision` of another listed file; the list is not in
   migration order.

   ```sh
   docker exec <db-container> psql -U <user> -d <database> \
     -c "UPDATE alembic_version SET version_num = '<old-revision>' WHERE version_num = '<noted-revision>';"
   ```

   It should answer `UPDATE 1`. On `UPDATE 0` nothing changed: the version is not the one you noted,
   so read it again.

4. **Set the noted one back** with the two revisions swapped, just before un-pinning. Skipped, the
   fixed build re-runs the migration and exits on `already exists`, having changed nothing. The fix
   has to keep the migration file: if it was reverted away, leave the old revision set.

`alembic downgrade` also lets the old build start, but it drops the new tables and columns with
their contents, so it is not the way to do this.

## Cloudflare

Asset filenames are content-hashed, so a rollback serves an `index.html` naming the *old* bundles,
which the rolled-back image still contains. The document itself is `no-cache`, so no purge is
needed. If an asset looks stale anyway, purge the Cloudflare cache — never rebuild.
