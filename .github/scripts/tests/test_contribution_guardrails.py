#!/usr/bin/env python3
"""Unit tests for .github/scripts/contribution_guardrails.py using mocked GitHub API responses."""

from __future__ import annotations

import io
import json
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

SCRIPTS_DIR = Path(__file__).resolve().parent.parent
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import contribution_guardrails as cg  # noqa: E402

REPO = "piyusshhjangid/CollabSpace"
OWNER = "piyusshhjangid"
REPO_NAME = "CollabSpace"
MAINTAINERS = {"repo-maintainer"}


def make_pr(
    *,
    author: str = "contributor1",
    base_ref: str = "develop",
    head_ref: str = "feat/my-fix",
    head_repo: str = "contributor1/CollabSpace",
    base_repo: str = REPO,
    body: str = "Closes #69",
    created_at: str = "2026-02-01T12:00:00Z",
    number: int = 101,
) -> dict:
    return {
        "number": number,
        "user": {"login": author},
        "base": {"ref": base_ref, "repo": {"full_name": base_repo}},
        "head": {"ref": head_ref, "repo": {"full_name": head_repo} if head_repo else None},
        "body": body,
        "created_at": created_at,
    }


def make_issue(
    number: int = 69,
    *,
    state: str = "open",
    assignees: list[str] | None = None,
    is_pr: bool = False,
) -> dict:
    assignee_objs = [{"login": login} for login in (assignees or [])]
    data: dict = {
        "number": number,
        "state": state,
        "assignees": assignee_objs,
        "assignee": assignee_objs[0] if assignee_objs else None,
    }
    if is_pr:
        data["pull_request"] = {"url": f"https://api.github.com/repos/{REPO}/pulls/{number}"}
    return data


def make_event(event_type: str, login: str, created_at: str) -> dict:
    return {
        "event": event_type,
        "assignee": {"login": login},
        "created_at": created_at,
    }


class FakeClient:
    """In-memory fake GitHubClient for unit tests (never performs network calls)."""

    def __init__(
        self,
        *,
        issues: dict[tuple[str, str, int], dict | None] | None = None,
        events: dict[tuple[str, str, int], list[dict]] | None = None,
        assigned_issues: list[dict] | None = None,
        issue_error: cg.GitHubAPIError | None = None,
        events_error: cg.GitHubAPIError | None = None,
        assigned_error: cg.GitHubAPIError | None = None,
    ) -> None:
        self.issues = issues or {}
        self.events = events or {}
        self.assigned_issues = assigned_issues if assigned_issues is not None else []
        self.issue_error = issue_error
        self.events_error = events_error
        self.assigned_error = assigned_error
        self.calls: list[str] = []

    def get_issue(self, owner: str, repo: str, issue_number: int) -> dict | None:
        self.calls.append(f"get_issue:{owner}/{repo}#{issue_number}")
        if self.issue_error:
            raise self.issue_error
        return self.issues.get((owner.lower(), repo.lower(), issue_number))

    def get_issue_events(self, owner: str, repo: str, issue_number: int) -> list[dict]:
        self.calls.append(f"get_issue_events:{owner}/{repo}#{issue_number}")
        if self.events_error:
            raise self.events_error
        return list(self.events.get((owner.lower(), repo.lower(), issue_number), []))

    def list_open_assigned_issues(self, owner: str, repo: str, assignee: str) -> list[dict]:
        self.calls.append(f"list_open_assigned_issues:{owner}/{repo}:{assignee}")
        if self.assigned_error:
            raise self.assigned_error
        return list(self.assigned_issues)


class MockHTTPResponse:
    """Minimal context-manager mock for urllib.request.urlopen responses."""

    def __init__(self, body: object, headers: dict[str, str] | None = None) -> None:
        self._bytes = json.dumps(body).encode("utf-8") if not isinstance(body, str) else body.encode("utf-8")
        self.headers = headers or {}

    def read(self) -> bytes:
        return self._bytes

    def __enter__(self) -> MockHTTPResponse:
        return self

    def __exit__(self, *args: object) -> bool:
        return False


def make_http_error(code: int, message: str, headers: dict[str, str] | None = None) -> urllib.error.HTTPError:
    fp = io.BytesIO(json.dumps({"message": message}).encode("utf-8"))
    return urllib.error.HTTPError(
        url="https://api.github.com/test",
        code=code,
        msg=message,
        hdrs=headers or {},  # type: ignore[arg-type]
        fp=fp,
    )


class TestBaseBranchAndReleaseExemption(unittest.TestCase):
    def test_pr_targeting_develop_passes_base_branch_and_full_validation(self) -> None:
        pr = make_pr(base_ref="develop", author="contributor1", body="Closes #69")
        key = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(
            issues={key: make_issue(69, state="open", assignees=["contributor1"])},
            events={key: [make_event("assigned", "contributor1", "2026-02-01T11:00:00Z")]},
            assigned_issues=[make_issue(69, state="open", assignees=["contributor1"])],
        )
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertTrue(report.passed)
        self.assertFalse(report.exempt)
        self.assertEqual(report.errors, [])

    def test_pr_targeting_main_fails_for_contributors(self) -> None:
        pr = make_pr(base_ref="main", head_ref="feat/my-fix", author="contributor1")
        client = FakeClient()
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertFalse(report.exempt)
        self.assertTrue(any("develop" in err for err in report.errors))

    def test_pr_targeting_other_branch_fails(self) -> None:
        pr = make_pr(base_ref="release/v1", author="contributor1")
        client = FakeClient()
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("release/v1" in err and "develop" in err for err in report.errors))

    def test_maintainer_release_pr_from_develop_to_main_is_exempt(self) -> None:
        pr = make_pr(
            author="repo-maintainer",
            base_ref="main",
            head_ref="develop",
            head_repo=REPO,
            base_repo=REPO,
            body="Release PR without linked issue",
        )
        client = FakeClient()
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertTrue(report.passed)
        self.assertTrue(report.exempt)
        self.assertEqual(client.calls, [])

    def test_maintainer_release_exemption_is_case_insensitive(self) -> None:
        pr = make_pr(
            author="Repo-Maintainer",
            base_ref="main",
            head_ref="develop",
            head_repo=REPO,
            base_repo=REPO,
        )
        self.assertTrue(cg.is_release_pr(pr, REPO, MAINTAINERS))

    def test_ordinary_contributor_pr_from_develop_to_main_is_not_exempt(self) -> None:
        pr_same_repo = make_pr(
            author="contributor1",
            base_ref="main",
            head_ref="develop",
            head_repo=REPO,
            base_repo=REPO,
        )
        pr_fork = make_pr(
            author="contributor1",
            base_ref="main",
            head_ref="develop",
            head_repo="contributor1/CollabSpace",
            base_repo=REPO,
        )
        self.assertFalse(cg.is_release_pr(pr_same_repo, REPO, MAINTAINERS))
        self.assertFalse(cg.is_release_pr(pr_fork, REPO, MAINTAINERS))
        report = cg.validate_contribution(pr_same_repo, REPO, FakeClient(), MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertFalse(report.exempt)

    def test_fork_develop_branch_even_by_maintainer_is_not_exempt(self) -> None:
        pr = make_pr(
            author="repo-maintainer",
            base_ref="main",
            head_ref="develop",
            head_repo="repo-maintainer/CollabSpace-fork",
            base_repo=REPO,
        )
        self.assertFalse(cg.is_release_pr(pr, REPO, MAINTAINERS))

    def test_maintainer_feature_branch_to_main_is_not_exempt(self) -> None:
        pr = make_pr(
            author="repo-maintainer",
            base_ref="main",
            head_ref="hotfix/urgent",
            head_repo=REPO,
            base_repo=REPO,
        )
        self.assertFalse(cg.is_release_pr(pr, REPO, MAINTAINERS))

    def test_empty_maintainers_never_exempts(self) -> None:
        pr = make_pr(
            author="repo-maintainer",
            base_ref="main",
            head_ref="develop",
            head_repo=REPO,
            base_repo=REPO,
        )
        self.assertFalse(cg.is_release_pr(pr, REPO, set()))


class TestIssueReferences(unittest.TestCase):
    def test_pr_with_no_linked_issue_fails(self) -> None:
        pr = make_pr(body="Refactor helper utilities with no issue link.")
        report = cg.validate_contribution(pr, REPO, FakeClient(), MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("issue reference" in err.lower() for err in report.errors))

    def test_valid_issue_references_parsed_correctly(self) -> None:
        body = (
            "Summary #12\n"
            "Closes #34\n"
            "Fixes #56\n"
            "Resolves #78\n"
            "Duplicate fixes #34\n"
            "Cross-repo org/other-repo#90\n"
            "URL https://github.com/acme/widgets/issues/99#issuecomment-555\n"
        )
        refs = cg.extract_issue_references(body, OWNER, REPO_NAME)
        self.assertEqual(
            [(r.owner, r.repo, r.number) for r in refs],
            [
                ("acme", "widgets", 99),
                ("org", "other-repo", 90),
                (OWNER, REPO_NAME, 12),
                (OWNER, REPO_NAME, 34),
                (OWNER, REPO_NAME, 56),
                (OWNER, REPO_NAME, 78),
            ],
        )

    def test_ignores_comments_code_blocks_pr_urls_and_invalid_numbers(self) -> None:
        body = (
            "<!-- Closes #11 -->\n"
            "```md\nFixes #22\n```\n"
            "Inline example `Resolves #33`.\n"
            "PR link https://github.com/piyusshhjangid/CollabSpace/pull/44#discussion_r999\n"
            "Invalid Closes #0 and Fixes #-5 and foo#66 and #77abc\n"
        )
        refs = cg.extract_issue_references(body, OWNER, REPO_NAME)
        self.assertEqual(refs, [])

    def test_cross_repo_issue_is_validated(self) -> None:
        pr = make_pr(body="Fixes acme/shared-lib#15", author="contributor1")
        ref_key = ("acme", "shared-lib", 15)
        client = FakeClient(
            issues={ref_key: make_issue(15, state="open", assignees=["contributor1"])},
            events={ref_key: [make_event("assigned", "contributor1", "2026-01-30T10:00:00Z")]},
            assigned_issues=[make_issue(69, state="open", assignees=["contributor1"])],
        )
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertTrue(report.passed)
        self.assertIn("get_issue:acme/shared-lib#15", client.calls)
        self.assertIn(f"list_open_assigned_issues:{REPO}:contributor1", client.calls)


class TestIssueExistenceStatusAndAssignment(unittest.TestCase):
    def test_missing_issue_fails(self) -> None:
        pr = make_pr(body="Closes #999")
        client = FakeClient(issues={})
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("does not exist" in err for err in report.errors))

    def test_pull_request_reference_is_rejected_as_issue(self) -> None:
        pr = make_pr(body="Closes #50")
        key = (OWNER.lower(), REPO_NAME.lower(), 50)
        client = FakeClient(issues={key: make_issue(50, is_pr=True, assignees=["contributor1"])})
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("pull request" in err.lower() for err in report.errors))

    def test_closed_issue_fails(self) -> None:
        pr = make_pr(body="Closes #69")
        key = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(issues={key: make_issue(69, state="closed", assignees=["contributor1"])})
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("closed" in err.lower() for err in report.errors))

    def test_invalid_second_reference_is_not_silently_ignored(self) -> None:
        pr = make_pr(body="Closes #69 and also references #404", author="contributor1")
        key69 = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(
            issues={key69: make_issue(69, state="open", assignees=["contributor1"])},
            events={key69: [make_event("assigned", "contributor1", "2026-01-31T00:00:00Z")]},
            assigned_issues=[make_issue(69, state="open", assignees=["contributor1"])],
        )
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("#404" in err for err in report.errors))

    def test_issue_assigned_to_pr_author_passes(self) -> None:
        ref = cg.IssueReference(OWNER, REPO_NAME, 69)
        result = cg.validate_issue_assignment(
            make_issue(69, assignees=["someone-else", "Contributor1"]),
            "contributor1",
            ref,
        )
        self.assertTrue(result.passed)

    def test_issue_assigned_to_another_contributor_fails(self) -> None:
        pr = make_pr(author="contributor1", body="Closes #69")
        key = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(issues={key: make_issue(69, state="open", assignees=["other-dev"])})
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("@other-dev" in err for err in report.errors))

    def test_issue_not_assigned_fails(self) -> None:
        pr = make_pr(author="contributor1", body="Closes #69")
        key = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(issues={key: make_issue(69, state="open", assignees=[])})
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("not assigned" in err.lower() for err in report.errors))


class TestAssignmentTiming(unittest.TestCase):
    def setUp(self) -> None:
        self.ref = cg.IssueReference(OWNER, REPO_NAME, 69)

    def test_assignment_before_pr_creation_passes(self) -> None:
        events = [make_event("assigned", "contributor1", "2026-02-01T11:59:59Z")]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertTrue(result.passed)

    def test_assignment_after_pr_creation_fails(self) -> None:
        events = [make_event("assigned", "contributor1", "2026-02-01T12:00:01Z")]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertFalse(result.passed)
        self.assertIn("after PR creation", result.message)

    def test_assignment_at_exact_pr_creation_timestamp_fails(self) -> None:
        events = [make_event("assigned", "contributor1", "2026-02-01T12:00:00Z")]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertFalse(result.passed)
        self.assertIn("exact same timestamp", result.message)

    def test_assignment_timing_normalizes_timezone_offsets(self) -> None:
        # 2026-02-01T17:30:00+05:30 is the exact same instant as 2026-02-01T12:00:00Z.
        events = [make_event("assigned", "contributor1", "2026-02-01T17:30:00+05:30")]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertFalse(result.passed)
        self.assertIn("exact same timestamp", result.message)

    def test_reassign_after_unassign_uses_latest_assignment_timestamp(self) -> None:
        events = [
            make_event("assigned", "contributor1", "2026-01-20T10:00:00Z"),
            make_event("unassigned", "contributor1", "2026-01-25T10:00:00Z"),
            make_event("assigned", "contributor1", "2026-02-01T13:00:00Z"),
        ]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertFalse(result.passed)
        self.assertIn("after PR creation", result.message)

    def test_missing_assignment_event_fails_closed(self) -> None:
        events = [make_event("assigned", "other-user", "2026-01-20T10:00:00Z")]
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", self.ref)
        self.assertFalse(result.passed)
        self.assertIn("Failing closed", result.message)


class TestActiveAssignedIssueLimit(unittest.TestCase):
    def _run_with_assigned(self, assigned_items: list[dict]) -> cg.ValidationReport:
        pr = make_pr(author="contributor1", body="Closes #69")
        key = (OWNER.lower(), REPO_NAME.lower(), 69)
        client = FakeClient(
            issues={key: make_issue(69, state="open", assignees=["contributor1"])},
            events={key: [make_event("assigned", "contributor1", "2026-01-31T12:00:00Z")]},
            assigned_issues=assigned_items,
        )
        return cg.validate_contribution(pr, REPO, client, MAINTAINERS)

    def test_zero_open_assigned_issues_passes_count_rule(self) -> None:
        client = FakeClient(assigned_issues=[])
        count, numbers = cg.count_active_assigned_issues(client, OWNER, REPO_NAME, "contributor1")
        self.assertEqual((count, numbers), (0, []))
        report = self._run_with_assigned([])
        self.assertTrue(report.passed)

    def test_one_open_assigned_issue_passes(self) -> None:
        report = self._run_with_assigned([make_issue(69, assignees=["contributor1"])])
        self.assertTrue(report.passed)

    def test_two_open_assigned_issues_passes(self) -> None:
        report = self._run_with_assigned(
            [
                make_issue(69, assignees=["contributor1"]),
                make_issue(70, assignees=["contributor1"]),
            ]
        )
        self.assertTrue(report.passed)

    def test_three_open_assigned_issues_fails(self) -> None:
        report = self._run_with_assigned(
            [
                make_issue(69, assignees=["contributor1"]),
                make_issue(70, assignees=["contributor1"]),
                make_issue(71, assignees=["contributor1"]),
            ]
        )
        self.assertFalse(report.passed)
        self.assertTrue(any("3 open assigned issues" in err and "limit of 2" in err for err in report.errors))

    def test_pull_requests_are_excluded_from_assigned_issue_count(self) -> None:
        client = FakeClient(
            assigned_issues=[
                make_issue(69, assignees=["contributor1"]),
                make_issue(70, assignees=["contributor1"]),
                make_issue(101, assignees=["contributor1"], is_pr=True),
            ]
        )
        count, numbers = cg.count_active_assigned_issues(client, OWNER, REPO_NAME, "contributor1")
        self.assertEqual((count, numbers), (2, [69, 70]))

    def test_closed_issues_are_excluded_from_assigned_issue_count(self) -> None:
        client = FakeClient(
            assigned_issues=[
                make_issue(69, state="open", assignees=["contributor1"]),
                make_issue(70, state="closed", assignees=["contributor1"]),
                make_issue(71, state="CLOSED", assignees=["contributor1"]),
                make_issue(72, state="open", assignees=["contributor1"]),
            ]
        )
        count, numbers = cg.count_active_assigned_issues(client, OWNER, REPO_NAME, "contributor1")
        self.assertEqual((count, numbers), (2, [69, 72]))

    def test_list_open_assigned_issues_requests_open_state_and_encoded_assignee(self) -> None:
        seen_urls: list[str] = []

        class FakeOpener:
            def open(self, req: object, timeout: int = 15) -> MockHTTPResponse:
                seen_urls.append(getattr(req, "full_url"))
                return MockHTTPResponse([make_issue(69, state="open")])

        client = cg.GitHubClient(token="fake-token")
        with mock.patch("urllib.request.build_opener", return_value=FakeOpener()):
            items = client.list_open_assigned_issues(OWNER, REPO_NAME, "user+name")

        self.assertEqual(len(items), 1)
        self.assertEqual(len(seen_urls), 1)
        self.assertIn("state=open", seen_urls[0])
        self.assertIn("per_page=100", seen_urls[0])
        self.assertIn("assignee=user%2Bname", seen_urls[0])


class TestPaginationAndAPIErrors(unittest.TestCase):
    def _mock_opener(self, side_effect: object) -> mock.Mock:
        opener = mock.Mock()
        opener.open.side_effect = side_effect
        return opener

    def test_api_pagination_is_handled_correctly(self) -> None:
        page1 = [make_issue(1), make_issue(2)]
        page2 = [make_issue(3)]
        responses = [
            MockHTTPResponse(
                page1,
                headers={
                    "Link": '<https://api.github.com/repos/piyusshhjangid/CollabSpace/issues?page=2>; rel="next"'
                },
            ),
            MockHTTPResponse(page2, headers={}),
        ]

        client = cg.GitHubClient(token="fake-token")
        opener = self._mock_opener(responses)
        with mock.patch("urllib.request.build_opener", return_value=opener):
            count, numbers = cg.count_active_assigned_issues(client, OWNER, REPO_NAME, "contributor1")

        self.assertEqual((count, numbers), (3, [1, 2, 3]))
        self.assertEqual(opener.open.call_count, 2)

    def test_issue_events_pagination_is_handled_correctly(self) -> None:
        page1 = [make_event("assigned", "contributor1", "2026-01-20T10:00:00Z")]
        page2 = [
            make_event("unassigned", "contributor1", "2026-01-25T10:00:00Z"),
            make_event("assigned", "contributor1", "2026-02-01T13:00:00Z"),
        ]
        responses = [
            MockHTTPResponse(
                page1,
                headers={
                    "Link": '<https://api.github.com/repos/piyusshhjangid/CollabSpace/issues/69/events?page=2>; rel="next"'
                },
            ),
            MockHTTPResponse(page2, headers={}),
        ]

        client = cg.GitHubClient(token="fake-token")
        opener = self._mock_opener(responses)
        with mock.patch("urllib.request.build_opener", return_value=opener):
            events = client.get_issue_events(OWNER, REPO_NAME, 69)

        self.assertEqual(opener.open.call_count, 2)
        ref = cg.IssueReference(OWNER, REPO_NAME, 69)
        result = cg.validate_assignment_timing(events, "contributor1", "2026-02-01T12:00:00Z", ref)
        self.assertFalse(result.passed)
        self.assertIn("after PR creation", result.message)

    def test_pagination_refuses_cross_origin_next_link(self) -> None:
        response = MockHTTPResponse(
            [make_issue(1)],
            headers={"Link": '<https://evil.example.com/steal-token>; rel="next"'},
        )
        client = cg.GitHubClient(token="fake-token")
        opener = self._mock_opener([response])
        with mock.patch("urllib.request.build_opener", return_value=opener):
            with self.assertRaises(cg.GitHubAPIError) as ctx:
                client.list_open_assigned_issues(OWNER, REPO_NAME, "contributor1")
        self.assertIn("outside configured origin", str(ctx.exception))

    def test_redirect_handler_blocks_cross_origin_redirects(self) -> None:
        import urllib.request

        handler = cg._SameOriginRedirectHandler("https://api.github.com")
        req = urllib.request.Request("https://api.github.com/repos/a/b/issues/1")
        with self.assertRaises(cg.GitHubAPIError) as ctx:
            handler.redirect_request(
                req,
                io.BytesIO(),
                302,
                "Found",
                {},
                "https://evil.example.com/steal",
            )
        self.assertIn("outside configured origin", str(ctx.exception))

        same_origin_req = handler.redirect_request(
            req,
            io.BytesIO(),
            301,
            "Moved Permanently",
            {},
            "https://api.github.com/repositories/123/issues/1",
        )
        self.assertEqual(
            same_origin_req.full_url,
            "https://api.github.com/repositories/123/issues/1",
        )

    def test_api_errors_produce_clear_failure_messages(self) -> None:
        pr = make_pr(author="contributor1", body="Closes #69")
        client = FakeClient(
            issue_error=cg.GitHubAPIError("GitHub API rate limit exceeded (HTTP 403).", status_code=403),
            assigned_error=cg.GitHubAPIError("GitHub API access denied (HTTP 403).", status_code=403),
        )
        report = cg.validate_contribution(pr, REPO, client, MAINTAINERS)
        self.assertFalse(report.passed)
        self.assertTrue(any("rate limit" in err.lower() for err in report.errors))
        self.assertTrue(any("access denied" in err.lower() for err in report.errors))

    def test_http_client_handles_401_403_429_and_bad_json(self) -> None:
        client = cg.GitHubClient(token="fake-token")

        opener = self._mock_opener(make_http_error(401, "Bad credentials"))
        with mock.patch("urllib.request.build_opener", return_value=opener):
            with self.assertRaises(cg.GitHubAPIError) as ctx:
                client.get_pull_request(OWNER, REPO_NAME, 1)
        self.assertIn("401", str(ctx.exception))

        opener = self._mock_opener(
            make_http_error(403, "API rate limit exceeded", {"X-RateLimit-Remaining": "0"})
        )
        with mock.patch("urllib.request.build_opener", return_value=opener):
            with self.assertRaises(cg.GitHubAPIError) as ctx:
                client.get_pull_request(OWNER, REPO_NAME, 1)
        self.assertIn("rate limit", str(ctx.exception).lower())

        opener = self._mock_opener(
            make_http_error(429, "Too many requests", {"Retry-After": "60"})
        )
        with mock.patch("urllib.request.build_opener", return_value=opener):
            with self.assertRaises(cg.GitHubAPIError) as ctx:
                client.get_pull_request(OWNER, REPO_NAME, 1)
        self.assertIn("429", str(ctx.exception))

        opener = self._mock_opener([MockHTTPResponse("{not-json")])
        with mock.patch("urllib.request.build_opener", return_value=opener):
            with self.assertRaises(cg.GitHubAPIError) as ctx:
                client.get_pull_request(OWNER, REPO_NAME, 1)
        self.assertIn("invalid JSON", str(ctx.exception))

    def test_load_maintainers_from_env_and_config_file(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            config = Path(tmpdir) / "maintainers.json"
            config.write_text(json.dumps({"maintainers": ["@Alice", "bob"]}), encoding="utf-8")
            result = cg.load_maintainers("carol, @Dave", config)
            self.assertEqual(result, {"alice", "bob", "carol", "dave"})

            config.write_text(json.dumps({"invalid": []}), encoding="utf-8")
            with self.assertRaises(ValueError):
                cg.load_maintainers("", config)


class TestWorkflowSecurity(unittest.TestCase):
    def test_fork_pr_workflow_does_not_execute_fork_code(self) -> None:
        workflow_path = SCRIPTS_DIR.parent / "workflows" / "contribution-guardrails.yml"
        content = workflow_path.read_text(encoding="utf-8")

        self.assertIn("pull_request:", content)
        self.assertNotIn("pull_request_target:", content)
        self.assertIn("ref: ${{ github.event.repository.default_branch }}", content)
        self.assertIn("persist-credentials: false", content)
        self.assertIn("contents: read", content)
        self.assertIn("issues: read", content)
        self.assertIn("pull-requests: read", content)
        self.assertNotIn("write", content)
        # Ensure untrusted PR body/title/head fields are never interpolated in shell commands.
        self.assertNotIn("github.event.pull_request.body", content)
        self.assertNotIn("github.event.pull_request.title", content)
        self.assertNotIn("github.event.pull_request.head", content)
        # Ensure no GitHub Actions expression interpolation appears inside any `run:` line.
        for line in content.splitlines():
            stripped = line.strip()
            if stripped.startswith("run:"):
                self.assertNotIn("${{", stripped)


if __name__ == "__main__":
    unittest.main()
