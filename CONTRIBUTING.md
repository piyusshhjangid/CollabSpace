# Contributing to CollabSpace

Thanks for considering a contribution. This guide explains how to find work, run the app locally, and submit a change that is straightforward to review.

## Find a piece of work

- Browse the open issues and choose one with a clear scope. Issues marked “good first issue” or “help wanted” are good starting points.
- Before doing implementation work, comment on the issue to request it. Wait until a maintainer assigns the issue to you; an open issue or an unassigned pull request does not reserve the work.
- You may have at most two open issues assigned to you at a time. Finish or ask a maintainer to unassign one before requesting a third.
- If no issue covers the work, open an issue describing the user problem and proposed behavior, then wait for assignment before starting. Small typo and documentation fixes follow the same assignment rule.
- Check the current code and issue acceptance criteria before starting; a roadmap item may describe planned work rather than an existing feature.

## Set up the project

You need Git, Node.js with npm, and PostgreSQL. Redis is used for background jobs and some realtime/cache features; the local Compose file can start Redis when your contribution needs it.

Clone the repository:

~~~bash
git clone https://github.com/piyusshhjangid/CollabSpace.git
cd CollabSpace
~~~

Set up the server in one terminal:

~~~bash
cd server
npm ci
~~~

Copy server/.env.example to server/.env. On PowerShell, run:

~~~powershell
Copy-Item .env.example .env
~~~

Set DATABASE_URL to your local PostgreSQL database and set JWT_SECRET to a long, random local value. Never commit server/.env or paste secrets into an issue or pull request. Apply migrations, then start the API:

~~~bash
npx prisma migrate deploy
npm run dev
~~~

Set up the client in a second terminal:

~~~bash
cd client
npm ci
npm run dev
~~~

The current client routes are declared in `client/src/App.tsx`. The main public pages are `/`, `/architecture`, `/context`, `/:owner/:repo`, `/:owner/:repo/tree/:branch`, and `/:owner/:repo/issues/:number`. `/issues` and `/profile` are personalized pages. Older paths are compatibility redirects: `/tasks` goes to `/issues`; `/repositories`, `/codebase`, `/pull-requests`, `/contributors`, and `/activity` go to `/`; `/workspaces`, `/projects`, `/execution`, `/delivery-health`, and `/insights` also go to `/`. The route table is the source of truth when URLs change.

For work involving Redis or the notification worker, start Redis from the repository root with docker compose up -d redis. The worker also needs SMTP settings; see server/.env.example.

The Render container starts only the API after applying migrations. To run the API and the GitHub, recovery, integration, and RepoAtlas workers together for local/demo use, configure Redis and run `npm run start:demo` from `server`. The supervisor and individual worker scripts are listed in `server/package.json`. New RepoAtlas generation jobs advance through API requests; the RepoAtlas worker is for legacy Redis jobs.

## Make and verify a change

- Create a focused branch from upstream `develop`. Use a prefix such as `feat/`, `fix/`, `docs/`, or `test/`.
- Create your working branch from the latest upstream `develop` branch. For a fork-based workflow, run these commands from your local repository:

  ```bash
  git fetch upstream
  git switch develop
  git pull --ff-only upstream develop
  git switch -c docs/your-change
- Keep each pull request limited to one assigned issue. Include the issue number in the pull request description.
- Do not open a pull request until the related issue is assigned to you. Keep no more than two open assigned issues at once.
- Preserve workspace isolation and permission checks on every server-side resource path. Do not trust a workspace or user ID supplied by the client as authorization.
- If a change affects API input, database structure, or user-visible behavior, update the relevant validation, migration, documentation, and UI together.
- Run the checks relevant to your change before opening a pull request:

~~~bash
cd server
npm test
npx tsc --noEmit
~~~

~~~bash
cd client
npm test
npm run lint
npm run build
~~~

If a check cannot run because a local service or credential is unavailable, say which check was skipped and why. Do not include secrets, real user data, or production credentials in test output.

## Open a pull request

- Open contributor pull requests against `develop`; do not target `main`. Maintainers promote reviewed changes from `develop` to `main` through the release process.
- Explain the user problem and the change.
- Link the issue assigned to you with “Closes #123” when the pull request completes it.
- Include relevant test results and screenshots for user-interface changes.
- Call out database migrations, configuration changes, security impact, and follow-up work.
- Keep the pull request focused and update it in response to review.

## Automated contribution guardrails

Every pull request runs the read-only **Contribution guardrails** GitHub Actions workflow (`.github/workflows/contribution-guardrails.yml`) using GitHub API metadata only. It checks out only the validator script from the trusted default branch with persisted credentials disabled (`persist-credentials: false`), requests minimal read permissions (`contents: read`, `issues: read`, `pull-requests: read`), never executes untrusted fork code, and never modifies issues, labels, assignees, or repository contents.

The workflow checks the following rules:

- **Base branch:** Contributor pull requests must target `develop`.
- **Linked issue:** The PR description must reference at least one valid issue using `#123`, closing keywords (`Closes #123`, `Fixes #123`, `Resolves #123`), cross-repository syntax (`owner/repo#123`), or a GitHub issue URL. Comments, code blocks, and pull request links are ignored.
- **Issue existence and status:** Every referenced issue must exist, must be an issue (not a PR), and must be `open`.
- **Issue assignment:** Every referenced issue must currently be assigned to the PR author.
- **Assignment timing:** Historical GitHub issue assignment events are checked chronologically. Your active assignment must have occurred **strictly before** the PR creation timestamp (assignment at the exact same second or after PR creation fails).
- **Active assigned issue limit:** You may have at most **two** open issues assigned to you in the target repository (closed issues and pull requests are excluded). Three or more fails.
- **Maintainer release exemption:** Only same-repository release PRs from `develop` to `main` opened by an explicitly configured maintainer (`MAINTAINERS` repository variable or trusted `.github/maintainers.json` on the default branch) are exempt. Ordinary contributor PRs targeting `main` and fork `develop` branches are never exempt.

### Troubleshooting failed checks

| Failure | What it means | How to resolve |
| --- | --- | --- |
| Base branch | The PR targets `main` or another branch instead of `develop`. | Change the PR base branch to `develop`. |
| Linked issue | No valid issue reference was found in the PR description. | Add a reference such as `Closes #123` to the PR description. |
| Issue exists / status | A referenced issue is missing, closed, inaccessible, or is actually a PR. | Replace it with a valid open issue assigned to you. |
| Issue assignment | A referenced issue is unassigned or assigned to someone else. | Ask a maintainer to assign the issue to you before contributing. |
| Assignment timing | You were assigned at or after PR creation, or assignment history could not be verified. | Wait until an issue is assigned before opening a new PR, or coordinate with a maintainer. |
| Active assigned issue limit | You currently have three or more open issues assigned in this repository. | Finish/close an issue or ask a maintainer to unassign one, then re-run the check. |
| API / permission error | GitHub API metadata could not be read (for example, rate limit, HTTP 403/429, or unexpected response). | Wait if rate limited and re-run the workflow. Checks fail closed when metadata cannot be verified. |

By submitting a contribution, you agree that it will be distributed under the repository's MIT license. Please follow the [Code of Conduct](CODE_OF_CONDUCT.md).
