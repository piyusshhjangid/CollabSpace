# CollabSpace Viva Preparation Handbook

## Progress tracker

- [x] Initial project inventory and architecture analysis
- [~] Database model and migration walkthrough (model inventory and migration timeline done; field-level detail remains)
- [ ] API catalogue and request lifecycle
- [ ] Feature-by-feature source walkthrough
- [ ] Security, testing, deployment, and limitations
- [ ] Viva question bank and quick revision notes
- [ ] Interactive practice (one question at a time in chat)

This handbook is grounded in the checked-in source as inspected on 27 November 2026. Statements below distinguish the current code from claims in product documentation. Detailed file-by-file notes will be added in manageable batches; generated Prisma client files and backup/checkpoint files are inventoried but are not treated as hand-authored application logic.

## 1. Project inventory

### Product in one sentence

CollabSpace is a multi-tenant team delivery-management application: teams manage workspaces, projects, and tasks, then use task dependencies, execution analytics, simulations, delivery health, knowledge search, and integrations to understand and manage delivery risk.

### Repository map

| Area | Contents and responsibility |
|---|---|
| `client/src/pages` | Login, signup, onboarding, dashboard, projects, tasks, workspace management, delivery-health, execution, and insights screens. |
| `client/src/components` | Shared layout, auth guards, workspace selection, project/task UI, Kanban board, and reusable controls. |
| `client/src/api`, `hooks`, `lib` | Feature API wrappers, TanStack Query hooks/mutations, shared fetch/session logic, and permission helpers. |
| `client/src/context`, `store` | Auth/workspace context and Redux Toolkit state for auth/UI; server data is primarily managed by TanStack Query. |
| `client/src/types` | Shared frontend API/domain type definitions. |
| `client/src/__tests__` | Vitest coverage for API/auth/session, onboarding, route/validation behavior, and query-cache security. |
| `server/src/routes` | HTTP route definitions and middleware composition for auth, workspace, projects/tasks, execution, analytics, scenarios, recovery, agents, knowledge, integrations, and related modules. |
| `server/src/controllers` | HTTP boundary: reads validated request context, invokes services, and shapes responses. |
| `server/src/services` | Business rules and orchestration for identity, projects/tasks, delivery health, execution, analytics, simulations, recovery, knowledge, agents, and integrations. |
| `server/src/repositories` | Prisma-backed persistence queries, generally scoped by workspace/project. |
| `server/src/middleware`, `policy`, `lib` | Authentication, workspace context, permission checks, validation, rate limits, idempotency, errors, request tracing, shared authorization and graph/crypto/cache utilities. |
| `server/src/workers`, `queues`, `realtime` | Background notification, GitHub, integration-sync, and recovery work; Socket.IO presence/events; queue support. |
| `server/prisma` | Canonical Prisma schema and ordered migrations. `server/src/generated` is generated Prisma client code, not an independent hand-written model layer. |
| `server/src/db`, `server/src/types`, `server/src/schemas` | Prisma/connection setup, Express/domain types, and Zod runtime input schemas. |
| `server/tests` | Vitest server tests including tenant isolation, RBAC, tokens, audit, onboarding, graph, and task behavior. |
| `docs` | Architecture decisions, execution/delivery model, security/permissions, reliability, integration, operations, deployment, and demo/viva guidance. |
| Root/deployment files | Docker Compose, Render configuration, environment templates, contribution/security policies, and project README. |

Historical `.bak` and scratch test helper files were removed during repository cleanup. `server/src/generated/**` is large generated output and should be explained through `server/prisma/schema.prisma` and generation config rather than line-by-line as authored code.

### Actual stack confirmed from manifests and source

- **Frontend:** React 19, TypeScript, Vite, React Router 7, Redux Toolkit, TanStack Query 5, Tailwind CSS 4, XYFlow/React Flow for graph UI, Socket.IO client, Vitest, ESLint.
- **Backend:** Node.js, TypeScript, Express 5, Zod 4, Socket.IO, bcrypt, JWT, Nodemailer, BullMQ, ioredis, and PostgreSQL's `pg` driver.
- **Persistence:** PostgreSQL with Prisma 7 (`@prisma/adapter-pg`). Prisma schema is `server/prisma/schema.prisma`; migrations are under `server/prisma/migrations`.
- **Optional capabilities:** Redis for queue/realtime support and caching; Gemini for bounded project analysis and optional embeddings; pgvector for semantic retrieval; OAuth/provider credentials for Jira, Linear, GitLab, and Slack; SMTP for invitation email.
- **Operations:** Docker, Compose, GitHub Actions, and Render configuration are present. A configured deployment is not proof that a live deployment was verified.

The README's claim of Tailwind, React Router, Redux, and TanStack Query is corroborated by packages and imports. Current code adds XYFlow and Socket.IO and splits UI state (Redux) from server-state caching (TanStack Query). Optional Gemini/provider capabilities must not be described as always available.

## 2. Architecture analysis

### Runtime shape

This is a **modular monolith** with a React single-page client and one Express API, plus worker entry points. It uses clear internal module boundaries and a shared PostgreSQL database; it is not a microservice system.

```text
Browser (React)
  ├─ React Router screens and protected-route guards
  ├─ Auth/workspace contexts; Redux client UI/auth state
  ├─ TanStack Query server cache + feature API wrappers
  └─ Socket.IO client for realtime updates
             │ HTTP/JSON + authenticated realtime connection
             ▼
Express app (middleware → routes → controllers → services → repositories)
  ├─ Zod validation, auth/workspace context, permission checks
  ├─ Domain modules: work, execution, analytics, recovery, knowledge, integrations
  ├─ Socket.IO server; optional Redis adapter
  └─ Worker processes for durable async jobs/events
             │ Prisma adapter / SQL
             ▼
PostgreSQL (durable product state, snapshots, audit/outbox/job records)
             └─ Redis is optional/rebuildable infrastructure, not canonical truth
```

### Request and data flow, verified in code

1. `client/src/main.tsx` mounts Redux, Query Client, `AuthProvider`, and `BrowserRouter`; query defaults set a 30-second stale window and disable focus refetch.
2. `client/src/App.tsx` routes login/signup through `GuestRoute`, product screens through `ProtectedRoute`, and onboarding through `OnboardingRoute`. Execution and Insights pages are lazy loaded.
3. Feature hooks/API modules call the shared `client/src/lib/api.ts` `apiFetch`. It attaches a bearer access token, attempts one deduplicated refresh and request retry after eligible 401 responses, and turns non-2xx responses into `ApiError` with request ID where available.
4. `server/src/app.ts` installs security headers, request ID/logger, raw GitHub webhook parsing before normal JSON parsing (required for signature verification), JSON size limit, and CORS. It mounts module routers, health routes, and centralized error handling.
5. Protected routes use middleware such as `requireAuth`, `workspaceContext`, `requirePermission`, and `validateBody`; controllers delegate to services; repositories use Prisma for persistence.
6. PostgreSQL is the durable source for workspace/project/task state, histories, evidence, snapshots, audit, and durable job/outbox records. Redis may support BullMQ, cache, or Socket.IO fan-out. Realtime clients are authenticated and workspace-room access is membership checked (see `docs/realtime-execution.md`).

### Domain/module map

| Domain | Main implementation areas | What it provides |
|---|---|---|
| Identity and tenancy | auth/workspace/invitation routes, controllers, services, repositories; auth middleware and permission matrix | Registration/login/refresh, workspace membership, invitations, role-based authorization, tenant boundary. |
| Project work | project/task routes, schemas, services/repositories; client project/task pages and Kanban components | Workspace projects, tasks, assignment/status/dates, task dependencies and status history. |
| Outcomes and execution | execution/graph routes, execution services, graph libraries, Prisma models | Outcomes/goals/milestones, plans/contracts, dependency graph, critical path/slack and execution truth. |
| Delivery intelligence | delivery-health, analytics, AI routes/services, summary cache | Deterministic delivery-health/forecast and analytics; optional bounded analysis with citations. |
| Scenarios and recovery | scenario/recovery services/routes/workers and snapshot/job models | Immutable what-if runs; reviewed recovery plan, distinct approver, atomic apply/recheck/verification. |
| Agents and knowledge | agent/knowledge modules and worker/evaluation tables | Deterministic read-only agent runs with budgets/citations; workspace-scoped document search. No generative answer engine is claimed by current docs. |
| Integrations | integration/GitHub modules, OAuth state, provider workers/outboxes | GitHub webhook events and optional Jira/Linear/GitLab activity sync; Slack sends selected digest. Provider setup requires credentials. |

### Persistence model at a glance

The relational core is users ↔ workspace memberships ↔ workspaces → projects → tasks. Tasks also relate to assignees, status history, evidence/truth, and dependency edges. Later schema areas add outcomes/goals/milestones, execution plans/events/snapshots, scenarios, recovery/audit, agent/evaluation, knowledge documents/chunks, integrations/OAuth state, and durable worker jobs. Workspace IDs appear on tenant-scoped records so authorization can scope queries. Prisma models are in `server/prisma/schema.prisma`; migration history is in `server/prisma/migrations`.

### Important design choices to defend

- Keep a modular monolith to make permission checks and transactional updates straightforward while product ownership is concentrated.
- Use PostgreSQL as durable truth; Redis is treated as rebuildable support infrastructure.
- Derive tenant scope from authenticated membership on the server; client-supplied IDs do not grant access.
- Compute graph analytics and what-if results deterministically; scenarios operate on copies and persist immutable snapshots rather than changing live tasks.
- Make recovery changes require a distinct human approver and recheck current authorization/state before atomic application.
- Persist/validate provider and webhook events before asynchronous work; use deduplication and bounded retries to handle duplicate, delayed, or failed delivery.
- Separate browser server state (TanStack Query) from small client UI state (Redux Toolkit).

### Limits and viva-safe wording

- Agents are deterministic, read-only roles; they do not autonomously invoke tools or modify tasks.
- Gemini is optional. Do not claim every AI screen works without provider configuration; semantic search also needs embedding credentials and pgvector. The handbook/demo notes state that current knowledge search retrieves cited passages rather than generating answers from them.
- Jira/Linear/GitLab activity is read-only; Slack is used for a selected digest.
- The release notes explicitly say a clean-database migration, complete release checks, load baseline, failure drills, and live deployment verification remain evidence to collect. Say “configured” where appropriate, not “production verified.”
- Detailed endpoint contract and file-by-file explanations are pending; do not infer request bodies or response fields from route names alone.

## 3. First viva-ready answers

**What is CollabSpace?** “CollabSpace is a team delivery management platform. It lets a team organize work in workspaces and projects, break that work into tasks and dependencies, and then inspect execution health, risk, and hypothetical plans. The main value is connecting the plan to observed task history and evidence, so teams can see delivery risks and review possible responses.”

**What is its architecture?** “It is a React and TypeScript single-page app backed by a TypeScript Express modular monolith. The server separates routes, controllers, services, and repositories. PostgreSQL accessed through Prisma stores durable state. Optional workers handle asynchronous work, and Redis supports queues, caching, or realtime fan-out. The browser uses REST-style JSON APIs and Socket.IO for realtime updates.”

**What is the strongest security decision?** “Workspace access is resolved on the server from the authenticated user's membership. The client cannot authorize itself by changing a workspace or project ID. Role permissions are checked in middleware and sensitive recovery execution also requires another member's approval and a fresh check before applying changes.”

## 4. Next study batch

Next: map API route → middleware → controller → service → repository for each module. After that, trace one end-to-end feature (task status update and graph/realtime propagation) through browser and server code before expanding the question bank.

## 5. Database and Prisma: first detailed chapter

### What Prisma does here

`server/prisma/schema.prisma` is the application's declarative relational model. The generator writes its client into `server/src/generated`; `server/src/db/prisma.ts` constructs the shared client using the PostgreSQL adapter. The database provider is PostgreSQL. The schema has **39 models and no Prisma `enum` declarations**; several domain values are represented as strings and constrained by SQL `CHECK` constraints in migrations. PostgreSQL therefore provides both relational integrity and selected state/value checks, while Prisma provides typed query construction and model relations.

Important distinction for a viva: Prisma models describe the desired/current application mapping; SQL migrations are the ordered operations that evolve a real database. `prisma migrate deploy` applies checked-in migrations. The generated client is derived output and should be regenerated from schema/config rather than edited by hand.

### Model catalogue and relationships

The inventory below covers all 39 models declared in the current schema. A model's presence proves a persistence structure exists, but a UI workflow is only confirmed when its route/service/client implementation is traced too.

| Model | Responsibility and principal relationships |
|---|---|
| `users` | User identity and password hash; parent of memberships, assigned tasks, refresh tokens, invitations, audit actors, runs, and other user-owned records. Email is unique. |
| `workspaces` | Tenant boundary and parent for memberships and workspace-scoped product records. |
| `workspace_members` | User/workspace join with role and membership metadata; unique `(user_id, workspace_id)` prevents duplicate membership. |
| `projects` | Workspace-owned project; optionally linked to an outcome. Parent for tasks and project execution, analytics, scenario, recovery, integration, and evidence records. |
| `tasks` | Work item, scoped to project and workspace, optionally assigned to a user; relates to status history, evidence/truth, and predecessor/successor dependency edges. Has project/status/workspace indexes and combined workspace/status/due-date index. |
| `task_status_history` | Append-style status transition record with task, workspace, actor, prior/next status and timestamp. Indexed by task/time and workspace/time. |
| `task_dependencies` | Directed predecessor→successor edge between tasks, with dependency type, project/workspace and creator. Unique edge constraint prevents duplicate ordered pairs. |
| `outcomes` | Workspace-level desired result and success criteria; may own goals/contracts and be linked from projects. |
| `goals` | Outcome child that breaks an outcome into named objectives and criteria. |
| `milestones` | Goal child with due date and status. |
| `delivery_contracts` | Versioned scope/deadline/acceptance snapshot for an outcome; outcome/version is unique. |
| `execution_plans` | Versioned plan for an outcome, optionally associated with a contract; owns task and edge snapshots. |
| `execution_plan_tasks` | Planned task snapshot with optional live task reference, title/date/duration/order. Date ordering and positive duration have database checks. |
| `execution_plan_edges` | Dependency edge snapshot for a plan; stores endpoint IDs and titles. Unique per plan and ordered endpoint pair. |
| `execution_events` | Project/task execution event records used to capture observed delivery activity. |
| `execution_history_snapshots` | Immutable JSON snapshot captured for a workspace/project by a user; indexed by project/time. |
| `workspace_event_counters` | Per-workspace monotonic sequence counter for realtime event ordering. Workspace ID is the primary key. |
| `task_evidence` | Evidence records attached to a workspace/project/task for execution truth and delivery review. |
| `task_truth` | Current reconciled truth state associated with a task, workspace, and project. One-to-one task relation in schema. |
| `ai_proposals` | Persisted proposed task changes linked to project/workspace and reviewed through application logic; proposal storage does not itself authorize execution. |
| `execution_scenarios` | Named workspace/project hypothetical change set created by a user. |
| `execution_scenario_runs` | Immutable scenario input/result snapshot with input hash; duplicate inputs for the same scenario are unique. |
| `recovery_plans` | Candidate recovery options, state, creator/decider and verification; SQL check limits status to known lifecycle values. |
| `recovery_jobs` | Durable retry/poll record for a recovery plan; one job per plan and indexed by status/availability. |
| `audit_log` | Workspace/actor/action/target metadata and timestamp for audit history; metadata is JSONB. |
| `idempotency_records` | User/key-scoped request hash and stored response state for safe repeat handling; unique `(user_id, idempotency_key)`. |
| `refresh_tokens` | Persisted refresh-token session records with expiry and revocation timestamps, owned by a user. Token is unique. |
| `invitations` | Workspace invitation, inviter, email, token, expiry and acceptance state; token is unique. |
| `github_integrations` | GitHub connection/configuration records for project/workspace integration paths. |
| `github_webhook_deliveries` | Persisted and deduplicated webhook delivery tracking before/while asynchronous processing. |
| `agent_runs` | Bounded agent analysis run with project/workspace/requester, input/result, status, budget and optional idempotency key. SQL checks constrain roles/status/budget. |
| `agent_run_steps` | Ordered step traces and citations belonging to an agent run; run/index is unique. |
| `ai_evaluations` | Stored evaluation case result/metrics and optional project/run link for analysis evaluation. |
| `knowledge_documents` | Workspace-scoped source document, creator, type, source/hash/content; workspace/content hash is unique. |
| `knowledge_chunks` | Workspace/document-scoped chunk, text, optional embedding, and generated full-text search vector; document/chunk order is unique. GIN index supports full-text search. |
| `external_integrations` | Workspace/provider/account connection and configuration, optional project, encrypted credential ciphertext; unique provider account within workspace. |
| `integration_events` | Normalized provider activity tied to integration/project/workspace and optionally task; external event ID is unique per integration. |
| `integration_resource_links` | Workspace-scoped mapping from a task to a provider's external resource; provider/external ID is unique within workspace. |
| `integration_oauth_states` | Hashed, expiring, one-use OAuth state tied to workspace, user, provider, and optional project. State hash is unique. |
| `integration_sync_jobs` | Durable provider sync job with requester, status/retry schedule/result; indexed for polling and per-integration history. |

`execution_events`, `task_evidence`, `task_truth`, `ai_proposals`, `github_integrations`, and `github_webhook_deliveries` are summarized here by their model relations and names. Their full field-by-field notes belong in the later model-reference appendix; do not infer finer behavior from a name alone.

### Relational design and integrity

- **Many-to-many membership:** `users` and `workspaces` are connected through `workspace_members`, which also stores role. The composite unique key makes one membership row per user/workspace pair.
- **Tenant and project ownership:** project and task records store workspace scope in addition to their parent relation. This supports workspace-scoped querying, but application authorization still must verify that the authenticated user is a member; a foreign key alone is not an access-control rule.
- **Directed graph:** `task_dependencies` models edges between two task rows. The database prevents duplicate ordered edges; cycle prevention is application graph logic and must not be claimed as a database constraint unless a trigger/check is found.
- **History and snapshots:** status-history, execution-history, scenario-run, audit, and event tables preserve past observations. Snapshot rows allow analysis against captured inputs instead of silently changing the live plan.
- **Optional relations and delete behavior:** nullable foreign keys (for example, task assignee or project outcome) allow records to remain when the referenced optional entity is removed; `SET NULL` is used where appropriate. Cascades remove dependent records for owned data. A restrictive delete on a status-history actor protects audit-like history from losing its required actor relation.
- **Indexes:** indexes accelerate common filters/orderings, such as project tasks, workspace/status/due date, event history by workspace/project/time, and background-job polling by status/availability. They cost storage and write work, so they should match query patterns.
- **Database checks:** migration SQL includes checks for positive plan duration, valid plan dates, bounded agent budgets, permitted agent/recovery/integration states, and knowledge source type. These checks protect the database even if a write bypasses an HTTP validator.
- **No Prisma enum declarations:** strings plus checks are used for several state vocabularies. In a viva, distinguish a TypeScript union/Zod enum from a PostgreSQL enum; they are not automatically the same thing.

### Migration history (checked-in order)

| Migration | Main purpose and database effect |
|---|---|
| `0_init` | Creates the initial users, workspaces, memberships, projects, tasks, refresh-token, and invitation tables; adds primary/foreign keys, email/membership/token uniqueness, and starter task/auth/invitation indexes. |
| `20261003_day46_execution_readiness` | Adds task `updated_at`/`completed_at`; backfills completed tasks using `created_at` because the original completion time was not stored; adds status-history table/indexes and workspace/status/due task index. The migration also creates invitation structure/indexes/FKs (which overlap with the initial migration, so the checked-in migration history deserves a clean-database deployment check). |
| `20261007_day48_audit_log` | Adds `audit_log` plus workspace/time, actor/time, and action/time indexes. Historical migrations are intentionally left unchanged. |
| `20261021_day60_execution_graph` | Adds project outcome link and the outcome→goal→milestone hierarchy; dependency edges; versioned delivery contracts and execution plans with task/edge snapshots; and workspace event counters. Adds foreign keys, uniqueness, date/duration checks, and query indexes. |
| `20261026_day70_performance_jobs` | Adds user-scoped idempotency records and creation index; adds invitation email-send timestamp. |
| `20261102_day100_delivery_truth` | Adds delivery evidence/truth, GitHub integration and webhook tracking, AI proposal and analytics-related persistence, plus execution/worker support. This migration is large; the following migration and current schema provide additional later model details. |
| `20261122_day160_control_plane` | Adds immutable execution history and scenario/run snapshots, recovery plans/jobs, deterministic agent runs/steps, knowledge documents/chunks with full-text search, external integrations/events/resource links, AI evaluations, OAuth state, and integration sync jobs. It conditionally attempts pgvector support; full-text retrieval remains available when pgvector is unavailable. |

Migration scripts are append-only history: changing an already-applied migration can make environments disagree. The safe question is not merely “does schema.prisma look right?” but “can the ordered migrations create/upgrade the intended database consistently?” The project release checklist explicitly says a clean-database migration still needs verification; this handbook does not claim it has been run.

### Database viva questions and answers

**Why use PostgreSQL here?** It provides relational constraints and transactions for workspace membership, task ownership, approvals, histories, and durable job state. JSONB is used for structured snapshots/metadata that are useful to store as flexible payloads, while important relationships remain relational.

**Why have `workspace_members` instead of storing one workspace ID on a user?** A user can belong to multiple workspaces and a workspace has multiple users. The join table represents the many-to-many relation and stores membership-specific data such as role.

**What does an index do, and what is one project example?** An index gives the database a faster lookup/order path for matching queries, at the cost of extra disk and write maintenance. `tasks` has an index on `(workspace_id, status, due_date)` to support common scoped task/status/deadline retrieval; actual benefit should be validated with query plans and representative data.

**What is a foreign key?** It enforces that a reference points to a row that exists. It protects referential integrity, but it does not prove the current user is allowed to access that row; workspace membership and permission checks are separate application security checks.

**What is a migration?** A versioned database change script. Prisma migrations record ordered schema/data changes such as new tables, columns, indexes, constraints, and backfills. They let deployments apply consistent changes; they should be tested against a clean database and an upgrade path.

**Why keep both a live task relation and plan snapshots?** The live row represents current work. A plan snapshot preserves what was planned at a point in time, so later edits do not erase the historical plan used for comparison.

**Does a unique edge constraint prevent task dependency cycles?** No. It prevents duplicate directed pairs (A→B repeated), but a cycle such as A→B→C→A requires graph validation in application logic or an explicit database mechanism. The project documents cycle validation in the dependency service/graph logic.

**Why are JSONB fields used?** They are useful for varying structured snapshots, criteria, provider metadata, and analysis payloads. They reduce schema churn for those shapes, but should not replace normalized relational columns when the application needs strong joins, constraints, or frequent filtering on individual values.

**What happens if deleting an assigned user?** The task's optional assignee relation uses `SET NULL`, so the task can remain while assignment is cleared. Other relations may cascade or restrict deletion; always answer from the specific foreign key's `onDelete` behavior.

**What is the difference between Prisma and PostgreSQL?** PostgreSQL is the database engine that stores rows and enforces SQL constraints. Prisma is the application data-access toolkit/schema mapping that generates typed client APIs and migration artifacts for that database.

**Is semantic knowledge search always available?** No. PostgreSQL full-text search has a GIN-indexed `tsvector`. Vector search is optional and requires pgvector availability and embedding configuration. The migration catches missing extension privilege/file support and leaves a full-text fallback.

### Database coverage checkpoint

- Schema inventory: all 39 models and absence of Prisma enums recorded.
- Migration timeline: all seven checked-in migration directories summarized from migration SQL.
- Still to expand: line-by-line field/type/default/constraint walkthrough for each model, migration-by-migration exact object list for the large delivery/control-plane migrations, and verification against a fresh database. No migration or tests were run during this analysis.

## Appendix A: Checked-in file inventory

Paths are repository-relative. Dependency lockfiles, generated Prisma client output, static assets, and archived backups/checkpoints are included so they are not silently omitted; their purpose is summarized in the inventory notes above.

``text
.env.example
client\Dockerfile
client\eslint.config.js
client\index.html
client\nginx.conf
client\package-lock.json
client\package.json
client\public\favicon.svg
client\public\icons.svg
client\src\__tests__\api.test.ts
client\src\__tests__\authApi.test.ts
client\src\__tests__\authSession.test.ts
client\src\__tests__\authSlice.test.ts
client\src\__tests__\onboarding.test.ts
client\src\__tests__\queryCacheSecurity.test.ts
client\src\__tests__\routesAndValidation.test.ts
client\src\__tests__\setup.ts
client\src\api\auth.ts
client\src\api\deliveryHealth.ts
client\src\api\execution.ts
client\src\api\intelligence.ts
client\src\api\projects.ts
client\src\api\tasks.ts
client\src\api\workspaces.ts
client\src\App.css
client\src\App.tsx
client\src\assets\hero.png
client\src\assets\react.svg
client\src\assets\vite.svg
client\src\components\auth\GuestRoute.tsx
client\src\components\auth\OnboardingRoute.tsx
client\src\components\auth\ProtectedRoute.tsx
client\src\components\Badge.tsx
client\src\components\board\BoardToolbar.tsx
client\src\components\board\KanbanColumn.tsx
client\src\components\board\ProjectBoard.tsx
client\src\components\board\TaskModal.tsx
client\src\components\Button.tsx
client\src\components\home\QuickActions.tsx
client\src\components\home\RecentProjects.tsx
client\src\components\home\StatCard.tsx
client\src\components\layout\Shell.tsx
client\src\components\layout\SideBar.tsx
client\src\components\layout\TopBar.tsx
client\src\components\layout\WorkspaceSwitcher.tsx
client\src\components\Logo.tsx
client\src\components\PermissionNotice.tsx
client\src\components\ProjectCard.tsx
client\src\components\TaskCard.tsx
client\src\context\AuthContext.tsx
client\src\context\authContextDef.ts
client\src\context\WorkspaceContext.tsx
client\src\hooks\useAuth.ts
client\src\hooks\usePermissions.ts
client\src\hooks\useProjects.ts
client\src\hooks\useTaskMutations.ts
client\src\hooks\useTasks.ts
client\src\hooks\useWorkspaceOverview.ts
client\src\hooks\useWorkspaceRole.ts
client\src\hooks\useWorkspaces.ts
client\src\index.css
client\src\lib\api.ts
client\src\lib\authSession.ts
client\src\main.tsx
client\src\pages\DeliveryHealthPage.tsx
client\src\pages\ExecutionPage.tsx
client\src\pages\HomePage.tsx
client\src\pages\IntelligencePage.tsx
client\src\pages\LoginPage.tsx
client\src\pages\OnboardingPage.tsx
client\src\pages\ProjectPage.tsx
client\src\pages\SignUpPage.tsx
client\src\pages\TasksPage.tsx
client\src\pages\WorkspaceManagementPage.tsx
client\src\store\hooks.ts
client\src\store\slices\authSlice.ts
client\src\store\slices\uiSlice.ts
client\src\store\store.ts
client\src\types\api.ts
client\src\types\auth.ts
client\src\types\filters.ts
client\src\types\navigation.ts
client\src\types\project.ts
client\src\types\task.ts
client\src\types\workspace.ts
client\tsconfig.app.json
client\tsconfig.json
client\tsconfig.node.json
client\vite.config.ts
client\vitest.config.ts
CODE_OF_CONDUCT.md
CONTRIBUTING.md
docker-compose.yml
Dockerfile.render
docs\agent-safety-model.md
docs\architecture-decisions.md
docs\Collab_Space schema Design.md
docs\delivery-intelligence.md
docs\er-diagram.md
docs\execution-intelligence.md
docs\execution-model.md
docs\knowledge-and-integrations.md
docs\permissions.md
docs\RBAC-permission-matrix.md
docs\RBAC-verification.md
docs\realtime-execution.md
docs\release-demo-and-viva-pack.md
docs\release-operations.md
docs\render-deployment.md
docs\scale-and-reliability.md
docs\state-map.md
docs\viva-preparation-handbook.md
LICENSE
README.md
render.yaml
SECURITY.md
server\.env.example
server\Dockerfile
server\docs\gap-audit.md
server\docs\tenant-isolation.md
server\package-lock.json
server\package.json
server\prisma.config.ts
server\prisma\migrations\0_init\migration.sql
server\prisma\migrations\20261003_day46_execution_readiness\migration.sql
server\prisma\migrations\20261007_day48_audit_log\migration.sql
server\prisma\migrations\20261021_day60_execution_graph\migration.sql
server\prisma\migrations\20261026_day70_performance_jobs\migration.sql
server\prisma\migrations\20261102_day100_delivery_truth\migration.sql
server\prisma\migrations\20261122_day160_control_plane\migration.sql
server\prisma\schema.prisma
server\scripts\benchmark-project-summary.mjs
server\scripts\list-dead-letters.mjs
server\scripts\recreate-test-db.mjs
server\scripts\run-web-and-workers.mjs
server\src\app.ts
server\src\cache\projectSummary.ts
server\src\controllers\agent.controller.ts
server\src\controllers\ai.controller.ts
server\src\controllers\analytics.controller.ts
server\src\controllers\auth.controller.ts
server\src\controllers\delivery-health.controller.ts
server\src\controllers\execution.controller.ts
server\src\controllers\github.controller.ts
server\src\controllers\integration.controller.ts
server\src\controllers\invitation.controller.ts
server\src\controllers\knowledge.controller.ts
server\src\controllers\project.controller.ts
server\src\controllers\recovery.controller.ts
server\src\controllers\scenario.controller.ts
server\src\controllers\task.controller.ts
server\src\controllers\workspace.controller.ts
server\src\db\migrations\001_create_users.sql
server\src\db\migrations\002_create_workspaces.sql
server\src\db\migrations\003_create_projects.sql
server\src\db\migrations\004_add_indexes.sql
server\src\db\migrations\004_create_tasks.sql
server\src\db\migrations\005_add_refresh_tokens.sql
server\src\db\migrations\006_add_invitations.sql
server\src\db\pool.ts
server\src\db\prisma.ts
server\src\generated\browser.ts
server\src\generated\client.ts
server\src\generated\commonInputTypes.ts
server\src\generated\enums.ts
server\src\generated\internal\class.ts
server\src\generated\internal\prismaNamespace.ts
server\src\generated\internal\prismaNamespaceBrowser.ts
server\src\generated\models.ts
server\src\generated\models\agent_run_steps.ts
server\src\generated\models\agent_runs.ts
server\src\generated\models\ai_evaluations.ts
server\src\generated\models\ai_proposals.ts
server\src\generated\models\audit_log.ts
server\src\generated\models\delivery_contracts.ts
server\src\generated\models\execution_events.ts
server\src\generated\models\execution_history_snapshots.ts
server\src\generated\models\execution_plan_edges.ts
server\src\generated\models\execution_plan_tasks.ts
server\src\generated\models\execution_plans.ts
server\src\generated\models\execution_scenario_runs.ts
server\src\generated\models\execution_scenarios.ts
server\src\generated\models\external_integrations.ts
server\src\generated\models\github_integrations.ts
server\src\generated\models\github_webhook_deliveries.ts
server\src\generated\models\goals.ts
server\src\generated\models\idempotency_records.ts
server\src\generated\models\integration_events.ts
server\src\generated\models\integration_oauth_states.ts
server\src\generated\models\integration_resource_links.ts
server\src\generated\models\integration_sync_jobs.ts
server\src\generated\models\invitations.ts
server\src\generated\models\knowledge_chunks.ts
server\src\generated\models\knowledge_documents.ts
server\src\generated\models\milestones.ts
server\src\generated\models\outcomes.ts
server\src\generated\models\projects.ts
server\src\generated\models\recovery_jobs.ts
server\src\generated\models\recovery_plans.ts
server\src\generated\models\refresh_tokens.ts
server\src\generated\models\task_dependencies.ts
server\src\generated\models\task_evidence.ts
server\src\generated\models\task_status_history.ts
server\src\generated\models\task_truth.ts
server\src\generated\models\tasks.ts
server\src\generated\models\users.ts
server\src\generated\models\workspace_event_counters.ts
server\src\generated\models\workspace_members.ts
server\src\generated\models\workspaces.ts
server\src\index.ts
server\src\lib\AppError.ts
server\src\lib\graph\analytics.ts
server\src\lib\graph\graph.ts
server\src\lib\integration-crypto.ts
server\src\lib\knowledge-embeddings.ts
server\src\lib\redis.ts
server\src\lib\resourceAuthorization.ts
server\src\lib\routeParam.ts
server\src\lib\simulation.ts
server\src\lib\taskCursor.ts
server\src\middleware\errorHandler.ts
server\src\middleware\idempotency.ts
server\src\middleware\rateLimit.ts
server\src\middleware\requestId.ts
server\src\middleware\requestLogger.ts
server\src\middleware\requireAuth.ts
server\src\middleware\requirePermission.ts
server\src\middleware\requireRole.ts
server\src\middleware\validateBody.ts
server\src\middleware\workspaceContext.ts
server\src\policy\permissionMatrix.ts
server\src\queues\github-events.ts
server\src\queues\notifications.ts
server\src\realtime\presence.ts
server\src\realtime\server.ts
server\src\repositories\agent.repository.ts
server\src\repositories\analytics.repository.ts
server\src\repositories\integration.repository.ts
server\src\repositories\invitation.repository.ts
server\src\repositories\knowledge.repository.ts
server\src\repositories\project.repository.ts
server\src\repositories\recovery.repository.ts
server\src\repositories\refreshToken.repository.ts
server\src\repositories\scenario.repository.ts
server\src\repositories\task.repository.ts
server\src\repositories\user.repository.ts
server\src\repositories\workspace.repository.ts
server\src\routes\agent.routes.ts
server\src\routes\ai.routes.ts
server\src\routes\analytics.routes.ts
server\src\routes\auth.routes.ts
server\src\routes\delivery-health.routes.ts
server\src\routes\execution.routes.ts
server\src\routes\github.routes.ts
server\src\routes\graph.routes.ts
server\src\routes\integration.routes.ts
server\src\routes\invitation.routes.ts
server\src\routes\knowledge.routes.ts
server\src\routes\project-summary.routes.ts
server\src\routes\project.routes.ts
server\src\routes\recovery.routes.ts
server\src\routes\scenario.routes.ts
server\src\routes\task.routes.ts
server\src\routes\workspace.routes.ts
server\src\schemas\ai.schema.ts
server\src\schemas\auth.schema.ts
server\src\schemas\execution.schema.ts
server\src\schemas\github.schema.ts
server\src\schemas\intelligence.schema.ts
server\src\schemas\invitation.schema.ts
server\src\schemas\project.schema.ts
server\src\schemas\task.schema.ts
server\src\schemas\workspace.schema.ts
server\src\services\agent.service.ts
server\src\services\ai.service.ts
server\src\services\analytics.service.ts
server\src\services\audit.service.ts
server\src\services\auth.service.ts
server\src\services\delivery-health.service.ts
server\src\services\execution-truth.service.ts
server\src\services\execution.service.ts
server\src\services\github.service.ts
server\src\services\integrations.service.ts
server\src\services\invitation.service.ts
server\src\services\knowledge.service.ts
server\src\services\project.service.ts
server\src\services\recovery.service.ts
server\src\services\scenario.service.ts
server\src\services\task.service.ts
server\src\services\workspace.service.ts
server\src\types\apiResponse.ts
server\src\types\express.d.ts
server\src\types\project.ts
server\src\types\role.ts
server\src\types\task.ts
server\src\types\workspace.ts
server\src\workers\github-events.worker.ts
server\src\workers\integration-sync.worker.ts
server\src\workers\notification.worker.ts
server\src\workers\recovery.worker.ts
server\tests\factories.ts
server\tests\graph.test.ts
server\tests\harness.test.ts
server\tests\security\audit.test.ts
server\tests\security\onboarding.test.ts
server\tests\security\rbac-escalation.test.ts
server\tests\security\rbac.test.ts
server\tests\security\tenant.test.ts
server\tests\security\tokens.test.ts
server\tests\setup.ts
server\tests\task-status-history.test.ts
server\tests\task-validation.test.ts
server\tsconfig.json
server\vitest.config.ts
server\vitest.unit.config.ts
``
