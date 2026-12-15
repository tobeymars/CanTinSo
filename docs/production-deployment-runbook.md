# CanTinSo — Production deployment and live PostgreSQL cutover

Status: **PREPARED, NOT DEPLOYED**. Do not expose student/guardian records or accept live writes until every go-live gate below is signed off.

## Architecture and trusted boundaries

- Frontend: Cloudflare Pages, root directory `school-food-safety-main`, build `npm ci && npm run build`, output `dist`, Node 22. Set **public** `VITE_API_BASE_URL=https://<api-host>/api/v1` before building.
- API: Railway, repository root directory `/cantinso-backend`, Dockerfile in that directory, Docker build, start process `node dist/main.js`, healthcheck `/api/v1/health`, port provided by Railway.
- Database: Railway PostgreSQL volume, **private network only** for API; use Railway's private connection variable as `DATABASE_URL`. No public database port except narrowly scoped, temporary migration access; remove after cutover.
- Secrets: Railway Variables (`JWT_SECRET`, `DATABASE_URL`, `CORS_ORIGIN`, optional `OPENAI_API_KEY` and `GOOGLE_ROUTES_API_KEY`). Never put secrets in `VITE_*`, git, screenshots or support messages.
- Configure `NODE_ENV=production`, `JWT_SECRET` random 32+ characters, `CORS_ORIGIN` exact HTTPS frontend origin(s), `JWT_EXPIRES_IN=8h`. **The API refuses startup with weak/default production secrets, missing database URL, or HTTP/wildcard CORS.**
- Cloudflare Pages: if using React Router deep links, test a hard refresh on nested routes. Pages typically falls back to `index.html` in SPA mode when no top-level 404 asset is published; verify actual behavior.
- Automatic pushes of unfinished commits to the live branch should be disabled in hosting settings until review and approval are established.

## Security audit required before public exposure

**Do not declare production-ready until these are complete:**

1. **Login protection:** add/test API-wide login and parent activation rate-limiting, anti-brute-force monitoring and alerting. Current auth controller exposes unauthenticated login and activation endpoints; no rate limiter was verified in code.
2. **Permissions:** test `SUPER_ADMIN`, `SCHOOL_ADMIN`, `UBND_ADMIN`, kitchen, warehouse, parent and staff identities against cross-school, cross-ward and cross-kitchen read/write attempts. Do not infer safety from UI filters.
3. **Seed/demo account:** verify `admin@cantinso.local` is removed/disabled and no users still have the seeded `ChangeMe123!` password. Never run `prisma:seed` on live data.
4. **Uploaded evidence:** confirm legal documents, photos, supplier attachments and inspection evidence are backed up (some are stored as bytes in PostgreSQL). Inspect personal-data retention and access checks.
5. **Session and transport:** HTTPS only, private DB, CORS exact, JWT expiration and emergency rotation procedure; check XSS risks because frontend stores bearer token in `sessionStorage`. Rotate JWT secret if it was exposed; rotation signs out all sessions.
6. **Operational integrations:** Hikvision uses local network IP, cloud API cannot directly reach it. Design an authenticated outbound gateway/VPN and test separately, **never expose camera administrative ports to the internet**.
7. **Operational validation:** frontend/backend builds, tests, migrations, real-device login, 8-step kitchen workflow, meal approvals, stock vouchers, no double inventory debit, multi-school reports. Verify roles for the boss and avoid write access if the requirement is observation only.
8. **Monitoring:** configure error reporting, database connection/volume alerts, healthcheck and an on-call contact; keep logs free of credentials and student PII.

## Source database backup (Windows / DBeaver)

1. Identify the **actual running PostgreSQL server** from the current backend's `DATABASE_URL`. Do not assume `localhost` points to the old database. Do not paste that URL into a chat.
2. Record `SELECT current_database(), current_user, version();`; check `npx prisma migrate status` locally and capture the migration list. Do not modify schema during baseline export.
3. In DBeaver select the production source PostgreSQL database -> **Tools -> Backup** (install PostgreSQL client tools if prompted); choose **Custom** archive and include all application schemas/objects/data. Or use a compatible PostgreSQL `pg_dump` client from an authorized terminal:
   ```powershell
   # Set PGPASSWORD securely outside scripts and command history.
   pg_dump -h SOURCE_HOST -p SOURCE_PORT -U SOURCE_USER -d cantinso -Fc --no-owner --no-acl -f E:\\backups\\cantinso_preflight.dump
   ```
4. Encrypt the dump at rest, retain at least two copies in separate restricted locations, document UTC export time and verify it is non-empty. **Never commit a .dump, .sql or customer data to GitHub.**
5. Perform a **restore rehearsal** into an *empty disposable PostgreSQL database* and compare row counts for `users`, `schools`, `students`, `meal_plans`, `inventory_lots`, `stock_vouchers`, `supervision_meals` (use actual DB object names from Prisma schema). Validate a safe read-only sign-in and file access. Never use `--clean` / `--create` on an occupied target.

## Railway preparation (no live data yet)

1. Connect repository `tobeymars/CanTinSo` to Railway. Create a new project, PostgreSQL and backend service. Set backend Root Directory `/cantinso-backend`. Railway's `railway.json` config path is relative to repository root if added later.
2. Add variables in Railway UI. Prefer a reference to the PostgreSQL service's **private** DATABASE_URL. Set secrets only in Railway. Generate `JWT_SECRET` using a cryptographic RNG/password manager.
3. Start with an **empty staging DB** to validate Docker build, API `/api/v1/health`, API CORS and login without uploading the real dump.
4. Use a one-off Railway shell or job for `npx prisma migrate status`. For a **brand-new empty database**, `npx prisma migrate deploy` initializes schema. For an imported live dump, first compare `_prisma_migrations` with the repo, and run `migrate deploy` only after approval; never use `prisma migrate dev` or `prisma db push` on production.
5. Deploy Cloudflare Pages from the same tested commit. Set root `school-food-safety-main`, production branch reviewed by owner, build command `npm run build`, output `dist`, Node 22, and **production** `VITE_API_BASE_URL`. Redeploy after changing the URL: this variable is compiled into frontend assets.
6. Attach HTTPS custom domains optionally. Verify `CORS_ORIGIN` exactly matches the actual browser origin (including `https://`; no trailing slash). Only the backend API is internet-facing, **not PostgreSQL**.

## Final cutover from existing live database

**Plan a maintenance window. No two writable databases.**

1. Announce downtime and put the old frontend/backend in maintenance/read-only mode; stop all writes (including scheduled integrations and external attendance ingestion).
2. After writes stop, take a **fresh final** source dump; record export finish time and counts, and independently verify the dump.
3. Restore to the new **empty** Railway PostgreSQL using compatible `pg_restore` (or DBeaver Tools -> Restore). Use a temporary secure admin connection only for migration; remove public DB access immediately afterward. Example for an *empty target database*:
   ```powershell
   pg_restore --no-owner --no-acl --exit-on-error -h TARGET_HOST -p TARGET_PORT -U TARGET_USER -d TARGET_DB E:\\backups\\cantinso_final.dump
   ```
4. Re-verify `_prisma_migrations` and business row counts. Confirm upload/evidence blobs and dependent storage as applicable. If source schema differs from the repo, stop; never blindly force schema changes.
5. Release backend with private DB URL; inspect healthcheck and logs without exposing secrets. Release frontend only when all role/scope security tests pass.
6. Validate boss account (read-only where possible) on iPhone/Android through mobile data; test dashboards, weekly menu, inventory reports, authorized school only, and that unauthorized actions fail.
7. Unfreeze updates on the new backend **only**, then monitor. Keep old DB unchanged, access restricted, and able to resume service if the cutover fails.

## Rollback

If validation fails **before cloud writes are enabled**, disable new frontend/API traffic, route users back to the preserved original backend/database and fix the issue. If new cloud writes have already happened, **do not just reconnect to the old DB**: this would silently lose newer records. Stop writes and reconcile new changes or restore an approved recovery point before opening again.

## Backups after go-live

Enable provider automatic backups/snapshots according to plan and retain independent encrypted `pg_dump` copies in controlled storage. Test a restore to a separate DB regularly. Define retention (e.g. daily, weekly, monthly) and RPO/RTO with data owner; confirm which features/backup schedules are actually included in the purchased Railway plan.

## Go-live checklist

- [ ] Owner approves the hosting environment, data processing, domain, access model and backup retention.
- [ ] Current database export AND separate restore rehearsal completed and signed off.
- [ ] No demo/seed account or known shared credentials.
- [ ] Strong JWT/CORS, HTTPS, login rate limiting, API school/role isolation, and upload validation checked.
- [ ] Local Hikvision integration has a separate safe cloud approach or is explicitly excluded.
- [ ] GitHub CI checks passing for the exact deployment commit and test cases reviewed.
- [ ] Backend healthcheck passes; frontend API URL is correct from **mobile data**, not merely office Wi-Fi.
- [ ] Final maintenance export, restore, counts, migrations and smoke tests signed off.
- [ ] Rollback owner, timing and communications agreed.
- [ ] Backups, alerts, cost limits and production monitoring active.

## References

- Railway monorepo: https://docs.railway.com/deployments/monorepo
- Railway PostgreSQL/private access: https://docs.railway.com/databases/postgresql
- Railway backups: https://docs.railway.com/volumes/backups
- Cloudflare Pages build: https://developers.cloudflare.com/pages/configuration/build-configuration/
- PostgreSQL dump/restore: https://www.postgresql.org/docs/current/app-pgrestore.html
