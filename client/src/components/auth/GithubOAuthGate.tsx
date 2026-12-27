import { useState, type ReactNode } from "react";
import { Code2, Loader2, ShieldCheck } from "lucide-react";
import { useAuth } from "../../hooks/useAuth";
import { LogoWordmark } from "../Logo";
import { PixelWindow } from "../layout/PixelPage";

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
      <div className="gc-product-loading mx-auto flex max-w-xl flex-col items-center justify-center py-20 text-center">
        <Loader2 className="h-7 w-7 animate-spin text-[#C2410C]" />
        <p className="mt-3 text-sm text-[#6E6254]">Checking GitHub session…</p>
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
    <div className="gc-oauth-gate mx-auto max-w-3xl py-5">
      <PixelWindow title="GITHUB CONNECTION" className="text-center">
        <div className="mx-auto flex justify-center pt-7">
          <LogoWordmark size="md" />
        </div>
        <h2 className="mx-auto mt-4 max-w-xl text-2xl font-bold tracking-tight text-[#17213F]">{title}</h2>
        <p className="mx-auto mt-2 max-w-xl text-sm leading-6 text-[#626b80]">{description}</p>

        {error && (
          <div role="alert" className="mx-auto mt-4 max-w-xl border-2 border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-700">
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={() => void handleConnect()}
          disabled={connecting}
          className="gc-button gc-button-orange mt-6 mb-7 inline-flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Code2 className="h-4 w-4" />}
          <span>Continue with GitHub</span>
        </button>

        <p className="mx-auto mb-7 inline-flex items-center gap-1.5 text-xs text-[#626b80]">
          <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
          Public Architecture &amp; Context work without signing in.
        </p>
      </PixelWindow>
    </div>
  );
}
