import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Code2, FileCode2, ListChecks, Network, Search } from "lucide-react";
import { useAuth } from "../hooks/useAuth";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";
import { LogoWordmark } from "../components/Logo";

const EXAMPLES = [
  { label: "facebook/react", owner: "facebook", repo: "react", note: "UI library & reconciler" },
  { label: "vercel/next.js", owner: "vercel", repo: "next.js", note: "Full-stack React framework" },
  { label: "microsoft/vscode", owner: "microsoft", repo: "vscode", note: "TypeScript editor codebase" },
];

export default function HomePage() {
  const navigate = useNavigate();
  const { isAuthenticated, loginWithGithub } = useAuth();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [connecting, setConnecting] = useState(false);

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = parseGithubInput(input);
    if (!parsed) {
      setError("Enter a valid public GitHub repository (e.g. facebook/react or https://github.com/vercel/next.js).");
      return;
    }
    setError("");
    navigate(targetToAppPath(parsed));
  };

  const handleConnect = async () => {
    setConnecting(true);
    try {
      await loginWithGithub();
    } catch {
      // Handled via TopBar or Connect page
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-10 py-6 sm:py-12">
      {/* Hero */}
      <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-10">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <LogoWordmark size="lg" />
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-violet-600 dark:text-violet-400">
              GitCollab · Understand code. Find opportunities. Contribute better.
            </p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-950 dark:text-white sm:text-4xl">
              Understand any codebase. Discover where to contribute.
            </h1>
          </div>
        </div>
        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 dark:text-slate-300 sm:text-base">
          Explore public GitHub repository Architecture and Context without signing in—or connect GitHub for personalized Issues and Profile recommendations.
        </p>

        <form onSubmit={handleSubmit} className="mt-7 flex flex-col gap-3 sm:flex-row">
          <label className="relative flex-1">
            <span className="sr-only">GitHub repository URL or owner/repository</span>
            <Search className="pointer-events-none absolute left-3.5 top-3.5 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={input}
              onChange={(event) => {
                setInput(event.target.value);
                if (error) setError("");
              }}
              placeholder="owner/repository or https://github.com/owner/repository"
              aria-label="GitHub repository URL or owner/repository"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-3 pl-10 pr-4 text-sm text-slate-900 outline-none transition placeholder:text-slate-400 focus:border-violet-400 focus:bg-white focus:ring-2 focus:ring-violet-100 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:focus:bg-slate-950"
            />
          </label>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 dark:bg-violet-600 dark:hover:bg-violet-500"
          >
            <span>Open Architecture</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {error && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">Examples:</span>
          {EXAMPLES.map((example) => (
            <Link
              key={example.label}
              to={`/${example.owner}/${example.repo}`}
              title={example.note}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 transition hover:border-violet-300 hover:bg-violet-50 hover:text-violet-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-violet-500"
            >
              <code>{example.label}</code>
            </Link>
          ))}
        </div>
      </section>

      {/* Core sections */}
      <section className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
            <Network className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">Architecture</h2>
          <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
            Inspect commit-pinned module graphs, entry points, and verified source dependencies for any public repository.
          </p>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
            <FileCode2 className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">Context</h2>
          <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
            Open any GitHub issue URL to see relevant modules, files, and clean text exports ready for coding or review.
          </p>
          <Link to="/context" className="mt-3 inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline dark:text-violet-400">
            Open Context lookup <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </article>

        <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
            <ListChecks className="h-5 w-5" />
          </span>
          <h2 className="mt-4 text-base font-semibold text-slate-900 dark:text-white">Issues &amp; Profile</h2>
          <p className="mt-1.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
            Connect GitHub to generate your editable Profile and discover Issues matched to your languages and interests.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <Link to="/issues" className="inline-flex items-center gap-1 text-xs font-semibold text-violet-700 hover:underline dark:text-violet-400">
              Browse Issues <ArrowRight className="h-3.5 w-3.5" />
            </Link>
            {!isAuthenticated && (
              <button
                type="button"
                onClick={() => void handleConnect()}
                disabled={connecting}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-violet-700 dark:text-slate-300"
              >
                <Code2 className="h-3.5 w-3.5" />
                Connect GitHub
              </button>
            )}
          </div>
        </article>
      </section>
    </div>
  );
}
