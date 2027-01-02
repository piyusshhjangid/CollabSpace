import { CheckCircle2, CircleDashed, ExternalLink, Info, XCircle } from "lucide-react";
import type { PublicPullRequest } from "../../api/publicPullRequests";
import { branchLabel, checksLabel, readiness, reviewLabel, type Label, type Tone } from "../../lib/pullRequestReadiness";

const TONES: Record<Tone, string> = {
  good: "bg-emerald-50 text-emerald-700",
  bad: "bg-rose-50 text-rose-700",
  open: "bg-amber-50 text-amber-800",
  neutral: "bg-slate-100 text-slate-600",
};
// So the state doesn't depend on the colour alone.
const ICONS = { good: CheckCircle2, bad: XCircle, open: CircleDashed, neutral: Info } as const;
const CHECK_TONES = { passing: "good", failing: "bad", pending: "open" } as const;

function Pill({ label }: { label: Label }) {
  const Icon = ICONS[label.tone];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-semibold ${TONES[label.tone]}`}>
      <Icon size={12} aria-hidden className="shrink-0" /> {label.text}
    </span>
  );
}

/** What an open pull request still needs. `targetBranch` is null if that is not known. */
export default function PullRequestReadiness({ pull, targetBranch }: { pull: PublicPullRequest; targetBranch: string | null }) {
  const { checks } = pull;
  const checksPill = checksLabel(checks);
  const summary = readiness(pull, targetBranch);
  return (
    <div className="mt-3 space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Pill label={checksPill} />
        <Pill label={reviewLabel(pull.review)} />
        <Pill label={branchLabel(pull.baseBranch, targetBranch)} />
      </div>
      <p className={`text-xs ${summary.tone === "good" ? "font-semibold text-emerald-700" : "text-slate-600"}`}>{summary.text}</p>
      {checksPill.hint && <p className="text-xs text-slate-500">{checksPill.hint}</p>}
      {checks.checks.length > 0 && (
        <details open={checks.state === "failing"} className="text-xs text-slate-600">
          <summary className="cursor-pointer font-medium">{checks.checks.length === 1 ? "1 check" : `${checks.checks.length} checks`}</summary>
          <ul className="mt-2 space-y-1">
            {checks.checks.map((check, index) => {
              const Icon = ICONS[CHECK_TONES[check.state]];
              return (
                <li key={`${check.name}-${index}`} className="flex flex-wrap items-center gap-2">
                  <Icon size={13} aria-hidden className={check.state === "failing" ? "text-rose-600" : check.state === "passing" ? "text-emerald-600" : "text-amber-600"} />
                  <span className="break-all">{check.name}</span>
                  <span className="text-slate-500">{check.state === "pending" ? "running" : check.state}</span>
                  {check.url && (
                    <a href={check.url} target="_blank" rel="noreferrer" aria-label={`Details of ${check.name}`} className="inline-flex items-center gap-1 font-semibold text-orange-800 hover:underline">
                      Details <ExternalLink size={11} aria-hidden />
                    </a>
                  )}
                </li>
              );
            })}
          </ul>
        </details>
      )}
    </div>
  );
}
