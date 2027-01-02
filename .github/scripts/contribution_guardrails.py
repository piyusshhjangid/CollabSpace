#!/usr/bin/env python3
"""Validate CollabSpace pull request contribution guardrails using GitHub metadata only.

This script uses only the Python standard library so it can run safely in CI
without installing external packages or executing untrusted pull request code.
"""

from __future__ import annotations

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

REQUIRED_BASE_BRANCH = "develop"
RELEASE_BASE_BRANCH = "main"
RELEASE_HEAD_BRANCH = "develop"
MAX_ACTIVE_ASSIGNED_ISSUES = 2
MAX_PAGINATION_PAGES = 50
DEFAULT_API_URL = "https://api.github.com"
DEFAULT_TIMEOUT_SECONDS = 15

_HTML_COMMENT_RE = re.compile(r"<!--.*?-->", re.DOTALL)
_FENCED_CODE_RE = re.compile(r"(```.*?```|~~~.*?~~~)", re.DOTALL)
_INLINE_CODE_RE = re.compile(r"`[^`\n]*`")
_GITHUB_ISSUE_URL_RE = re.compile(
    r"https?://github\.com/([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9_.-]+)/issues/(\d+)(?:[?#][^\s)\]>]*)?",
    re.IGNORECASE,
)
_GENERIC_URL_RE = re.compile(r"https?://[^\s)\]>]+", re.IGNORECASE)
_CROSS_REPO_REF_RE = re.compile(
    r"(?<![A-Za-z0-9_./-])([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))/([A-Za-z0-9_.-]+)#(\d+)(?![A-Za-z0-9_])"
)
_LOCAL_REF_RE = re.compile(r"(?<![A-Za-z0-9_/-])#(\d+)(?![A-Za-z0-9_])")
_LINK_NEXT_RE = re.compile(r'<([^>]+)>\s*;\s*rel="next"', re.IGNORECASE)
_GITHUB_USERNAME_RE = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$")


class GitHubAPIError(RuntimeError):
    """Raised when GitHub API metadata cannot be fetched or parsed safely."""

    def __init__(self, message: str, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True)
class IssueReference:
    """Normalized reference to a GitHub issue."""

    owner: str
    repo: str
    number: int

    @property
    def label(self) -> str:
        return f"{self.owner}/{self.repo}#{self.number}"

    @property
    def key(self) -> tuple[str, str, int]:
        return (self.owner.lower(), self.repo.lower(), self.number)


@dataclass(frozen=True)
class RuleResult:
    """Outcome of a single guardrail rule check."""

    rule: str
    passed: bool
    message: str


@dataclass
class ValidationReport:
    """Overall guardrail validation result for a pull request."""

    passed: bool
    exempt: bool = False
    results: list[RuleResult] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)


def parse_github_timestamp(raw: Any, context: str = "timestamp") -> datetime:
    """Parse an ISO-8601 GitHub timestamp into a timezone-aware UTC datetime."""
    if not isinstance(raw, str) or not raw.strip():
        raise GitHubAPIError(f"Missing or invalid {context} in GitHub API response.")
    normalized = raw.strip()
    if normalized.endswith("Z"):
        normalized = normalized[:-1] + "+00:00"
    try:
        dt = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise GitHubAPIError(f"Unable to parse {context} '{raw}' as ISO-8601 timestamp.") from exc
    if dt.tzinfo is None:
        raise GitHubAPIError(f"Timestamp '{raw}' for {context} is missing timezone information.")
    return dt.astimezone(timezone.utc)


def parse_next_link(link_header: str | None) -> str | None:
    """Extract the RFC 8288 rel='next' URL from a GitHub Link header."""
    if not link_header:
        return None
    for part in link_header.split(","):
        match = _LINK_NEXT_RE.search(part)
        if match:
            return match.group(1).strip()
    return None


def _is_same_origin(base_url: str, candidate_url: str) -> bool:
    base = urllib.parse.urlsplit(base_url)
    candidate = urllib.parse.urlsplit(candidate_url)
    return (
        candidate.scheme.lower() == base.scheme.lower()
        and candidate.netloc.lower() == base.netloc.lower()
    )


class _SameOriginRedirectHandler(urllib.request.HTTPRedirectHandler):
    """Allow HTTP redirects only when they remain on the configured API origin."""

    def __init__(self, base_url: str) -> None:
        self._base_url = base_url

    def redirect_request(self, req, fp, code, msg, headers, newurl):  # type: ignore[override]
        resolved_url = urllib.parse.urljoin(req.full_url, newurl)
        if not _is_same_origin(self._base_url, resolved_url):
            raise GitHubAPIError(
                f"Refusing to follow GitHub API redirect outside configured origin '{self._base_url}'."
            )
        return super().redirect_request(req, fp, code, msg, headers, resolved_url)


def _format_reset_time(reset_header: str | None) -> str:
    if not reset_header:
        return ""
    try:
        reset_dt = datetime.fromtimestamp(int(reset_header), tz=timezone.utc)
        return f" (resets at {reset_dt.strftime('%Y-%m-%dT%H:%M:%SZ')})"
    except (ValueError, OSError, OverflowError):
        return ""


class GitHubClient:
    """Minimal read-only GitHub REST API client using Python stdlib."""

    def __init__(
        self,
        token: str,
        api_url: str = DEFAULT_API_URL,
        timeout: int = DEFAULT_TIMEOUT_SECONDS,
    ) -> None:
        self.token = token
        self.api_url = api_url.rstrip("/")
        self.timeout = timeout

    def _build_headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "CollabSpace-Contribution-Guardrails",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    def _request_json(
        self,
        url: str,
        *,
        allow_404: bool = False,
    ) -> tuple[Any | None, dict[str, str]]:
        if not _is_same_origin(self.api_url, url):
            raise GitHubAPIError(
                f"Refusing to follow GitHub API URL outside configured origin '{self.api_url}'."
            )

        request = urllib.request.Request(url, headers=self._build_headers(), method="GET")
        opener = urllib.request.build_opener(_SameOriginRedirectHandler(self.api_url))
        try:
            with opener.open(request, timeout=self.timeout) as response:
                raw_body = response.read().decode("utf-8")
                headers = {k.lower(): v for k, v in response.headers.items()}
        except urllib.error.HTTPError as exc:
            status = exc.code
            resp_headers = {k.lower(): v for k, v in (exc.headers.items() if exc.headers else [])}
            body_text = ""
            try:
                body_text = exc.read().decode("utf-8", errors="replace")
            except OSError:
                body_text = ""

            api_message = ""
            if body_text:
                try:
                    parsed = json.loads(body_text)
                    if isinstance(parsed, dict) and isinstance(parsed.get("message"), str):
                        api_message = parsed["message"]
                except json.JSONDecodeError:
                    api_message = ""

            if status == 404 and allow_404:
                return None, resp_headers
            if status == 401:
                raise GitHubAPIError(
                    "GitHub API authentication failed (HTTP 401). Check GITHUB_TOKEN configuration.",
                    status_code=401,
                ) from exc
            if status == 429:
                retry_after = resp_headers.get("retry-after")
                suffix = f" (retry after {retry_after}s)" if retry_after else ""
                raise GitHubAPIError(
                    f"GitHub API rate limit exceeded (HTTP 429){suffix}. Re-run the check later.",
                    status_code=429,
                ) from exc
            if status == 403:
                remaining = resp_headers.get("x-ratelimit-remaining")
                if remaining == "0" or "rate limit" in api_message.lower():
                    reset_info = _format_reset_time(resp_headers.get("x-ratelimit-reset"))
                    raise GitHubAPIError(
                        f"GitHub API rate limit exceeded (HTTP 403){reset_info}. Re-run the check later.",
                        status_code=403,
                    ) from exc
                detail = f": {api_message}" if api_message else ""
                raise GitHubAPIError(
                    f"GitHub API access denied (HTTP 403){detail}. "
                    "Verify the workflow has read permissions for issues and pull requests.",
                    status_code=403,
                ) from exc
            if status == 404:
                detail = f": {api_message}" if api_message else ""
                raise GitHubAPIError(
                    f"GitHub API resource not found (HTTP 404){detail}.",
                    status_code=404,
                ) from exc
            detail = f": {api_message}" if api_message else ""
            raise GitHubAPIError(
                f"GitHub API request failed with HTTP {status}{detail}.",
                status_code=status,
            ) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise GitHubAPIError(f"Network error while contacting GitHub API: {exc}") from exc

        try:
            payload = json.loads(raw_body)
        except json.JSONDecodeError as exc:
            raise GitHubAPIError("GitHub API returned invalid JSON.") from exc

        return payload, headers

    def get_json(self, path: str, *, allow_404: bool = False) -> Any | None:
        url = f"{self.api_url}/{path.lstrip('/')}"
        data, _ = self._request_json(url, allow_404=allow_404)
        return data

    def get_paginated(self, path: str, params: dict[str, str | int] | None = None) -> list[dict[str, Any]]:
        query = {"per_page": 100}
        if params:
            query.update(params)
        encoded = urllib.parse.urlencode(query)
        next_url: str | None = f"{self.api_url}/{path.lstrip('/')}?{encoded}"

        items: list[dict[str, Any]] = []
        seen_urls: set[str] = set()
        pages = 0

        while next_url:
            if next_url in seen_urls:
                raise GitHubAPIError("GitHub API pagination loop detected; aborting check.")
            if pages >= MAX_PAGINATION_PAGES:
                raise GitHubAPIError(
                    f"GitHub API pagination exceeded safety limit of {MAX_PAGINATION_PAGES} pages."
                )
            seen_urls.add(next_url)
            pages += 1

            payload, headers = self._request_json(next_url)
            if not isinstance(payload, list):
                raise GitHubAPIError(
                    "Unexpected GitHub API response format: expected a JSON array for paginated endpoint."
                )
            for entry in payload:
                if not isinstance(entry, dict):
                    raise GitHubAPIError(
                        "Unexpected GitHub API response item: expected JSON objects in paginated list."
                    )
                items.append(entry)

            next_url = parse_next_link(headers.get("link"))

        return items

    def get_pull_request(self, owner: str, repo: str, pr_number: int) -> dict[str, Any]:
        safe_owner = urllib.parse.quote(owner, safe="")
        safe_repo = urllib.parse.quote(repo, safe="")
        data = self.get_json(f"repos/{safe_owner}/{safe_repo}/pulls/{pr_number}")
        if not isinstance(data, dict):
            raise GitHubAPIError(
                f"Unexpected GitHub API response when fetching PR {owner}/{repo}#{pr_number}."
            )
        return data

    def get_issue(self, owner: str, repo: str, issue_number: int) -> dict[str, Any] | None:
        safe_owner = urllib.parse.quote(owner, safe="")
        safe_repo = urllib.parse.quote(repo, safe="")
        data = self.get_json(
            f"repos/{safe_owner}/{safe_repo}/issues/{issue_number}",
            allow_404=True,
        )
        if data is None:
            return None
        if not isinstance(data, dict):
            raise GitHubAPIError(
                f"Unexpected GitHub API response when fetching issue {owner}/{repo}#{issue_number}."
            )
        return data

    def get_issue_events(self, owner: str, repo: str, issue_number: int) -> list[dict[str, Any]]:
        safe_owner = urllib.parse.quote(owner, safe="")
        safe_repo = urllib.parse.quote(repo, safe="")
        return self.get_paginated(f"repos/{safe_owner}/{safe_repo}/issues/{issue_number}/events")

    def list_open_assigned_issues(self, owner: str, repo: str, assignee: str) -> list[dict[str, Any]]:
        safe_owner = urllib.parse.quote(owner, safe="")
        safe_repo = urllib.parse.quote(repo, safe="")
        return self.get_paginated(
            f"repos/{safe_owner}/{safe_repo}/issues",
            params={"state": "open", "assignee": assignee},
        )


def load_maintainers(
    env_value: str | None = None,
    config_path: str | Path | None = None,
) -> set[str]:
    """Load explicit maintainer GitHub logins from env var and optional trusted JSON config.

    Returns a lowercase set of GitHub usernames. Fails closed if config_path exists
    and contains invalid JSON or an invalid schema.
    """
    maintainers: set[str] = set()

    if env_value:
        for entry in env_value.split(","):
            login = entry.strip().lstrip("@").lower()
            if not login:
                continue
            if not _GITHUB_USERNAME_RE.match(login):
                raise ValueError(f"Invalid GitHub username '{entry.strip()}' in MAINTAINERS configuration.")
            maintainers.add(login)

    if config_path:
        path = Path(config_path)
        if path.exists():
            try:
                raw = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError) as exc:
                raise ValueError(f"Failed to read maintainer config '{path}': {exc}") from exc
            if not isinstance(raw, dict) or not isinstance(raw.get("maintainers"), list):
                raise ValueError(
                    f"Maintainer config '{path}' must be a JSON object with a 'maintainers' array."
                )
            for entry in raw["maintainers"]:
                if not isinstance(entry, str):
                    raise ValueError(
                        f"Maintainer config '{path}' contains a non-string username entry."
                    )
                login = entry.strip().lstrip("@").lower()
                if not login:
                    continue
                if not _GITHUB_USERNAME_RE.match(login):
                    raise ValueError(f"Invalid GitHub username '{entry}' in maintainer config '{path}'.")
                maintainers.add(login)

    return maintainers


def _get_nested_str(data: dict[str, Any], *keys: str) -> str | None:
    current: Any = data
    for key in keys:
        if not isinstance(current, dict):
            return None
        current = current.get(key)
    return current if isinstance(current, str) else None


def is_release_pr(
    pr: dict[str, Any],
    base_repo_full_name: str,
    maintainers: set[str],
) -> bool:
    """Return True only for maintainer-owned same-repo release PRs from develop -> main."""
    base_ref = _get_nested_str(pr, "base", "ref")
    head_ref = _get_nested_str(pr, "head", "ref")
    head_repo = _get_nested_str(pr, "head", "repo", "full_name")
    base_repo = _get_nested_str(pr, "base", "repo", "full_name") or base_repo_full_name
    author = _get_nested_str(pr, "user", "login")

    if not (base_ref and head_ref and head_repo and base_repo and author):
        return False

    normalized_maintainers = {m.strip().lstrip("@").lower() for m in maintainers if m.strip()}
    if not normalized_maintainers:
        return False

    return (
        base_ref == RELEASE_BASE_BRANCH
        and head_ref == RELEASE_HEAD_BRANCH
        and head_repo.lower() == base_repo.lower()
        and author.lower() in normalized_maintainers
    )


def _strip_ignored_markdown(text: str) -> str:
    cleaned = _HTML_COMMENT_RE.sub(" ", text)
    cleaned = _FENCED_CODE_RE.sub(" ", cleaned)
    cleaned = _INLINE_CODE_RE.sub(" ", cleaned)
    return cleaned


def extract_issue_references(
    body: str | None,
    default_owner: str,
    default_repo: str,
) -> list[IssueReference]:
    """Extract unique, valid local and cross-repository issue references from a PR description.

    Supports plain references (`#123`), closing-keyword references (`Closes #123`,
    `Fixes #123`, `Resolves #123`), cross-repository references (`owner/repo#123`),
    and GitHub issue URLs (`https://github.com/owner/repo/issues/123`).
    Ignores HTML comments, code blocks, inline code, zero/negative numbers, and PR URLs.
    """
    if not body:
        return []

    cleaned = _strip_ignored_markdown(body)
    found: list[IssueReference] = []
    seen: set[tuple[str, str, int]] = set()

    def record(owner: str, repo: str, number_str: str) -> None:
        number = int(number_str)
        if number <= 0:
            return
        if repo in {".", ".."} or repo.endswith("."):
            return
        ref = IssueReference(owner=owner, repo=repo, number=number)
        if ref.key not in seen:
            seen.add(ref.key)
            found.append(ref)

    def handle_issue_url(match: re.Match[str]) -> str:
        record(match.group(1), match.group(2), match.group(3))
        return " "

    cleaned = _GITHUB_ISSUE_URL_RE.sub(handle_issue_url, cleaned)
    # Remove any remaining URLs (such as PR links or anchor links) so fragments are not misread.
    cleaned = _GENERIC_URL_RE.sub(" ", cleaned)

    def handle_cross_repo(match: re.Match[str]) -> str:
        record(match.group(1), match.group(2), match.group(3))
        return " "

    cleaned = _CROSS_REPO_REF_RE.sub(handle_cross_repo, cleaned)

    for match in _LOCAL_REF_RE.finditer(cleaned):
        record(default_owner, default_repo, match.group(1))

    return found


def validate_base_branch(base_ref: str | None) -> RuleResult:
    """Ensure contributor PRs target the required base branch (`develop`)."""
    if base_ref == REQUIRED_BASE_BRANCH:
        return RuleResult(
            rule="Base branch",
            passed=True,
            message=f"PR targets '{REQUIRED_BASE_BRANCH}'.",
        )
    actual = base_ref or "<unknown>"
    return RuleResult(
        rule="Base branch",
        passed=False,
        message=(
            f"PR targets '{actual}', but contributor PRs must target '{REQUIRED_BASE_BRANCH}'. "
            f"Change the PR base branch to '{REQUIRED_BASE_BRANCH}'."
        ),
    )


def validate_issue_exists(issue: dict[str, Any] | None, ref: IssueReference) -> RuleResult:
    """Verify the referenced issue exists and is an issue (not a pull request)."""
    if issue is None:
        return RuleResult(
            rule=f"Issue exists ({ref.label})",
            passed=False,
            message=(
                f"Referenced issue {ref.label} does not exist or is inaccessible. "
                "Update the PR description with a valid open issue reference."
            ),
        )
    if issue.get("pull_request") is not None:
        return RuleResult(
            rule=f"Issue exists ({ref.label})",
            passed=False,
            message=(
                f"Reference {ref.label} is a pull request, not an issue. "
                "Link an open issue assigned to you instead."
            ),
        )
    return RuleResult(
        rule=f"Issue exists ({ref.label})",
        passed=True,
        message=f"Referenced issue {ref.label} exists.",
    )


def validate_issue_status(issue: dict[str, Any], ref: IssueReference) -> RuleResult:
    """Verify the referenced issue is currently open."""
    state = issue.get("state")
    if not isinstance(state, str) or not state:
        return RuleResult(
            rule=f"Issue status ({ref.label})",
            passed=False,
            message=f"Unable to determine the state of issue {ref.label} from GitHub API metadata.",
        )
    if state.lower() != "open":
        return RuleResult(
            rule=f"Issue status ({ref.label})",
            passed=False,
            message=(
                f"Referenced issue {ref.label} is '{state}', not 'open'. "
                "Contributor PRs must link an open issue assigned to the PR author."
            ),
        )
    return RuleResult(
        rule=f"Issue status ({ref.label})",
        passed=True,
        message=f"Referenced issue {ref.label} is open.",
    )


def _extract_assignee_logins(issue: dict[str, Any]) -> list[str]:
    logins: list[str] = []
    seen: set[str] = set()

    assignees = issue.get("assignees")
    if isinstance(assignees, list):
        for entry in assignees:
            if isinstance(entry, dict) and isinstance(entry.get("login"), str):
                login = entry["login"].strip()
                if login and login.lower() not in seen:
                    seen.add(login.lower())
                    logins.append(login)

    if not logins:
        single = issue.get("assignee")
        if isinstance(single, dict) and isinstance(single.get("login"), str):
            login = single["login"].strip()
            if login:
                logins.append(login)

    return logins


def validate_issue_assignment(
    issue: dict[str, Any],
    pr_author: str,
    ref: IssueReference,
) -> RuleResult:
    """Verify the referenced issue is currently assigned to the PR author."""
    assignees = _extract_assignee_logins(issue)
    if not assignees:
        return RuleResult(
            rule=f"Issue assignment ({ref.label})",
            passed=False,
            message=(
                f"Referenced issue {ref.label} is not assigned to anyone. "
                f"Comment on {ref.label} to request assignment from a maintainer before opening a PR."
            ),
        )
    if pr_author.lower() not in {login.lower() for login in assignees}:
        formatted = ", ".join(f"@{login}" for login in assignees)
        return RuleResult(
            rule=f"Issue assignment ({ref.label})",
            passed=False,
            message=(
                f"Referenced issue {ref.label} is assigned to {formatted}, not to PR author @{pr_author}. "
                "You may only open a PR for an issue assigned to you."
            ),
        )
    return RuleResult(
        rule=f"Issue assignment ({ref.label})",
        passed=True,
        message=f"Referenced issue {ref.label} is assigned to @{pr_author}.",
    )


def validate_assignment_timing(
    events: list[dict[str, Any]],
    pr_author: str,
    pr_created_at: str | datetime,
    ref: IssueReference,
) -> RuleResult:
    """Verify the PR author's active assignment occurred strictly before PR creation.

    Processes paginated issue assignment/unassignment events chronologically so a
    later unassign-and-reassign sequence after PR creation is correctly caught.
    """
    pr_created_dt = (
        pr_created_at.astimezone(timezone.utc)
        if isinstance(pr_created_at, datetime)
        else parse_github_timestamp(pr_created_at, context="PR created_at")
    )

    author_lower = pr_author.lower()
    relevant_events: list[tuple[datetime, int, str]] = []

    for index, event in enumerate(events):
        if not isinstance(event, dict):
            raise GitHubAPIError(
                f"Unexpected issue event entry for {ref.label}: expected JSON object."
            )
        event_type = event.get("event")
        if event_type not in {"assigned", "unassigned"}:
            continue
        assignee_login = _get_nested_str(event, "assignee", "login")
        if not assignee_login or assignee_login.lower() != author_lower:
            continue
        event_dt = parse_github_timestamp(
            event.get("created_at"),
            context=f"'{event_type}' event timestamp on {ref.label}",
        )
        relevant_events.append((event_dt, index, event_type))

    if not relevant_events:
        return RuleResult(
            rule=f"Assignment timing ({ref.label})",
            passed=False,
            message=(
                f"Could not verify when @{pr_author} was assigned to {ref.label}: "
                "no matching 'assigned' event was found in the issue history. "
                "Failing closed because assignment before PR creation cannot be confirmed."
            ),
        )

    # Sort chronologically; preserve original API order when timestamps tie.
    relevant_events.sort(key=lambda item: (item[0], item[1]))

    currently_assigned = False
    active_assigned_since: datetime | None = None
    for event_dt, _, event_type in relevant_events:
        if event_type == "assigned":
            if not currently_assigned:
                active_assigned_since = event_dt
                currently_assigned = True
        elif event_type == "unassigned":
            currently_assigned = False
            active_assigned_since = None

    if not currently_assigned or active_assigned_since is None:
        return RuleResult(
            rule=f"Assignment timing ({ref.label})",
            passed=False,
            message=(
                f"Issue event history for {ref.label} does not show an active assignment for @{pr_author}. "
                "Failing closed until assignment timing can be confirmed."
            ),
        )

    assigned_str = active_assigned_since.strftime("%Y-%m-%dT%H:%M:%SZ")
    pr_created_str = pr_created_dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    if active_assigned_since < pr_created_dt:
        return RuleResult(
            rule=f"Assignment timing ({ref.label})",
            passed=True,
            message=(
                f"@{pr_author} was assigned to {ref.label} at {assigned_str}, "
                f"before PR creation at {pr_created_str}."
            ),
        )

    if active_assigned_since == pr_created_dt:
        return RuleResult(
            rule=f"Assignment timing ({ref.label})",
            passed=False,
            message=(
                f"@{pr_author} was assigned to {ref.label} at {assigned_str}, the exact same timestamp "
                f"as PR creation ({pr_created_str}). Under strict before-creation policy, "
                "the issue must be assigned strictly before the PR is opened."
            ),
        )

    return RuleResult(
        rule=f"Assignment timing ({ref.label})",
        passed=False,
        message=(
            f"@{pr_author} was assigned to {ref.label} at {assigned_str}, "
            f"after PR creation at {pr_created_str}. "
            "Contributors must be assigned to the issue before opening a PR. "
            "Close this PR or coordinate with a maintainer after assignment."
        ),
    )


def count_active_assigned_issues(
    client: GitHubClient,
    owner: str,
    repo: str,
    pr_author: str,
) -> tuple[int, list[int]]:
    """Count all open issues (excluding PRs) assigned to pr_author in owner/repo."""
    items = client.list_open_assigned_issues(owner, repo, pr_author)
    issue_numbers: set[int] = set()
    for item in items:
        # GitHub's /issues endpoint includes pull requests; exclude them from issue counts.
        if item.get("pull_request") is not None:
            continue
        state = item.get("state")
        if isinstance(state, str) and state.lower() != "open":
            continue
        number = item.get("number")
        if not isinstance(number, int) or isinstance(number, bool) or number <= 0:
            raise GitHubAPIError(
                f"Unexpected issue number '{number}' in assigned issues response for {owner}/{repo}."
            )
        issue_numbers.add(number)

    sorted_numbers = sorted(issue_numbers)
    return len(sorted_numbers), sorted_numbers


def validate_contribution(
    pr: dict[str, Any],
    repo_full_name: str,
    client: GitHubClient,
    maintainers: set[str],
    max_assigned_issues: int = MAX_ACTIVE_ASSIGNED_ISSUES,
) -> ValidationReport:
    """Run all contribution guardrail checks for a pull request."""
    if "/" not in repo_full_name:
        return ValidationReport(
            passed=False,
            errors=[f"Invalid repository identifier '{repo_full_name}'. Expected 'owner/repo'."],
        )
    owner, repo = repo_full_name.split("/", 1)
    if not owner or not repo:
        return ValidationReport(
            passed=False,
            errors=[f"Invalid repository identifier '{repo_full_name}'. Expected 'owner/repo'."],
        )

    pr_author = _get_nested_str(pr, "user", "login")
    if not pr_author:
        return ValidationReport(
            passed=False,
            errors=["Unable to determine PR author from GitHub pull request metadata."],
        )

    base_ref = _get_nested_str(pr, "base", "ref")
    pr_created_raw = pr.get("created_at")
    pr_body = pr.get("body") if isinstance(pr.get("body"), str) else ""

    if is_release_pr(pr, repo_full_name, maintainers):
        msg = (
            f"Exempt: maintainer release PR by @{pr_author} from "
            f"'{RELEASE_HEAD_BRANCH}' to '{RELEASE_BASE_BRANCH}'."
        )
        return ValidationReport(
            passed=True,
            exempt=True,
            results=[RuleResult(rule="Maintainer release exemption", passed=True, message=msg)],
        )

    results: list[RuleResult] = []
    errors: list[str] = []

    base_result = validate_base_branch(base_ref)
    results.append(base_result)
    if not base_result.passed:
        errors.append(base_result.message)
        return ValidationReport(passed=False, results=results, errors=errors)

    try:
        pr_created_dt = parse_github_timestamp(pr_created_raw, context="PR created_at")
    except GitHubAPIError as exc:
        msg = str(exc)
        results.append(RuleResult(rule="PR metadata", passed=False, message=msg))
        errors.append(msg)
        return ValidationReport(passed=False, results=results, errors=errors)

    references = extract_issue_references(pr_body, default_owner=owner, default_repo=repo)
    if not references:
        msg = (
            "No valid issue reference found in the PR description. "
            "Add a link such as 'Closes #123', 'Fixes #123', 'Resolves #123', '#123', "
            "or 'owner/repo#123' referencing an open issue assigned to you."
        )
        results.append(RuleResult(rule="Linked issue", passed=False, message=msg))
        errors.append(msg)
        return ValidationReport(passed=False, results=results, errors=errors)

    ref_summary = ", ".join(ref.label for ref in references)
    results.append(
        RuleResult(
            rule="Linked issue",
            passed=True,
            message=f"Found issue reference(s): {ref_summary}.",
        )
    )

    for ref in references:
        try:
            issue = client.get_issue(ref.owner, ref.repo, ref.number)
        except GitHubAPIError as exc:
            msg = f"Failed to fetch referenced issue {ref.label}: {exc}"
            results.append(RuleResult(rule=f"Issue exists ({ref.label})", passed=False, message=msg))
            errors.append(msg)
            continue

        exists_result = validate_issue_exists(issue, ref)
        results.append(exists_result)
        if not exists_result.passed or issue is None:
            errors.append(exists_result.message)
            continue

        status_result = validate_issue_status(issue, ref)
        results.append(status_result)
        if not status_result.passed:
            errors.append(status_result.message)
            continue

        assignment_result = validate_issue_assignment(issue, pr_author, ref)
        results.append(assignment_result)
        if not assignment_result.passed:
            errors.append(assignment_result.message)
            continue

        try:
            events = client.get_issue_events(ref.owner, ref.repo, ref.number)
            timing_result = validate_assignment_timing(events, pr_author, pr_created_dt, ref)
        except GitHubAPIError as exc:
            msg = f"Failed to fetch assignment events for {ref.label}: {exc}"
            timing_result = RuleResult(
                rule=f"Assignment timing ({ref.label})",
                passed=False,
                message=msg,
            )

        results.append(timing_result)
        if not timing_result.passed:
            errors.append(timing_result.message)

    try:
        active_count, active_numbers = count_active_assigned_issues(client, owner, repo, pr_author)
        if active_count <= max_assigned_issues:
            numbers_str = (
                f" ({', '.join(f'#{n}' for n in active_numbers)})" if active_numbers else ""
            )
            count_result = RuleResult(
                rule="Active assigned issue limit",
                passed=True,
                message=(
                    f"@{pr_author} has {active_count} open assigned issue(s) in {repo_full_name}"
                    f"{numbers_str}, within the limit of {max_assigned_issues}."
                ),
            )
        else:
            numbers_str = ", ".join(f"#{n}" for n in active_numbers)
            count_result = RuleResult(
                rule="Active assigned issue limit",
                passed=False,
                message=(
                    f"@{pr_author} currently has {active_count} open assigned issues in {repo_full_name} "
                    f"({numbers_str}), which exceeds the maximum limit of {max_assigned_issues}. "
                    "Close or ask a maintainer to unassign an issue before contributing to another."
                ),
            )
    except GitHubAPIError as exc:
        count_result = RuleResult(
            rule="Active assigned issue limit",
            passed=False,
            message=f"Failed to count open assigned issues for @{pr_author}: {exc}",
        )

    results.append(count_result)
    if not count_result.passed:
        errors.append(count_result.message)

    return ValidationReport(passed=not errors, results=results, errors=errors)


def format_report(report: ValidationReport) -> str:
    """Format a ValidationReport as concise human-readable text."""
    lines = ["Contribution Guardrails Report", "=============================="]
    for item in report.results:
        status = "PASS" if item.passed else "FAIL"
        lines.append(f"[{status}] {item.rule}: {item.message}")
    if report.errors and not report.results:
        for err in report.errors:
            lines.append(f"[FAIL] {err}")
    lines.append("")
    if report.passed:
        lines.append("Result: PASSED")
    else:
        lines.append(f"Result: FAILED ({len(report.errors)} issue(s) found)")
    return "\n".join(lines)


def _write_step_summary(report: ValidationReport, summary_path: str | None) -> None:
    if not summary_path:
        return
    try:
        status_label = "Passed (Exempt)" if report.exempt else ("Passed" if report.passed else "Failed")
        lines = [f"### Contribution Guardrails — {status_label}", ""]
        if report.results:
            lines.append("| Status | Check | Details |")
            lines.append("| --- | --- | --- |")
            for item in report.results:
                badge = "PASS" if item.passed else "FAIL"
                safe_rule = item.rule.replace("|", "\\|")
                safe_msg = item.message.replace("|", "\\|").replace("\n", " ")
                lines.append(f"| {badge} | {safe_rule} | {safe_msg} |")
        elif report.errors:
            for err in report.errors:
                lines.append(f"- **FAIL:** {err}")
        lines.append("")
        with open(summary_path, "a", encoding="utf-8") as handle:
            handle.write("\n".join(lines))
    except OSError:
        # Step summary is best-effort and must not override validation outcome.
        pass


def load_event_payload(event_path: str) -> dict[str, Any]:
    """Load the GitHub Actions event JSON payload."""
    try:
        raw = json.loads(Path(event_path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise GitHubAPIError(f"Unable to read GitHub event payload at '{event_path}': {exc}") from exc
    if not isinstance(raw, dict):
        raise GitHubAPIError("GitHub event payload must be a JSON object.")
    return raw


def main() -> int:
    repo_full_name = os.environ.get("GITHUB_REPOSITORY", "").strip()
    event_path = os.environ.get("GITHUB_EVENT_PATH", "").strip()
    token = os.environ.get("GITHUB_TOKEN", "").strip()
    api_url = os.environ.get("GITHUB_API_URL", DEFAULT_API_URL).strip() or DEFAULT_API_URL
    maintainers_env = os.environ.get("MAINTAINERS", "")
    maintainers_config_path = os.environ.get("MAINTAINERS_CONFIG_PATH", ".github/maintainers.json")
    summary_path = os.environ.get("GITHUB_STEP_SUMMARY")

    if not repo_full_name or "/" not in repo_full_name:
        print("Error: GITHUB_REPOSITORY environment variable must be set as 'owner/repo'.", file=sys.stderr)
        return 1
    if not event_path:
        print("Error: GITHUB_EVENT_PATH environment variable is required.", file=sys.stderr)
        return 1
    if not token:
        print("Error: GITHUB_TOKEN environment variable is required to query GitHub API metadata.", file=sys.stderr)
        return 1

    try:
        maintainers = load_maintainers(env_value=maintainers_env, config_path=maintainers_config_path)
    except ValueError as exc:
        report = ValidationReport(passed=False, errors=[f"Maintainer configuration error: {exc}"])
        print(format_report(report), file=sys.stderr)
        _write_step_summary(report, summary_path)
        return 1

    try:
        event = load_event_payload(event_path)
        event_pr = event.get("pull_request")
        if not isinstance(event_pr, dict):
            raise GitHubAPIError("Event payload does not contain pull_request metadata.")
        pr_number = event_pr.get("number")
        if not isinstance(pr_number, int) or isinstance(pr_number, bool) or pr_number <= 0:
            raise GitHubAPIError("Event payload contains an invalid pull request number.")

        owner, repo = repo_full_name.split("/", 1)
        client = GitHubClient(token=token, api_url=api_url)
        pr = client.get_pull_request(owner, repo, pr_number)
    except GitHubAPIError as exc:
        report = ValidationReport(passed=False, errors=[str(exc)])
        print(format_report(report), file=sys.stderr)
        _write_step_summary(report, summary_path)
        return 1

    report = validate_contribution(
        pr=pr,
        repo_full_name=repo_full_name,
        client=client,
        maintainers=maintainers,
    )
    print(format_report(report))
    _write_step_summary(report, summary_path)
    return 0 if report.passed else 1


if __name__ == "__main__":
    raise SystemExit(main())
