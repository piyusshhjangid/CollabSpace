import { Copy, Download, FileDown, RefreshCw } from "lucide-react";
import { formatTokenCount } from "../repo-atlas/context-export";
import type { ProjectContextDocument } from "../../lib/repo-intelligence/types";

type Props = {
  document: ProjectContextDocument | null;
  onOpenFilePicker: () => void;
  onRegenerate: () => void;
  onNotify: (msg: string) => void;
};

function downloadText(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ProjectContextTab({ document: doc, onOpenFilePicker, onRegenerate, onNotify }: Props) {
  if (!doc) {
    return (
      <div className="ri-empty">
        <p className="font-semibold text-[#17152b]">Project Context has not been generated yet.</p>
        <p className="mt-1 text-sm">Generate Repository Intelligence to prepare structured Sections A–J from the current commit snapshot.</p>
        <button type="button" className="atlas-action atlas-primary mt-4" onClick={onRegenerate}>
          <RefreshCw size={15} /> Build Project Context
        </button>
      </div>
    );
  }

  const slug = doc.repository.replace(/[^a-z0-9_-]+/gi, "-");

  const copyMarkdown = async () => {
    try {
      await navigator.clipboard.writeText(doc.markdown);
      onNotify("Project Context Markdown copied.");
    } catch {
      onNotify("Clipboard unavailable. Use Download Markdown instead.");
    }
  };

  return (
    <section className="ri-panel" aria-label="Project Context">
      <div className="ri-panel-header">
        <div>
          <h2>Project Context</h2>
          <p>
            Commit <span className="ri-meta-code">{doc.commitSha.slice(0, 8)}</span> · ~{formatTokenCount(doc.estimatedTokens)} tokens
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="atlas-action" onClick={onOpenFilePicker}>
            <FileDown size={14} /> Select Source Files
          </button>
          <button type="button" className="atlas-action" onClick={() => void copyMarkdown()}>
            <Copy size={14} /> Copy Markdown
          </button>
          <button
            type="button"
            className="atlas-action"
            onClick={() => {
              downloadText(doc.markdown, `${slug}-context.md`, "text/markdown;charset=utf-8");
              onNotify("Project Context Markdown downloaded.");
            }}
          >
            <Download size={14} /> .md
          </button>
          <button
            type="button"
            className="atlas-action"
            onClick={() => {
              downloadText(doc.plainText, `${slug}-context.txt`, "text/plain;charset=utf-8");
              onNotify("Project Context TXT downloaded.");
            }}
          >
            <Download size={14} /> .txt
          </button>
          <button type="button" className="atlas-action" onClick={onRegenerate}>
            <RefreshCw size={14} /> Regenerate
          </button>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {doc.sections.map((section) => (
          <article key={section.id} className="ri-context-section">
            <div className="flex items-center justify-between gap-2">
              <h3>{section.code}. {section.title}</h3>
              {!section.available && <span className="ri-badge ri-badge-uncertain">No evidence</span>}
            </div>
            <p className="text-xs text-[#68677a]">{section.summary}</p>
            {section.available && section.items.length > 0 && (
              section.id === "files" ? (
                <pre className="mt-2 overflow-x-auto rounded-lg bg-[#f4f2fa] p-2.5 font-mono text-[11px] leading-relaxed text-[#17152b]">
                  {section.items[0]}
                </pre>
              ) : (
                <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[#2d2b45]">
                  {section.items.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              )
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
