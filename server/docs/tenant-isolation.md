# Tenant isolation and security tests

Workspace authorization is enforced in the server. A signed-in identity comes from the verified access token; workspace membership and resource scope are checked on each protected route. A workspace ID supplied by a caller selects context but does not grant access.

## Authorization boundaries

For workspace-scoped operations, the server must:

1. Authenticate the caller and derive the user ID from the verified session.
2. Resolve workspace membership and role on the server.
3. Validate the requested resource belongs to that workspace and, where relevant, the requested project.
4. Apply the route's permission and business rules before reading or changing data.

Connected GitHub repository routes add repository membership checks. Workspace membership alone does not grant access to a connected repository. Public GitHub repository routes have separate route-level rules and must not be treated as private-repository access.

## Test coverage

The database-backed suite includes the security, token, audit, workspace, and task tests under `tests/security` and `tests/`. It exercises cross-workspace reads and writes, role checks, invalid identifiers, refresh-token replay, and rejected operations that must leave data unchanged. The suite is part of `npm run test:integration`.

The test bootstrap is `tests/setup.ts`. It refuses to run unless `DATABASE_URL_TEST` points to PostgreSQL database `gitcollab_it_20261226_01` over loopback, and it verifies the PostgreSQL and client addresses before clearing test rows. Never point it at a development, shared, or production database.

## Run safely

Create a disposable local database named `gitcollab_it_20261226_01`, then run these commands from `server`. Replace the placeholders with credentials for that local database only; URL-encode reserved characters in the password.

```powershell
$env:DATABASE_URL_TEST = "postgresql://<local-user>:<local-password>@127.0.0.1:5432/gitcollab_it_20261226_01"
$env:DATABASE_URL = $env:DATABASE_URL_TEST
npx prisma generate
npx prisma migrate deploy
npm run test:integration
```

Do not use `prisma db push` for this test setup. The migrations in `server/prisma/migrations` are the schema source of truth. For complete prerequisites and the current CI behavior, see [the testing guide](../../docs/testing.md).
