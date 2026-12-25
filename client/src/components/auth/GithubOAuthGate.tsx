import { useState, type ReactNode } from "react";
import { Code2, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";

interface GithubOAuthGateProps {
  title: string;
  description: string;
  children: ReactNode;
}

export default function GithubOAuthGate({ title, description, children }: GithubOAuthGateProps) {
  const { isAuthenticated, isInitializing, loginWithGithub } = useAuth();
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState("");

  if (isInitializing) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-violet-600" />
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Checking GitHub session…</p>
      </div>
    );
  }

  if (isAuthenticated) {
    return <>{children}</>;
  }

  const handleConnect = async () => {
    setConnecting(true);
    setError("");
    try {
      await loginWithGithub();
    } catch (err) {
      setError(err instanceof Error ? err.message : "GitHub connection failed. Please try again.");
    } finally {
      setConnecting(false);
    }
  };

  return (
    <div className="mx-auto max-w-xl py-10">
      <section className="rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-700 dark:bg-violet-950 dark:text-violet-300">
          <Code2 className="h-6 w-6" />
        </div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">{description}</p>

        {error && (
          <div role="alert" className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleConnect()}
          disabled={connecting}
          className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:opacity-50 dark:bg-violet-600 dark:hover:bg-violet-500"
        >
          {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
          <span>Connect GitHub to continue</span>
        </button>

        <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Public Architecture &amp; Context work without signing in.
        </p>
      </section>
    </div>
  );
}
