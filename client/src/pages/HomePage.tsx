import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { FolderGit2, GitPullRequest, ListChecks, Radio, UsersRound } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { useWorkspace } from "../context/WorkspaceContext";
import { getGithubOverview } from "../api/githubPlatform";
import { GithubEmpty, StatePill } from "../components/github/GithubPageParts";
import { button, dateTime, panel } from "../components/github/githubPageStyles";

const metricCards = [
  { key: "openIssues", label: "Open tasks", icon: ListChecks, color: "bg-violet-50 text-violet-700", path: "/tasks" },
  { key: "openPullRequests", label: "Open pull requests", icon: GitPullRequest, color: "bg-blue-50 text-blue-700", path: "/pull-requests" },
  { key: "awaitingReview", label: "Awaiting review", icon: Radio, color: "bg-amber-50 text-amber-700", path: "/pull-requests" },
  { key: "contributors", label: "Contributors", icon: UsersRound, color: "bg-emerald-50 text-emerald-700", path: "/contributors" },
] as const;

export default function HomePage() {
  const { user } = useAuth();
  const { currentWorkspace } = useWorkspace();
  const workspaceId = currentWorkspace?.id ?? "";
  const overview = useQuery({ queryKey: ["github-overview", workspaceId], queryFn: () => getGithubOverview(workspaceId), enabled: Boolean(workspaceId) });
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
  const data = overview.data;

  return <div className="mx-auto max-w-7xl space-y-6 pb-8">
    <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"><div><p className="mb-2 text-xs font-bold uppercase tracking-[.16em] text-violet-600">Open-source work</p><h1 className="text-3xl font-bold tracking-tight text-slate-950">{greeting}, {user?.name || "there"}</h1><p className="mt-1 text-sm text-slate-500">Your GitHub work, in one place.</p></div><Link className={button} to="/repositories"><FolderGit2 size={16}/>Manage repositories</Link></header>
    {overview.isLoading ? <div className={`${panel} py-14 text-center text-sm text-slate-500`}>Loading repository data…</div> : overview.isError ? <div className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-700">Couldn’t load GitHub data. Reconnect GitHub or refresh a repository, then try again.</div> : !data?.repositories.length ? <GithubEmpty title="Start with a GitHub repository" detail="Connect a repository to import its real tasks, pull requests, contributors, and activity. CollabSpace does not generate placeholder data." action={<Link className={button} to="/repositories">Connect repository</Link>} /> : <>
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{metricCards.map((metric) => { const Icon = metric.icon; return <Link key={metric.key} to={metric.path} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"><span className={`flex h-10 w-10 items-center justify-center rounded-xl ${metric.color}`}><Icon size={19}/></span><p className="mt-4 text-sm font-medium text-slate-500">{metric.label}</p><p className="mt-1 text-3xl font-bold text-slate-950">{data.metrics[metric.key]}</p></Link>; })}</section>
      <section className="grid gap-5 xl:grid-cols-[1.05fr_.95fr]"><article className={panel}><div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Connected repositories</h2><p className="mt-1 text-xs text-slate-500">Sync status is based on the latest GitHub import.</p></div><Link className="text-xs font-semibold text-violet-700 hover:text-violet-900" to="/repositories">View all</Link></div><div className="space-y-2">{data.repositories.map((repository) => <Link key={repository.id} to="/repositories" className="flex items-center justify-between rounded-xl border border-slate-100 px-3 py-3 transition hover:bg-slate-50"><span className="font-medium text-slate-700">{repository.full_name}</span><StatePill value={repository.sync_state}/></Link>)}</div></article><article className={panel}><div className="mb-4 flex items-center justify-between"><div><h2 className="font-semibold text-slate-900">Recent activity</h2><p className="mt-1 text-xs text-slate-500">Delivered GitHub events.</p></div><Link className="text-xs font-semibold text-violet-700 hover:text-violet-900" to="/activity">View all</Link></div>{data.activity.length ? <div className="space-y-3">{data.activity.slice(0, 5).map((event) => <div key={event.id} className="flex gap-3"><span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-violet-500"/><div className="min-w-0"><p className="truncate text-sm font-medium text-slate-700">{event.title}</p><p className="mt-1 text-xs text-slate-400">{event.repositories.full_name} · {dateTime(event.occurred_at)}</p></div></div>)}</div> : <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Repository activity appears after GitHub sends a webhook or you refresh a repository.</p>}</article></section>
    </>}
  </div>;
}
