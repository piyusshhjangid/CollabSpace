<div align="center">

# 🚀 CollabSpace

### Modern AI-powered Team Collaboration Platform

**Build projects • Manage tasks • Collaborate • Organize work • AI-assisted productivity**

<p>
  <a href="https://github.com/piyusshhjangid/collabspace">
    <img src="https://img.shields.io/github/stars/piyusshhjangid/collabspace?style=for-the-badge&logo=github&label=Stars" />
  </a>
  <a href="https://github.com/piyusshhjangid/collabspace">
    <img src="https://img.shields.io/github/forks/piyusshhjangid/collabspace?style=for-the-badge&logo=github&label=Forks" />
  </a>
  <img src="https://img.shields.io/badge/Status-Active%20Development-58A6FF?style=for-the-badge" />
  <img src="https://img.shields.io/badge/License-MIT-success?style=for-the-badge" />
</p>

<p>
  <a href="#-features">Features</a> •
  <a href="#-architecture">Architecture</a> •
  <a href="#-tech-stack">Tech Stack</a> •
  <a href="#-database-architecture">Database</a> •
  <a href="#-roadmap">Roadmap</a> •
  <a href="#-contributing">Contributing</a> •
  <a href="#-getting-started">Getting Started</a>
</p>

</div>

---

# 🚀 About

**CollabSpace** is a GitHub-native open-source contribution platform and AI delivery control plane for engineering teams: connect repositories, onboard contributors with scoped repository invite codes, discover personalized GitHub issues to contribute to, track PRs and reviews, model execution as a task graph, observe delivery evidence, forecast risks, and safely review recovery actions.

Built with:

**React + TypeScript + Node.js + Express + PostgreSQL + Prisma + Socket.IO + Redis + BullMQ**

---

# ✨ Features

## 🖥️ Frontend

- 🐙 GitHub-Native Workspace (Repositories, Synced Issues/Tasks, Pull Requests, Contributors, Activity, Notifications)
- ✨ Personalized GitHub Issue Discovery (7 discovery tabs + Workspace Tasks, scoring engine, contributor profile editor, filters, bookmarks, issue-detail contribution prep drawer)
- 🔐 Repository-Isolated Contributor Onboarding (join repositories via contributor invite codes, issue claim requests & approvals)
- 📊 Analytics & Delivery Health Dashboard (cycle/blocked time, forecasts, plan accuracy)
- 🏢 Workspace & Project Management + Interactive Kanban Board (Drag & Drop)
- 🧭 Execution Graph, Critical Path, Slack & Dependency Analytics (`@xyflow/react`)
- 🔀 Saved What-If Scenarios & Human-Reviewed Recovery Plans
- 🧠 Bounded Agent Analysis with Traces/Citations & Workspace Knowledge Library
- ⚡ Real-Time Collaboration (`socket.io-client`) & Optimistic Updates (`@tanstack/react-query`)
- 🔌 Optional Jira, Linear, GitLab, and Slack Integrations

## ⚙️ Backend

- Express + TypeScript
- REST API
- Nested Resource Routing
- Controller Layer
- Service Layer
- Repository Pattern
- Zod Request Validation
- Typed Middleware
- Request Logging
- CORS Configuration
- Centralized Error Handling
- Typed Request Lifecycle

## 🗄️ Database

- PostgreSQL
- Prisma ORM
- Relational Data Modeling
- Primary & Foreign Keys
- Many-to-Many Relationships
- Database Constraints
- SQL Joins
- Aggregate Queries
- Database Indexes
- Prisma-based Repository Data Access

## 🔐 Authentication

Authentication and workspace authorization are implemented.

- User Registration
- bcrypt Password Hashing
- Login
- JWT Authentication
- Access Tokens
- Refresh Tokens
- Protected Routes
- Workspace roles and permission checks
- Tenant-scoped API access

## Current limits

- Agent roles are deterministic and read-only; they do not call an LLM or execute tools.
- Jira, Linear, and GitLab imports are read-only activity; Slack sends a delivery digest.
- Semantic knowledge search requires a separate Gemini embedding key and a PostgreSQL pgvector extension; full-text search works without them.
- OAuth providers need their own app credentials and a public HTTPS callback in deployment.
- The free Render demo runs workers with the web process and may pause while idle.
- Load-test and p95 analytics baselines have not been recorded yet.

---

# 🏗️ Architecture

CollabSpace follows a layered backend architecture designed to keep HTTP handling, business logic, and database access separated.

```text
                         ┌─────────────────┐
                         │     Client      │
                         │ React + TS      │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │     Routes      │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │   Controllers   │
                         │ HTTP handling   │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │    Services     │
                         │ Business logic  │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │  Repositories   │
                         │  Data access    │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │     Prisma     │
                         └────────┬────────┘
                                  │
                                  ▼
                         ┌─────────────────┐
                         │   PostgreSQL    │
                         │ Persistent data │
                         └─────────────────┘
```

### 🛣️ Routes

Map HTTP endpoints to controllers.

### 🎮 Controllers

Handle HTTP requests, parameters, responses, and request-level concerns.

### 🧠 Services

Contain application and business logic.

### 📦 Repositories

Own database access and Prisma queries.

### 🐘 PostgreSQL

Provides persistent relational storage and database-level integrity.

---

# 🔄 Request Lifecycle

```text
HTTP Request
     ↓
 Middleware
     ↓
   Route
     ↓
 Controller
     ↓
  Service
     ↓
Repository
     ↓
  Prisma
     ↓
PostgreSQL
     ↓
Repository
     ↓
  Service
     ↓
 Controller
     ↓
HTTP Response
```

**Business logic stays in services and database access stays in repositories.**

---

# 🛠️ Tech Stack

## Frontend

| Technology | Purpose |
|---|---|
| React 19 | UI framework |
| TypeScript | Type safety |
| Vite 8 | Development server (with `/auth`, `/api`, `/integrations`, `/health` proxy) & build |
| Tailwind CSS v4 | Utility styling |
| React Router v7 | Client-side routing |
| Redux Toolkit | Client-only auth & UI state |
| TanStack Query v5 | Server state, caching & optimistic mutations |
| `@xyflow/react` | Interactive execution & dependency graph |
| Socket.IO Client | Real-time workspace events |
| Vitest & Playwright | Unit and browser E2E testing |

## Backend

| Technology | Purpose |
|---|---|
| Node.js | Runtime (dual-stack IPv4/IPv6 HTTP server) |
| Express 5 | HTTP framework |
| TypeScript | Strict type safety (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`) |
| Zod 4 | Runtime request validation |
| Socket.IO 4 | Real-time workspace rooms (`@socket.io/redis-adapter`) |
| BullMQ & Redis (`ioredis`) | Background workers (GitHub webhooks, integrations, notifications, recovery) |
| Nodemailer | Optional SMTP invitation email delivery |

## Database

| Technology | Purpose |
|---|---|
| PostgreSQL | Primary relational database |
| Prisma 7 (`@prisma/adapter-pg`) | ORM, schema, and versioned migrations |
| SQL | Relational joins, constraints, indexes, and full-text search |

## Authentication

| Technology | Purpose |
|---|---|
| bcrypt | Password hashing |
| JWT + Refresh Tokens | Stateless access tokens & server-revoked rotating refresh tokens |
| GitHub OAuth 2.0 | GitHub sign-in & account linking with AES-encrypted stored tokens |
| RBAC & Repo Isolation | Workspace roles (`OWNER`, `ADMIN`, `MEMBER`, `VIEWER`) + repository membership (`MAINTAINER`, `CONTRIBUTOR`) |

## AI

| Technology | Purpose |
|---|---|
| Gemini | Optional, evidence-grounded delivery analysis and knowledge embeddings |
| PostgreSQL full-text search | Workspace-scoped knowledge retrieval without an external model |
| pgvector | Optional semantic knowledge search when the extension and embedding key are configured |

## DevOps

| Technology | Purpose |
|---|---|
| Docker | Containerization |
| GitHub Actions | CI/CD |
| Cloud deployment | Production infrastructure |

---

# 📂 Project Structure

```text
collabspace/
│
├── client/
│   └── src/
│       ├── components/
│       ├── layouts/
│       ├── pages/
│       ├── hooks/
│       ├── store/
│       ├── routes/
│       ├── types/
│       ├── data/
│       └── utils/
│
├── server/
│   ├── controllers/
│   ├── db/
│   │   └── prisma.ts
│   ├── generated/
│   ├── middleware/
│   ├── repositories/
│   ├── routes/
│   ├── schemas/
│   ├── services/
│   ├── types/
│   ├── prisma/
│   │   └── schema.prisma
│   ├── prisma.config.ts
│   └── ...
│
├── README.md
└── ...
```

> Generated Prisma client files are generated from the Prisma schema and should generally be treated as generated artifacts rather than manually edited source code.

---

# 🗄️ Database Architecture

CollabSpace uses PostgreSQL as its persistent relational database.

```text
┌─────────────┐
│    users    │
└──────┬──────┘
       │
       ▼
┌─────────────────────┐
│ workspace_members   │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│     workspaces      │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│      projects       │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│       tasks         │
└─────────────────────┘
```

A user can belong to multiple workspaces, while a workspace can contain multiple users.

`workspace_members` represents this many-to-many relationship and stores membership-specific information such as roles.

Projects belong to workspaces, while tasks belong to projects and workspaces.

Tasks can also reference users as assignees.

## Core tables

```text
collabspace
│
├── users
├── workspaces
├── workspace_members
├── projects
└── tasks
```

## Database integrity

Relationships are protected using:

- Primary Keys
- Foreign Keys
- Unique Constraints
- NOT NULL Constraints
- Referential Integrity
- Indexes

---

# 🔌 API

## Workspace

```text
GET    /api/workspaces
GET    /api/workspaces/:workspaceId
```

## Projects

```text
GET    /api/workspaces/:workspaceId/projects
POST   /api/workspaces/:workspaceId/projects
```

## Tasks

```text
GET    /api/projects/:projectId/tasks
POST   /api/projects/:projectId/tasks
```

## Project Insights

```text
GET    /api/projects/:projectId/summary
```

## Authentication & GitHub OAuth

Authentication supports registration, login, refresh-token rotation, logout, GitHub OAuth sign-in/linking, and protected routes.

```text
POST   /auth/register
POST   /auth/login
POST   /auth/refresh
POST   /auth/logout
POST   /auth/github/start
GET    /auth/github/callback
GET    /auth/github/account
DELETE /auth/github/account
```

## GitHub Platform & Issue Discovery

```text
POST   /api/github/join
GET    /api/github/notifications
GET    /api/workspaces/:workspaceId/github/repositories
POST   /api/workspaces/:workspaceId/github/repositories
POST   /api/workspaces/:workspaceId/github/repositories/:repositoryId/sync
POST   /api/workspaces/:workspaceId/github/repositories/:repositoryId/invite-codes
GET    /api/workspaces/:workspaceId/github/issues
POST   /api/workspaces/:workspaceId/github/issues/:issueId/claims
POST   /api/workspaces/:workspaceId/github/issues/:issueId/claims/:claimId/decision
GET    /api/workspaces/:workspaceId/github/pull-requests
GET    /api/workspaces/:workspaceId/github/contributors
GET    /api/github/discovery/issues
GET    /api/github/discovery/issues/:owner/:repo/:number
GET    /api/github/discovery/profile
PUT    /api/github/discovery/profile
POST   /api/github/discovery/profile/sync
GET    /api/github/discovery/saved
POST   /api/github/discovery/saved
DELETE /api/github/discovery/saved/:issueKey
POST   /api/github/discovery/feedback
POST   /integrations/github
```

---

# 🔐 Authentication and Authorization

Passwords are hashed with bcrypt. Access tokens are short-lived JWTs and refresh tokens are rotated and revoked server-side. Workspace membership is resolved on the server for each protected request; tenant IDs supplied by clients are never treated as authorization.

The registration flow is designed around:

```text
Registration Request
        ↓
Zod Validation
        ↓
Auth Controller
        ↓
Auth Service
        ↓
bcrypt Password Hashing
        ↓
User Repository
        ↓
Prisma
        ↓
PostgreSQL
```

Passwords must never be stored in plaintext.

Protected workspace actions use the role permission matrix and resource ownership checks:

```text
Registration
    ↓
Login
    ↓
JWT Access Token
    ↓
Refresh Tokens
    ↓
Protected Routes
```

---

# 🗺️ Roadmap

## ✅ Phase 1 — Frontend Foundation

- [x] Dashboard
- [x] Project Management
- [x] Task Management
- [x] Kanban Board
- [x] Drag & Drop
- [x] Generic Types
- [x] API Integration Foundation

## ✅ Phase 2 — Backend Foundation

- [x] Express + TypeScript
- [x] REST API
- [x] Nested Routing
- [x] Controllers
- [x] Services
- [x] Repository Pattern
- [x] Typed Middleware
- [x] Request Logging
- [x] CORS
- [x] Zod Validation
- [x] Centralized Error Handling
- [x] Typed Request Lifecycle

## ✅ Phase 3 — PostgreSQL + SQL + Prisma

- [x] PostgreSQL Setup
- [x] Database Creation
- [x] User Schema
- [x] Workspace Schema
- [x] Workspace Members
- [x] Foreign Keys
- [x] Database Constraints
- [x] Projects Table
- [x] Tasks Table
- [x] SQL Joins
- [x] Aggregate Queries
- [x] Database Indexes
- [x] Prisma ORM Introduction
- [x] Prisma Schema Introspection
- [x] Prisma Repository Migration
- [x] Prisma Relations / `include`
- [x] Shared Prisma Client
- [x] Data Layer Review

## ✅ Phase 4 — Authentication + Multi-Tenancy

- [x] Registration, bcrypt password hashing, and login
- [x] JWT access tokens and rotating refresh tokens
- [x] Protected routes and workspace membership checks
- [x] Tenant isolation across workspace resources

## ✅ Phase 5 — RBAC + Authorization

- [x] Owner, admin, member, and viewer roles
- [x] Role-based permission matrix and middleware
- [x] Resource ownership checks and audit logging

## ✅ Phase 6 — Frontend Architecture + Execution Model (Days 46–52)

- [x] Redux Toolkit for small client-only UI state
- [x] Workspace-aware TanStack Query server-state caching
- [x] Optimistic task updates with rollback on failure
- [x] Outcome, goal, and milestone CRUD
- [x] Tenant-safe task dependencies with cycle prevention
- [x] Append-only, versioned delivery contracts and execution plans

## ✅ Phase 7 — Execution Graph + Real-Time (Days 53–60)

- [x] Pure graph traversal, topological sort, cycle reporting, and critical path/slack
- [x] Interactive execution graph with dependency editing and critical-path highlighting
- [x] Authenticated Socket.IO connections and membership-checked workspace rooms
- [x] Monotonic workspace event sequence and reconnect/refetch recovery
- [x] Live graph updates for task and dependency changes

## ✅ Phase 8 — Delivery Intelligence + Release Readiness (Days 61–100)

- [x] Redis-backed summary caching, cache invalidation, and request measurements
- [x] Background GitHub webhook processing with signature checks, deduplication, and normalized events
- [x] Task evidence, reconciliation, and an execution timeline
- [x] Deterministic delivery health, forecast ranges, schedule drift, and risk factors
- [x] Grounded AI analysis with bounded context, validated output, citations, rate limits, and audit records
- [x] Human-reviewed AI task proposals with permission-checked approval
- [x] Docker services, CI workflow, health checks, structured logs, and release operations docs

## Phase 15–21 — Execution Intelligence and Reliability (Days 101–160)

- [x] Graph analytics, task slack, bottlenecks, workload, cycle/blocked-time, and historical plan variance
- [x] Immutable, deterministic what-if scenarios for delays, capacity assumptions, scope, dependencies, reassignment, and deadlines
- [x] Recovery candidates simulated before review; different workspace member approval; atomic apply and verification
- [x] Deterministic agent run traces, citations, budgets, idempotency, and basic grounding evaluation
- [x] Workspace-scoped knowledge library and PostgreSQL full-text retrieval; optional Gemini embeddings with pgvector
- [x] Jira/Linear/GitLab read-only activity sync, GitLab pipeline events, and Slack delivery digests
- [x] Durable PostgreSQL outboxes, bounded retries, Docker worker services, and a supervised free-demo worker topology
- [x] Architecture decisions, agent safety, integration, scale, failure, release, and demo notes
- [ ] Run clean-database migration, build/lint, security suites, load baseline, and failure drills before calling the release production-verified

## ✅ Phase 22 — GitHub-Native Contribution Platform & Issue Discovery

- [x] GitHub OAuth sign-in/linking (`LOGIN` & `LINK`) with single-use hashed state and AES-encrypted credentials
- [x] Repository connection, full sync (issues, comments, PRs, reviews, contributors), and SHA-256 contributor invite codes
- [x] Repository-level contributor isolation (`github_repository_members`) and maintainer claim-approval workflow
- [x] Personalized 7-tab GitHub issue discovery feed, contributor profile matching, deterministic scoring engine, saved issues, feedback hiding, and contribution-prep drawer — see [GitHub Platform & Discovery](docs/github-platform-and-discovery.md)

The agents are deterministic and read-only; no generative agent or broad model-quality evaluation suite is included. Provider connections and semantic search require external credentials and, for semantic retrieval, pgvector.

---

# 📊 Current Status

| Module | Status |
|---|:---:|
| Frontend UI | ✅ |
| Dashboard | ✅ |
| Project Management | ✅ |
| Task Management | ✅ |
| Kanban Board | ✅ |
| Drag & Drop | ✅ |
| Express Setup | ✅ |
| REST API | ✅ |
| Controllers | ✅ |
| Services | ✅ |
| Repository Pattern | ✅ |
| Middleware | ✅ |
| Request Logging | ✅ |
| Zod Validation | ✅ |
| Centralized Error Handling | ✅ |
| PostgreSQL | ✅ |
| Database Schema | ✅ |
| SQL Queries | ✅ |
| Database Indexes | ✅ |
| Prisma ORM | ✅ |
| Repository Migration | ✅ |
| Authentication | ✅ |
| Password Hashing | ✅ |
| JWT + Refresh Tokens | ✅ |
| RBAC + Tenant Isolation | ✅ |
| Outcomes + Baselines | ✅ |
| Dependency DAG + Critical Path | ✅ |
| Live Execution Graph | ✅ |
| Grounded AI Analysis (Optional Provider Key) | ✅ |
| GitHub OAuth & Repository Isolation | ✅ |
| Personalized GitHub Issue Discovery | ✅ |
| Real-time Collaboration | ✅ |
| Docker | ✅ |
| CI/CD | ✅ |
| Deployment | Blueprint configured; live URL not verified |

---

# 🚀 Getting Started

## Prerequisites

- Node.js
- npm
- PostgreSQL
- Git

## Clone

```bash
git clone https://github.com/piyusshhjangid/collabspace.git
cd collabspace
```

## Frontend

```bash
cd client
npm install
npm run dev
```

## Backend

Open another terminal:

```bash
cd server
npm install
npm run dev
```

## Environment Variables

Copy `server/.env.example` to `server/.env`, then set at least `DATABASE_URL` and a long random `JWT_SECRET` for local development. Set `REDIS_URL` when running queue-backed workers; the GitHub, recovery, and integration workers need a reachable Redis service. Optional email, GitHub, Gemini, and provider integrations are documented in the example file. Never commit `.env`.

If the server reports Prisma `P1000`, PostgreSQL rejected the username or password in `DATABASE_URL`. Replace `YOUR_POSTGRES_PASSWORD` in `server/.env` with the password configured for your local PostgreSQL `postgres` account. If the password contains URL-reserved characters, percent-encode them. Then, from `server`, run `npx prisma migrate deploy` and `npm run dev`.

If a repository page says that the database needs its latest update, start PostgreSQL and run the following from the `server` directory before restarting the API:

```powershell
npx prisma migrate deploy
npx prisma generate
npm run dev
```

This applies the GitHub repository, contributor access-code, claim, and in-app notification tables. Do not run `prisma db push` against a shared or deployed database; versioned migrations keep every environment consistent.

The example file lists the required and optional variables used by the server. Keep it current when adding configuration, and put only local secrets in `server/.env`.

### GitHub sign-in and repository sync

Create a GitHub OAuth App and set its callback URL to `http://localhost:5000/auth/github/callback` for local development (or your public API URL in production). Copy its client ID and client secret to `GITHUB_OAUTH_CLIENT_ID` and `GITHUB_OAUTH_CLIENT_SECRET`, and set the matching redirect URL in `GITHUB_OAUTH_REDIRECT_URI`.

For live updates, add a repository webhook with JSON payloads to `https://YOUR-API-HOST/integrations/github`, use the same high-entropy `GITHUB_WEBHOOK_SECRET` configured on the server, and select Push, Pull requests, Pull request reviews, Issues, Issue comments, Check runs, Workflow runs, and Deployments. GitHub cannot deliver webhooks to `localhost`; use an HTTPS tunnel while developing locally.

---

# 🐘 PostgreSQL + Prisma

The database layer uses PostgreSQL for persistent relational storage and Prisma for application-level database access.

The repository layer owns Prisma queries:

```text
Controller
    ↓
Service
    ↓
Repository
    ↓
Prisma
    ↓
PostgreSQL
```

This keeps database implementation details isolated from the HTTP and business-logic layers.

The project also deliberately retains SQL knowledge because understanding joins, constraints, indexes, aggregates, and relational modeling remains important even when using an ORM.

---

# 🧠 Engineering Principles

- **Separation of concerns** — each layer has a focused responsibility.
- **Type safety** — TypeScript is used across the application.
- **Runtime validation** — Zod validates API input.
- **Database integrity** — PostgreSQL enforces important relationships.
- **Repository abstraction** — database access stays inside repositories.
- **ORM without losing SQL knowledge** — Prisma improves application-level data access while PostgreSQL concepts remain fundamental.
- **Clear API boundaries** — routes, controllers, services, and repositories remain separated.
- **Security by design** — authentication credentials must never be stored or exposed insecurely.
- **Scalability** — the architecture is designed to support new features without excessive coupling.

---

# 🔐 Security

Current and planned security features include:

- Password hashing with bcrypt
- JWT authentication
- Refresh token rotation
- Role-based authorization
- Protected routes
- Request validation
- Environment-based secrets
- Database constraints
- Workspace / tenant isolation

### Password security rule

Passwords must never be stored in plaintext.

The intended registration flow is:

```text
Plaintext password
       ↓
    bcrypt
       ↓
Password hash
       ↓
PostgreSQL
```

The plaintext password and password hash should not be returned in normal registration responses.

---

# 🧪 Development

### Backend

```bash
cd server
npm run dev
```

### Frontend

```bash
cd client
npm run dev
```

### TypeScript check

```bash
cd server
npx tsc --noEmit
```

### Testing

Run the unit (`npm run test:unit`), API integration (`npm run test:integration`), client (`npm test`), and Playwright browser checks using the safe test-database setup in the [testing guide](docs/testing.md).

### Architecture & Reference Docs

- [GitHub Platform & Issue Discovery](docs/github-platform-and-discovery.md)
- [Permissions & Repository Isolation](docs/permissions.md)
- [Delivery Intelligence](docs/delivery-intelligence.md)
- [Architecture Decisions](docs/architecture-decisions.md)
- [Testing Guide](docs/testing.md)
- [Release Operations](docs/release-operations.md)

---

# 🧩 Development Workflow

```text
Feature
   ↓
Design
   ↓
Database / API
   ↓
Repository
   ↓
Service
   ↓
Controller
   ↓
Testing
   ↓
Review
   ↓
Commit
```

The goal is to keep changes isolated, understandable, testable, and easy to review.

---

# 🤝 Contributing

Contributions, bug reports, and thoughtful feedback are welcome. Start with the [contribution guide](CONTRIBUTING.md), browse [open issues](https://github.com/piyusshhjangid/CollabSpace/issues), and check the [roadmap tracker](https://github.com/piyusshhjangid/CollabSpace/issues/15) before starting a larger change.

The roadmap describes intended work; it does not mean every item is already implemented. Use the current code and issue acceptance criteria to understand the scope of active work.

- Report a bug or request a feature with the [issue forms](https://github.com/piyusshhjangid/CollabSpace/issues/new/choose).
- Read the [Code of Conduct](CODE_OF_CONDUCT.md).
- Report security issues privately using the instructions in [SECURITY.md](SECURITY.md).
- Submit focused pull requests using the [pull request template](.github/PULL_REQUEST_TEMPLATE.md).

New to the project? Look for issues marked “good first issue” or “help wanted,” or use the contribution help issue form to propose a small first change.

---

# ⭐ Support

If you find **CollabSpace** interesting, consider giving the repository a ⭐ on GitHub.

---

# 📌 Repository

<div align="center">

<a href="https://github.com/piyusshhjangid/collabspace">
  <img src="https://img.shields.io/badge/GitHub-CollabSpace-181717?style=for-the-badge&logo=github" />
</a>

<br><br>

<a href="https://github.com/piyusshhjangid/collabspace/issues">
  <img src="https://img.shields.io/badge/Issues-Report%20a%20problem-orange?style=flat-square&logo=github" />
</a>

<a href="https://github.com/piyusshhjangid/collabspace/pulls">
  <img src="https://img.shields.io/badge/Pull%20Requests-Contribute-blue?style=flat-square&logo=github" />
</a>

</div>

---

<div align="center">

<img src="https://readme-typing-svg.demolab.com?font=Inter&weight=600&size=18&duration=3500&pause=1200&color=8B949E&center=true&vCenter=true&width=650&lines=Build.+Collaborate.+Ship.;Designed+for+modern+teams.;Powered+by+React%2C+TypeScript+%26+PostgreSQL." alt="Animated footer" />

<br>

Made with ❤️ by me using React, TypeScript, Node.js, Express, PostgreSQL and Prisma.

</div>
