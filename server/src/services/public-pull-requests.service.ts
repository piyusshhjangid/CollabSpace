import { badRequest, notFound, serviceUnavailable } from "../lib/AppError.js";
import { assertPublicRepositoryName } from "./repo-atlas.service.js";

export type CheckState = "passing" | "failing" | "pending";
export type PullRequestCheck = { name: string; state: CheckState; url: string | null };
/** Why there is no state: GitHub has no checks, this server may not see them, or GitHub can't be asked. */
export type UnavailableReason = "NO_CHECKS" | "NO_PERMISSION" | "ERROR";
export type PullRequestChecks =
  | { state: CheckState; checks: PullRequestCheck[] }
  | { state: "unavailable"; reason: UnavailableReason; checks: [] };
export type PullRequestReview = "APPROVED" | "CHANGES_REQUESTED" | "DISMISSED" | "COMMENTED" | "NONE" | "UNKNOWN";

type Repository = { private?: boolean; default_branch?: string };
type Pull = {
  number: number;
  title: string;
  html_url: string;
  draft?: boolean;
  updated_at: string;
  user: { login: string; avatar_url?: string } | null;
  base: { ref: string };
};

type RollupContext =
  | { __typename: "CheckRun"; name: string; status: string; conclusion: string | null; detailsUrl: string | null }
  | { __typename: "StatusContext"; context: string; state: string; targetUrl: string | null };
type Rollup = { state: string; contexts: { nodes: Array<RollupContext | null> } };
type PullDetails = {
  commits: { nodes: Array<{ commit: { statusCheckRollup: Rollup | null } }> } | null;
  reviewDecision: string | null;
  latestOpinionatedReviews: { nodes: Array<{ state: string } | null> } | null;
  latestReviews: { nodes: Array<{ author: { login: string } | null } | null> } | null;
};
type DetailsResponse = {
  data?: { repository?: { develop?: { name: string } | null; [pull: `p${number}`]: PullDetails | null } | null } | null;
  errors?: Array<{ type?: string; path?: Array<string | number> }>;
};

const PAGE_SIZE = 20;
const MAX_PAGE = 50;

// One query for a whole page of the list. With REST it would be three requests per pull
// request, because check runs, commit statuses and reviews are separate there.
// Anybody may review in a public repository, so only opinions of people with write access count.
const PULL_FIELDS = `commits(last: 1) { nodes { commit { statusCheckRollup { state contexts(first: 100) { nodes {
  __typename
  ... on CheckRun { name status conclusion detailsUrl }
  ... on StatusContext { context state targetUrl }
} } } } } }
reviewDecision
latestOpinionatedReviews(first: 20, writersOnly: true) { nodes { state } }
latestReviews(first: 20) { nodes { author { login } } }`;

const PASSING = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const FAILING = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);
const ORDER: CheckState[] = ["failing", "pending", "passing"];

const unavailable = (reason: UnavailableReason): PullRequestChecks => ({ state: "unavailable", reason, checks: [] });
const githubToken = () => process.env.GITHUB_FALLBACK_TOKEN || process.env.GITHUB_TOKEN || null;

/** What is neither good nor bad is still open: queued, in progress, expected, stale. */
export function checkState(result: string | null): CheckState {
  if (result && PASSING.has(result)) return "passing";
  if (result && FAILING.has(result)) return "failing";
  return "pending";
}

// Whoever reports a status picks its URL, and it ends up in a link.
const webUrl = (url: string | null) => (url && /^https?:\/\//i.test(url) ? url : null);

function toCheck(context: RollupContext): PullRequestCheck {
  return context.__typename === "CheckRun"
    ? { name: context.name, state: checkState(context.conclusion), url: webUrl(context.detailsUrl) }
    : { name: context.context, state: checkState(context.state), url: webUrl(context.targetUrl) };
}

export function toChecks(rollup: Rollup | null | undefined): PullRequestChecks {
  if (!rollup) return unavailable("NO_CHECKS");
  const checks = rollup.contexts.nodes.filter((node) => node !== null).map(toCheck);
  checks.sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.name.localeCompare(b.name));
  // GitHub's own result also covers the checks after the first hundred.
  return { state: checkState(rollup.state), checks };
}

/**
 * GitHub only decides where reviews are required. Everywhere else its decision is null,
 * even after an approval, and the latest opinions have to do.
 */
export function toReview(details: Omit<PullDetails, "commits">, author: string | undefined): PullRequestReview {
  const { reviewDecision, latestOpinionatedReviews, latestReviews } = details;
  if (reviewDecision === "APPROVED" || reviewDecision === "CHANGES_REQUESTED") return reviewDecision;
  const opinions = (latestOpinionatedReviews?.nodes ?? []).map((review) => review?.state);
  if (opinions.includes("CHANGES_REQUESTED")) return "CHANGES_REQUESTED";
  // With a decision that is still open, this approval is not enough for the repository.
  if (opinions.includes("APPROVED")) return reviewDecision ? "COMMENTED" : "APPROVED";
  if (opinions.length) return "DISMISSED";
  // Answering a review comment counts as a review too, so the author's own ones say nothing.
  return latestReviews?.nodes.some((review) => review && review.author?.login !== author) ? "COMMENTED" : "NONE";
}

type Answer<T> = { status: number; limited: boolean; denied: boolean; hasNextPage: boolean; body: T | null };

/** Never throws. What GitHub says about a failure stays here, only the kind of failure is handed on. */
async function askGithub<T>(path: string, query?: object): Promise<Answer<T>> {
  const token = githubToken();
  try {
    const response = await fetch(`https://api.github.com${path}`, {
      ...(query ? { method: "POST", body: JSON.stringify(query) } : {}),
      headers: {
        accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "User-Agent": "GitCollab-PullRequests",
        ...(query ? { "content-type": "application/json" } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(8_000),
    });
    const { status, headers } = response;
    // GitHub uses 403 for a used up limit as well as for a refusal.
    const limited = status === 429 || (status === 403 && (headers.get("x-ratelimit-remaining") === "0" || headers.has("retry-after")));
    return {
      status,
      limited,
      denied: status === 404 || (status === 403 && !limited),
      hasNextPage: /rel="next"/.test(headers.get("link") ?? ""),
      body: response.ok ? ((await response.json()) as T) : null,
    };
  } catch {
    return { status: 0, limited: false, denied: false, hasNextPage: false, body: null };
  }
}

function bodyOf<T>({ status, limited, body }: Answer<T>): T {
  if (body) return body;
  if (limited) throw serviceUnavailable("GitHub’s request limit is used up for now. Try again later.");
  throw serviceUnavailable(status ? `GitHub could not list the pull requests (${status}).` : "GitHub could not be reached. Try again in a moment.");
}

/** Checks, reviews and the expected branch. They are extras: whatever goes wrong here, the list stays. */
async function getDetails(owner: string, name: string, defaultBranch: string | null, pulls: Pull[]) {
  const unknown = (reason: UnavailableReason) => ({ review: "UNKNOWN" as PullRequestReview, checks: unavailable(reason) });
  // GraphQL is only for requests with a token.
  if (!githubToken() || !pulls.length) return { targetBranch: null, detailsOf: () => unknown("NO_PERMISSION") };

  const numbers = pulls.map(({ number }) => `p${number}: pullRequest(number: ${number}) { ${PULL_FIELDS} }`);
  const query = `query ($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
    develop: ref(qualifiedName: "refs/heads/develop") { name }
    ${numbers.join("\n")}
  } }`;
  const answer = await askGithub<DetailsResponse>("/graphql", { query, variables: { owner, name } });
  const { data, errors = [] }: DetailsResponse = answer.body ?? { errors: [{ type: answer.denied ? "FORBIDDEN" : "FAILED" }] };
  const repository = data?.repository;
  // An error is about a field if its path leads to it or to something around it. Without a path it is about everything.
  const problemWith = (field: string) =>
    errors.find(({ path = [] }) => path.slice(0, 2).every((part, at) => part === ["repository", field][at]));

  return {
    targetBranch: repository && !problemWith("develop") ? (repository.develop?.name ?? defaultBranch) : null,
    detailsOf: ({ number, user }: Pull) => {
      const problem = problemWith(`p${number}`);
      const details = repository?.[`p${number}`];
      if (problem || !details) return unknown(/FORBIDDEN|NOT_FOUND|SCOPES/.test(problem?.type ?? "") ? "NO_PERMISSION" : "ERROR");
      return { review: toReview(details, user?.login), checks: toChecks(details.commits?.nodes[0]?.commit.statusCheckRollup) };
    },
  };
}

/** The open pull requests of a public repository, the ones with the latest changes first. */
export async function getPublicPullRequests(owner: string, name: string, page: number) {
  assertPublicRepositoryName(owner, name);
  if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) throw badRequest(`Page must be a number from 1 to ${MAX_PAGE}.`);

  const path = `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`;
  const [repository, list] = await Promise.all([
    askGithub<Repository>(path),
    askGithub<Pull[]>(`${path}/pulls?state=open&sort=updated&direction=desc&per_page=${PAGE_SIZE}&page=${page}`),
  ]);
  // The server's token may see private repositories, and nobody may learn here that they exist.
  // So they get the answer of a missing one, whatever became of the list.
  if (repository.denied || (repository.body && repository.body.private !== false)) throw notFound("Public repository not found on GitHub.");
  const defaultBranch = bodyOf(repository).default_branch ?? null;
  const pulls = bodyOf(list);
  const { targetBranch, detailsOf } = await getDetails(owner, name, defaultBranch, pulls);

  return {
    targetBranch,
    nextPage: list.hasNextPage && page < MAX_PAGE ? page + 1 : null,
    pullRequests: pulls.map((pull) => ({
      number: pull.number,
      title: pull.title,
      htmlUrl: pull.html_url,
      author: pull.user ? { login: pull.user.login, avatarUrl: pull.user.avatar_url ?? null } : null,
      isDraft: pull.draft === true,
      baseBranch: pull.base.ref,
      updatedAt: pull.updated_at,
      ...detailsOf(pull),
    })),
  };
}
