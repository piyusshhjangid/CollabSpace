import { useQuery } from "@tanstack/react-query";
import { getGithubTaskTimeline, type ContributionTimeline as Timeline } from "../../api/githubPlatform";
import { dateTime, panel } from "./githubPageStyles";

const labels: Record<Timeline["events"][number]["kind"], string> = {
  assigned: "Issue assigned",
  pr_opened: "PR opened",
  review_requested: "Review requested",
  changes_requested: "Changes requested",
  review: "Review submitted",
  checks_completed: "Checks completed",
  merged: "PR merged",
};

export function ContributionTimelineView({ timeline }: { timeline: Timeline }) {
  return <>
    {timeline.partial && <p role="status" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-800">Partial history. Some GitHub events could not be loaded or are outside the available history.</p>}
    {timeline.events.length ? <ol className="mt-4 space-y-3 border-l border-slate-200 pl-5">
      {timeline.events.map((event) => <li key={event.id} className="text-sm">
        <a className="font-semibold text-orange-800 hover:underline" href={event.url} target="_blank" rel="noreferrer">
          {labels[event.kind]}{event.pullNumber !== null ? ` · PR #${event.pullNumber}` : ""}
        </a>
        <p className="text-xs text-slate-500"><time dateTime={event.at}>{dateTime(event.at)}</time></p>
        {event.kind === "checks_completed" && <p className="text-xs text-slate-500">{event.label}</p>}
      </li>)}
    </ol> : <p className="mt-3 text-sm text-slate-500">No timeline events are available yet.</p>}
  </>;
}

export default function ContributionTimeline({ workspaceId, issueId }: { workspaceId: string; issueId: string }) {
  const query = useQuery({
    queryKey: ["github-contribution-timeline", workspaceId, issueId],
    queryFn: () => getGithubTaskTimeline(workspaceId, issueId),
    enabled: Boolean(workspaceId && issueId),
  });
  return <section className={panel} aria-labelledby="contribution-timeline">
    <h2 id="contribution-timeline" className="font-semibold text-slate-900">Contribution timeline</h2>
    {query.isLoading ? <p role="status" className="mt-3 text-sm text-slate-500">Loading timeline…</p>
      : query.isError ? <p role="status" className="mt-3 text-sm text-slate-500">Timeline unavailable. Please try again.</p>
      : query.data ? <ContributionTimelineView timeline={query.data} /> : null}
  </section>;
}
