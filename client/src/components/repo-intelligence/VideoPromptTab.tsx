import { Copy, Download, RefreshCw } from "lucide-react";
import type { ClaudeVideoPromptDocument } from "../../lib/repo-intelligence/types";

type Props = {
  document: ClaudeVideoPromptDocument | null;
  durationSec: 60 | 90 | 120;
  onChangeDuration: (duration: 60 | 90 | 120) => void;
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

export default function VideoPromptTab({
  document: doc,
  durationSec,
  onChangeDuration,
  onRegenerate,
  onNotify,
}: Props) {
  if (!doc) {
    return (
      <div className="ri-empty">
        <p className="font-semibold text-[#17152b]">Claude Video Prompt has not been generated yet.</p>
        <p className="mt-1 text-sm">Generate a ready-to-paste storyboard and narration prompt pinned to the current commit.</p>
        <button type="button" className="atlas-action atlas-primary mt-4" onClick={onRegenerate}>
          <RefreshCw size={15} /> Generate Video Prompt
        </button>
      </div>
    );
  }

  const slug = doc.repository.replace(/[^a-z0-9_-]+/gi, "-");

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(doc.markdown);
      onNotify("Full Claude Video Prompt copied to clipboard.");
    } catch {
      onNotify("Clipboard unavailable. Use Download Markdown instead.");
    }
  };

  return (
    <section className="ri-panel" aria-label="Claude Video Prompt">
      <div className="ri-panel-header">
        <div>
          <h2>Claude Video Prompt ({doc.durationSec}s)</h2>
          <p>
            Evidence-backed storyboard & narration pinned to commit <span className="ri-meta-code">{doc.commitSha.slice(0, 8)}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={durationSec}
            onChange={(e) => onChangeDuration(Number(e.target.value) as 60 | 90 | 120)}
            aria-label="Target video duration"
            className="rounded-lg border border-[#eae7f2] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#17152b]"
          >
            <option value={60}>60 seconds</option>
            <option value={90}>90 seconds</option>
            <option value={120}>120 seconds</option>
          </select>
          <button type="button" className="atlas-action atlas-primary" onClick={() => void copyPrompt()}>
            <Copy size={14} /> Copy Prompt
          </button>
          <button
            type="button"
            className="atlas-action"
            onClick={() => {
              downloadText(doc.markdown, `${slug}-video-prompt.md`, "text/markdown;charset=utf-8");
              onNotify("Video prompt Markdown downloaded.");
            }}
          >
            <Download size={14} /> .md
          </button>
          <button
            type="button"
            className="atlas-action"
            onClick={() => {
              downloadText(doc.plainText, `${slug}-video-prompt.txt`, "text/plain;charset=utf-8");
              onNotify("Video prompt TXT downloaded.");
            }}
          >
            <Download size={14} /> .txt
          </button>
          <button type="button" className="atlas-action" onClick={onRegenerate}>
            <RefreshCw size={14} /> Regenerate
          </button>
        </div>
      </div>

      {doc.warnings.length > 0 && (
        <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          {doc.warnings.join(" ")}
        </p>
      )}

      <pre className="ri-pre" aria-label="Claude Video Prompt preview">{doc.markdown}</pre>

      <div className="ri-scene-grid" aria-label="Storyboard scenes">
        {doc.scenes.map((scene) => (
          <article key={scene.sceneNumber} className="ri-scene-card">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#7c3aed]">
                Scene {scene.sceneNumber} · {scene.section}
              </span>
              <span className="ri-meta-code">{scene.startSec}–{scene.endSec}s</span>
            </div>
            <p className="mt-1.5 text-xs font-semibold text-[#17152b]">{scene.objective}</p>
            <p className="mt-1 text-xs text-[#4b4a62]">“{scene.narration}”</p>
            <p className="mt-1.5 text-[11px] text-[#68677a]">
              <strong>Visual:</strong> {scene.mainVisual}
            </p>
          </article>
        ))}
      </div>
    </section>
  );
}
