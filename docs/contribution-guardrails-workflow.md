# Contribution Guardrails Workflow Diagram (Issue #69)

This diagram summarizes the complete end-to-end execution of [`.github/workflows/contribution-guardrails.yml`](../.github/workflows/contribution-guardrails.yml) and [`.github/scripts/contribution_guardrails.py`](../.github/scripts/contribution_guardrails.py) for review prior to opening the PR against `develop`.

```mermaid
flowchart TD
    subgraph S1["1. Trigger and Trusted Execution Boundary"]
        A["PR Event (pull_request): opened, edited, reopened, synchronize, ready_for_review"]
        B["Minimal Read-Only Permissions: contents read, issues read, pull-requests read"]
        C["Sparse-Checkout Trusted Default Branch ONLY: contribution_guardrails.py and optional maintainers.json (no fork code, persist-credentials false)"]
        D["Fetch Fresh PR Metadata and Load Explicit Maintainers (vars.MAINTAINERS and/or .github/maintainers.json)"]
        A --> B --> C --> D
    end

    subgraph S2["2. Maintainer Release Exemption (Rule 7)"]
        E{"Same-repo PR from develop to main AND author in maintainers?"}
        E_OK["PASS (Exempt): Maintainer Release PR"]
    end

    subgraph S3["3. Sequential Policy Validation (Rules 1 to 6)"]
        R1{"Rule 1: base.ref == develop?"}
        R2{"Rule 2: PR body has valid issue ref? (#123, Closes/Fixes/Resolves, owner/repo#123, or issue URL)"}
        R3{"Rule 3: For EVERY ref - issue exists, not a PR, and state == open?"}
        R4{"Rule 4: Issue currently assigned to PR author?"}
        R5{"Rule 5: Paginated events confirm active assignment STRICTLY before PR created_at?"}
        R6{"Rule 6: Paginated open assigned issues in target repo (excluding closed issues and PRs) <= 2?"}
    end

    subgraph S4["4. Fail-Closed API Handling and Report"]
        API_ERR["API Error / HTTP 401, 403, 429 / Timeout / Invalid JSON / Cross-Origin Link"]
        FAIL["FAIL (Exit 1): Actionable error details printed to log and GITHUB_STEP_SUMMARY"]
        PASS["PASS (Exit 0): Summary written to log and GITHUB_STEP_SUMMARY"]
    end

    D --> E
    E -- Yes --> E_OK --> PASS
    E -- No --> R1

    R1 -- No --> FAIL
    R1 -- Yes --> R2

    R2 -- No --> FAIL
    R2 -- Yes --> R3

    R3 -- "No (any ref invalid/closed/PR)" --> FAIL
    R3 -- Yes --> R4

    R4 -- "No (unassigned or other user)" --> FAIL
    R4 -- Yes --> R5

    R5 -- "No (same time, after, re-assigned after, or missing event)" --> FAIL
    R5 -- Yes --> R6

    R3 -. "Continues to count check" .-> R6
    R4 -. "Continues to count check" .-> R6
    R5 -. "Continues to count check" .-> R6

    R6 -- "No (3 or more issues)" --> FAIL
    R6 -- "Yes (0, 1, or 2 issues)" --> PASS

    D -. "Error" .-> API_ERR
    R3 -. "Error" .-> API_ERR
    R5 -. "Error" .-> API_ERR
    R6 -. "Error" .-> API_ERR
    API_ERR --> FAIL
```

## Quick Review Checklist

- **Security:** Uses `pull_request` (never `pull_request_target`), checks out only the default branch's validator script with `persist-credentials: false`, no shell interpolation of PR fields, same-origin checks on pagination `Link` headers and HTTP redirects, and read-only `GITHUB_TOKEN`.
- **CI Test Coverage:** 41 mocked unit tests in `.github/scripts/tests/test_contribution_guardrails.py` (wired into `.github/workflows/ci.yml` as `guardrails-tests`).
- **Maintainer Config Note:** Configure `MAINTAINERS` repository variable (comma-separated usernames) or `.github/maintainers.json` on `develop` to activate the release PR exemption.
- **First-PR Behavior:** Because the workflow checks out the validator from `default_branch` (`develop`), the initial PR introducing this file will fail closed once until merged, after which all future PRs validate normally.
