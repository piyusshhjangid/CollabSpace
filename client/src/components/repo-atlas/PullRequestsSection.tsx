import { useInfiniteQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { getPublicPullRequests } from "../../api/publicPullRequests";
import { dateTime } from "../github/githubPageStyles";
import PullRequestReadiness from "../github/PullRequestReadiness";

const MINUTE = 60_000;

/** The page renders this only while the list is open. So nothing loads before, and a closed list asks for nothing. */
export default function PullRequestsSection({ owner, name }: { owner: string; name: string }) {
  const query = useInfiniteQuery({
    queryKey: ["public-pull-requests", owner, name],
    queryFn: ({ pageParam }) => getPublicPullRequests(owner, name, pageParam),
    initialPageParam: 1,
    getNextPageParam: ({ nextPage }) => nextPage,
    staleTime: MINUTE,
    // Every attempt counts against GitHub's limit, and there is a button for the next one.
    retry: false,
    refetchInterval: ({ state }) =>
      state.data?.pages.some(({ pullRequests }) => pullRequests.some(({ checks }) => checks.state === "pending")) ? MINUTE : false,
  });
  // A pull request that moves while the next page loads is on both of them.
  const pulls = new Map(query.data?.pages.flatMap(({ pullRequests, targetBranch }) => pullRequests.map((pull) => [pull.number, { pull, targetBranch }])));
  const loadMore = () => {
    if (!query.isFetchingNextPage) void query.fetchNextPage();
  };

  return (
    <section id="pull-requests" className="atlas-notice wrap-anywhere" aria-labelledby="pull-requests-heading">
      <h2 id="pull-requests-heading" className="text-lg font-bold text-[var(--atlas-page-ink)]">Open pull requests</h2>
      {query.isPending && <p role="status" className="py-3">Loading pull requests…</p>}
      {query.isSuccess && !pulls.size && <p className="py-3">No open pull requests.</p>}
      {pulls.size > 0 && (
        <ul className="divide-y divide-[var(--atlas-page-line)]">
          {[...pulls.values()].map(({ pull, targetBranch }) => (
            <li key={pull.number} className="py-4">
              <h3 className="text-[15px] font-semibold text-[var(--atlas-page-ink)]">
                <a href={pull.htmlUrl} target="_blank" rel="noreferrer" className="hover:underline">
                  {pull.title} <ExternalLink size={12} aria-hidden className="inline" />
                </a>
              </h3>
              <p className="mt-1 text-xs">
                #{pull.number}{pull.author && ` by ${pull.author.login}`} · updated <time dateTime={pull.updatedAt}>{dateTime(pull.updatedAt)}</time>
              </p>
              <PullRequestReadiness pull={pull} targetBranch={targetBranch} />
            </li>
          ))}
        </ul>
      )}
      {query.isError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 py-3">
          <p>{query.error.message}</p>
          <button type="button" className="atlas-action" onClick={() => (query.isFetchNextPageError ? loadMore() : void query.refetch())}>
            {query.isFetching ? "Loading…" : "Try again"}
          </button>
          <a href={`https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(name)}/pulls`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline">
            Pull requests on GitHub <ExternalLink size={12} aria-hidden />
          </a>
        </div>
      )}
      {query.hasNextPage && !query.isError && (
        <button type="button" className="atlas-action" onClick={loadMore}>{query.isFetchingNextPage ? "Loading…" : "Show more"}</button>
      )}
    </section>
  );
}
