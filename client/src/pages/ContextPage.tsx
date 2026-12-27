import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, ExternalLink, FileCode2, Network, Search } from "lucide-react";
import { PixelPage, PixelWindow } from "../components/layout/PixelPage";
import { parseGithubInput, targetToAppPath } from "../lib/repoRoute";

export default function ContextPage() {
  const navigate = useNavigate();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  const openContext = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const target = parseGithubInput(input);
    if (!target) {
      setError("Enter owner/repository, owner/repository#42, or a GitHub repository or issue URL.");
      return;
    }
    setError("");
    navigate(targetToAppPath(target));
  };

  return (
    <PixelPage
      className="gc-context-page"
      eyebrow="CODE OBSERVATORY"
      title="Understand code in its context."
      description="Inspect repository relationships, relevant files, and available starting points for public GitHub issues. Architecture and Context are open to explore without signing in."
    >
      <PixelWindow title="LOOK UP A REPOSITORY OR ISSUE" className="gc-context-search-window">
        <form onSubmit={openContext} className="gc-product-search">
          <label className="gc-product-input-wrap">
            <span className="sr-only">GitHub issue URL or owner/repository#number</span>
            <Search size={17} aria-hidden="true" />
            <input
              value={input}
              onChange={(event) => { setInput(event.target.value); if (error) setError(""); }}
              placeholder="owner/repository#42 or GitHub issue URL"
              autoComplete="url"
            />
          </label>
          <button type="submit" className="gc-button gc-button-orange">Open Context <ArrowRight size={16} /></button>
        </form>
        {error && <p className="gc-form-error" role="alert">{error}</p>}
        <p className="gc-input-help">Supported formats: <code>owner/repository#42</code>, <code>owner/repository</code>, or a public GitHub URL.</p>
      </PixelWindow>

      <section className="gc-context-workspace" aria-labelledby="context-workspace-title">
        <div className="gc-workspace-heading">
          <div><p className="gc-kicker">CONTEXT WORKSPACE</p><h2 id="context-workspace-title">Start with a repository or issue.</h2></div>
          <span className="gc-public-badge"><i />NO SIGN-IN REQUIRED</span>
        </div>
        <div className="gc-context-empty">
          <div className="gc-context-empty-icon"><FileCode2 size={34} /><span>&lt;/&gt;</span></div>
          <div><p className="gc-kicker">READY FOR A LOOKUP</p><h3>Paste a GitHub link above.</h3><p>Repository links open the architecture view. Issue links show the issue details and any starting-point suggestions available from an architecture snapshot.</p></div>
        </div>
      </section>

      <section className="gc-context-details" aria-label="Context lookup details">
        <article><span><FileCode2 size={18} /></span><h3>Issue details</h3><p>Read the public issue title, labels, author, and description from GitHub.</p></article>
        <article><span><Network size={18} /></span><h3>Available code context</h3><p>When an architecture snapshot exists, inspect its suggested modules and relevant files.</p></article>
        <article><span><ExternalLink size={18} /></span><h3>Honest fallbacks</h3><p>If a repository has no snapshot or no reliable mapping, GitCollab explains what is unavailable and links back to Architecture.</p></article>
      </section>
    </PixelPage>
  );
}
