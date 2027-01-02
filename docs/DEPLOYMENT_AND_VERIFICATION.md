# Deployment and verification

This guide describes the deployment files in this repository. It does not confirm that a particular hosting account or live deployment is configured.

- **Frontend (Vercel `gitcollab`):** root directory `client`, Vite build output `dist/`, and the SPA rewrite in `client/vercel.json`. Keep `VITE_API_BASE_URL` pointed at the existing API URL.
- **API (Render Free, Ohio):** root directory `server`, `server/Dockerfile`, start command `npm run db:migrate:deploy && npm run start`, health check `/health/ready`. Architecture jobs run as bounded API requests and require no Redis or background worker.
- The zero-cost Architecture path needs `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_EMBEDDING_MODEL` on the server. Keep the Gemini key off Vercel. With no Redis, rate limits are process-local and realtime delivery is single-instance.
- `start:demo` and the dedicated worker commands remain available for local use and legacy Redis jobs. GitHub event, integration sync, recovery, and optional notification workers are separate features; running them in production needs additional worker/queue infrastructure and is outside the zero-cost Architecture topology.

### Deployment files

The root `render.yaml` describes a separate Blueprint configuration and is not the zero-cost Architecture deployment described above. Review its resource types and region before syncing it; it includes Redis and worker resources. `Dockerfile.render` and `npm run start:demo` supervise the API and Redis-backed workers together, so they are not required for PostgreSQL-backed Architecture processing.

### Local Docker Compose

`docker compose --profile app up --build` starts PostgreSQL, Redis, the API, the client, and the GitHub, recovery, integration-sync, and RepoAtlas workers as separate containers. Add `--profile email` only when SMTP is configured and invitation email processing is wanted.

## Environment configuration

Set values and secrets in the hosting provider, not in a Docker build argument or the client bundle. GitHub, integration, and AI settings are required only for the corresponding features.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `JWT_SECRET` | Session token signing secret |
| `CLIENT_ORIGIN` | Allowed browser origin; Render's Blueprint points this to its web service URL |
| `APP_BASE_URL` | Public app URL used in links |
| `GITHUB_OAUTH_CLIENT_ID` | GitHub OAuth App client ID |
| `GITHUB_OAUTH_CLIENT_SECRET` | GitHub OAuth App secret |
| `GITHUB_OAUTH_REDIRECT_URI` | OAuth callback URL, ending in `/auth/github/callback` |
| `GITHUB_WEBHOOK_SECRET` | Signature verification for GitHub webhooks |
| `INTEGRATION_ENCRYPTION_KEY` | Encryption key for stored provider credentials; retain it across deploys |

The Render Blueprint generates `JWT_SECRET` and `INTEGRATION_ENCRYPTION_KEY`. Add GitHub OAuth and webhook values in Render after creating the services. Set the OAuth App callback URL to the deployed API's `/auth/github/callback` endpoint. The Render web service serves both the client and API from the same origin.

Project Analysis, Architecture enhancement, and knowledge embeddings use the centralized Gemini service. Configure `GEMINI_API_KEY`, `GEMINI_MODEL`, and `GEMINI_EMBEDDING_MODEL` on the server. Never expose the Gemini key to Vercel or the browser. Architecture itself does not require Redis or a worker; unrelated queue features still do.

Provider integrations and email notifications need their own OAuth or SMTP configuration. Missing optional credentials should leave those integrations unavailable; do not use production credentials in local development.

## Refresh tokens

Refresh tokens are stored as SHA-256 digests. Each sign-in starts one session, and every rotation stays in that session. Using a rotated or logged-out refresh token again ends that session. Other sessions of the same user keep working.

When a session ends, its access tokens stop working at once. Access tokens issued before the upgrade, or by an old instance, name no session. They work until they expire, at most 15 minutes. Old instances do not check whether a session has ended.

A temporary server failure during refresh keeps the user signed in, and the next request tries again. If the server replaced the refresh token but the reply was lost, that next try is refused and the user signs in again. Deploy the client before or together with the server. Tabs that are already open keep the old client code until they are reloaded.

### Upgrading to hashed refresh tokens

The migration `20261229_refresh_token_families` hashes the tokens that are already stored, so signed-in users stay signed in. Tokens rotated before the upgrade are not linked to their replacements. Replaying one of them is rejected but does not end a session.

Old instances cannot log in, refresh or log out once the migration has run. Keep the time they run beside it short.

### Rolling back the upgrade

Rolling back deletes every refresh token, because digests cannot be turned back into tokens. Everyone is signed out. Access tokens already issued keep working until they expire, at most 15 minutes.

1. Stop all new instances. When one starts, it runs `prisma migrate deploy` and applies the migration again.
2. Run this SQL on the database:

```sql
BEGIN;
DELETE FROM "refresh_tokens";
DROP INDEX "idx_refresh_tokens_family_id";
ALTER TABLE "refresh_tokens" DROP COLUMN "family_id";
ALTER TABLE "refresh_tokens" RENAME COLUMN "token_hash" TO "token";
ALTER TABLE "refresh_tokens" ALTER COLUMN "token" TYPE TEXT;
ALTER INDEX "refresh_tokens_token_hash_key" RENAME TO "refresh_tokens_token_key";
CREATE INDEX "idx_refresh_tokens_token" ON "refresh_tokens"("token");
DELETE FROM "_prisma_migrations" WHERE "migration_name" = '20261229_refresh_token_families';
COMMIT;
```

3. Deploy the previous version.

### If the migration fails

`prisma migrate deploy` does not wrap a migration file in a transaction. This file has its own, so a failure leaves the table as it was. The deploy log may show only `current transaction is aborted`. Later deploys stop with error `P3009` until the failed record is cleared. Fix the cause, then run this from `server/` with `DATABASE_URL` set to the affected database, and deploy again:

```sh
npx prisma migrate resolve --rolled-back 20261229_refresh_token_families
```

## Verification checklist

After deployment, confirm:

- [ ] `/` loads the GitCollab home page.
- [ ] A public route such as `/facebook/react` loads on a fresh navigation and browser refresh.
- [ ] A public issue route such as `/facebook/react/issues/1` loads its issue context.
- [ ] `/context` opens the issue context lookup.
- [ ] `/issues` and `/profile` show the GitHub sign-in path when signed out.
- [ ] GitHub OAuth completes and returns to the configured client origin.
- [ ] `/health/ready` returns `200` when PostgreSQL is ready.
- [ ] API logs show readiness and no secret values.
- [ ] If Redis-backed features are enabled, confirm their separate workers and Redis connection are healthy.
- [ ] Architecture generation succeeds for a public repository and the resulting snapshot identifies its commit.
- [ ] GitHub webhook deliveries are accepted only with the configured signature and do not create duplicate activity when redelivered.

For a focused local check, follow [the testing guide](testing.md). For RepoAtlas API access, AI fallback, and generation limits, see [repository architecture](repository-architecture.md).
