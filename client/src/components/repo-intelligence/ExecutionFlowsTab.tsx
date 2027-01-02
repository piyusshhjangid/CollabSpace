import { useMemo, useState } from "react";
import { Copy, Download, ExternalLink, RefreshCw, Search } from "lucide-react";
import { executionFlowToMermaid, executionFlowToSvg } from "../../lib/repo-intelligence/execution-flows";
import { confidenceLabel, type ExecutionFlowsResult } from "../../lib/repo-intelligence/types";

type Props = {
  result: ExecutionFlowsResult | null;
  sourceUrl: (path: string, line?: number) => string;
  onRegenerate: () => void;
  onNotify: (msg: string) => void;
};

function downloadFile(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadSvgAsPng(svgText: string, filename: string, onNotify: (msg: string) => void) {
  const blob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const img = new Image();
  img.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = img.width || 1000;
    canvas.height = img.height || 500;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      URL.revokeObjectURL(url);
      onNotify("Could not initialize PNG export canvas.");
      return;
    }
    ctx.drawImage(img, 0, 0);
    URL.revokeObjectURL(url);
    canvas.toBlob((pngBlob) => {
      if (!pngBlob) {
        onNotify("PNG export failed.");
        return;
      }
      const pngUrl = URL.createObjectURL(pngBlob);
      const a = document.createElement("a");
      a.href = pngUrl;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(pngUrl);
      onNotify("PNG flow diagram downloaded.");
    }, "image/png");
  };
  img.onerror = () => {
    URL.revokeObjectURL(url);
    onNotify("PNG export failed in this browser.");
  };
  img.src = url;
}

export default function ExecutionFlowsTab({ result, sourceUrl, onRegenerate, onNotify }: Props) {
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [selectedFlowId, setSelectedFlowId] = useState<string>("");
  const [selectedStepId, setSelectedStepId] = useState<string>("");
  const [zoom, setZoom] = useState(1);

  const flows = useMemo(() => result?.flows ?? [], [result]);
  const categories = useMemo(() => ["ALL", ...new Set(flows.map((f) => f.category))], [flows]);

  const filteredFlows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return flows.filter((flow) => {
      if (categoryFilter !== "ALL" && flow.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        flow.title.toLowerCase().includes(q) ||
        flow.category.toLowerCase().includes(q) ||
        flow.entryPoint.toLowerCase().includes(q) ||
        flow.steps.some((s) => s.title.toLowerCase().includes(q) || s.filePath.toLowerCase().includes(q))
      );
    });
  }, [flows, search, categoryFilter]);

  const activeFlow = useMemo(
    () => filteredFlows.find((f) => f.id === selectedFlowId) ?? filteredFlows[0] ?? null,
    [filteredFlows, selectedFlowId],
  );

  const activeStep = useMemo(() => {
    if (!activeFlow) return null;
    return activeFlow.steps.find((s) => s.id === selectedStepId) ?? activeFlow.steps[0] ?? null;
  }, [activeFlow, selectedStepId]);

  if (!result) {
    return (
      <div className="ri-empty">
        <p className="font-semibold text-[#17152b]">Execution Flows have not been generated yet.</p>
        <p className="mt-1 text-sm">Generate Repository Intelligence to trace verified execution paths from the current snapshot.</p>
        <button type="button" className="atlas-action atlas-primary mt-4" onClick={onRegenerate}>
          <RefreshCw size={15} /> Trace Execution Flows
        </button>
      </div>
    );
  }

  if (flows.length === 0) {
    return (
      <div className="ri-panel">
        <div className="ri-panel-header">
          <div>
            <h2>Execution Flows</h2>
            <p>Commit <span className="ri-meta-code">{result.commitSha.slice(0, 8)}</span></p>
          </div>
          <button type="button" className="atlas-action" onClick={onRegenerate}>
            <RefreshCw size={15} /> Re-analyze
          </button>
        </div>
        <div className="ri-empty">
          <p className="font-semibold text-[#17152b]">No reliable multi-step flows were found.</p>
          <p className="mt-1 text-sm">{result.warnings[0] ?? "Static analysis did not find enough cross-file edges to trace an execution flow safely."}</p>
        </div>
      </div>
    );
  }

  const badgeClass = (confidence: string) =>
    confidence === "VERIFIED"
      ? "ri-badge ri-badge-verified"
      : confidence === "UNCERTAIN"
        ? "ri-badge ri-badge-uncertain"
        : "ri-badge ri-badge-inferred";

  const copyMermaid = async () => {
    if (!activeFlow) return;
    try {
      await navigator.clipboard.writeText(executionFlowToMermaid(activeFlow));
      onNotify("Flow Mermaid diagram copied.");
    } catch {
      onNotify("Clipboard unavailable. Use SVG/PNG download instead.");
    }
  };

  return (
    <section className="ri-panel" aria-label="Execution Flows">
      <div className="ri-panel-header">
        <div>
          <h2>Execution Flows ({flows.length})</h2>
          <p>
            Behavioural paths traced from snapshot <span className="ri-meta-code">{result.commitSha.slice(0, 8)}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="atlas-action"
            disabled={!activeFlow}
            onClick={() => void copyMermaid()}
          >
            <Copy size={14} /> Copy Mermaid
          </button>
          <button
            type="button"
            className="atlas-action"
            disabled={!activeFlow}
            onClick={() => {
              if (!activeFlow) return;
              downloadFile(
                executionFlowToSvg(activeFlow),
                `${result.repository.replace(/[^a-z0-9_-]+/gi, "-")}-${activeFlow.id}.svg`,
                "image/svg+xml;charset=utf-8",
              );
              onNotify("SVG flow diagram downloaded.");
            }}
          >
            <Download size={14} /> SVG
          </button>
          <button
            type="button"
            className="atlas-action"
            disabled={!activeFlow}
            onClick={() => {
              if (!activeFlow) return;
              downloadSvgAsPng(
                executionFlowToSvg(activeFlow),
                `${result.repository.replace(/[^a-z0-9_-]+/gi, "-")}-${activeFlow.id}.png`,
                onNotify,
              );
            }}
          >
            <Download size={14} /> PNG
          </button>
          <button type="button" className="atlas-action" onClick={onRegenerate}>
            <RefreshCw size={14} /> Regenerate
          </button>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[200px] flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#68677a]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by flow name, category, or file path…"
            aria-label="Filter execution flows"
            className="w-full rounded-lg border border-[#eae7f2] bg-white py-2 pl-8 pr-3 text-sm text-[#17152b] outline-none focus:border-[#9333ea]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter by flow category"
          className="rounded-lg border border-[#eae7f2] bg-white px-3 py-2 text-sm text-[#17152b] outline-none focus:border-[#9333ea]"
        >
          {categories.map((cat) => (
            <option key={cat} value={cat}>{cat === "ALL" ? "All categories" : cat}</option>
          ))}
        </select>
      </div>

      <div className="ri-flows-grid">
        <div className="ri-flow-list" role="list" aria-label="Discovered flows">
          {filteredFlows.map((flow) => (
            <button
              key={flow.id}
              type="button"
              className="ri-flow-item"
              aria-pressed={activeFlow?.id === flow.id}
              onClick={() => {
                setSelectedFlowId(flow.id);
                setSelectedStepId(flow.steps[0]?.id ?? "");
              }}
            >
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-xs font-bold text-[#7c3aed]">{flow.category}</span>
                <span className={badgeClass(flow.confidence)}>{confidenceLabel(flow.confidence)}</span>
              </div>
              <p className="mt-1 text-sm font-semibold text-[#17152b]">{flow.title}</p>
              <p className="mt-1 text-xs text-[#68677a]">
                {flow.steps.length} steps · {flow.diagramKind} · {flow.importance}
              </p>
            </button>
          ))}
          {filteredFlows.length === 0 && (
            <p className="p-3 text-xs text-[#68677a]">No flows match your filter.</p>
          )}
        </div>

        {activeFlow && (
          <div className="min-w-0">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-bold text-[#17152b]">{activeFlow.title}</h3>
                <p className="text-xs text-[#68677a]">{activeFlow.description} · Trigger: {activeFlow.trigger}</p>
              </div>
              <div className="flex items-center gap-1 text-xs">
                <button type="button" className="atlas-action px-2 py-1" onClick={() => setZoom((z) => Math.max(0.75, Number((z - 0.1).toFixed(2))))}>−</button>
                <span className="w-12 text-center font-mono text-[#17152b]">{Math.round(zoom * 100)}%</span>
                <button type="button" className="atlas-action px-2 py-1" onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}>+</button>
                <button type="button" className="atlas-action px-2 py-1" onClick={() => setZoom(1)}>Fit</button>
              </div>
            </div>

            <div className="ri-flow-canvas">
              <div style={{ transform: `scale(${zoom})`, transformOrigin: "top left" }}>
                <div className="ri-flow-steps">
                  {activeFlow.steps.map((step) => (
                    <button
                      key={step.id}
                      type="button"
                      className="ri-step-card"
                      aria-pressed={activeStep?.id === step.id}
                      onClick={() => setSelectedStepId(step.id)}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[11px] font-bold text-[#7c3aed]">
                          {step.sequence}. {step.operationType.replace(/_/g, " ")}
                        </span>
                      </div>
                      <p className="mt-1 text-sm font-semibold text-[#17152b]">{step.title}</p>
                      <p className="mt-1 truncate font-mono text-[11px] text-[#68677a]">{step.filePath}</p>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {activeFlow.connections.length > 0 && (
              <div className="mt-3 space-y-1 text-xs text-[#4b4a62]">
                <p className="font-semibold text-[#17152b]">Verified & inferred connections</p>
                <ul className="space-y-1">
                  {activeFlow.connections.map((conn) => {
                    const from = activeFlow.steps.find((s) => s.id === conn.fromStepId);
                    const to = activeFlow.steps.find((s) => s.id === conn.toStepId);
                    return (
                      <li key={conn.id} className="flex flex-wrap items-center gap-1.5">
                        <span className="font-medium text-[#17152b]">{from?.title ?? "?"}</span>
                        <span>→</span>
                        <span className="font-medium text-[#17152b]">{to?.title ?? "?"}</span>
                        <span className="ri-meta-code">{conn.label}</span>
                        <span className={badgeClass(conn.confidence)}>
                          {conn.relationshipKind.replace(/_/g, " ")}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {activeStep && (
              <div className="ri-inspector" aria-label="Step inspector">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong>
                    Step {activeStep.sequence}: {activeStep.title}
                  </strong>
                  <span className={badgeClass(activeStep.confidence)}>
                    {confidenceLabel(activeStep.confidence)}
                  </span>
                </div>
                <p className="mt-1 text-[#4b4a62]">{activeStep.description}</p>
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-[#68677a]">
                  <span>Type: <strong className="text-[#17152b]">{activeStep.operationType.replace(/_/g, " ")}</strong></span>
                  <span>Component: <strong className="text-[#17152b]">{activeStep.component}</strong></span>
                  <span className="font-mono">{activeStep.filePath}{activeStep.lineStart ? `:${activeStep.lineStart}` : ""}</span>
                  {sourceUrl(activeStep.filePath, activeStep.lineStart) && (
                    <a
                      href={sourceUrl(activeStep.filePath, activeStep.lineStart)}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[#7c3aed] hover:underline"
                    >
                      Open at commit <ExternalLink size={12} />
                    </a>
                  )}
                </div>
                {activeStep.evidence.length > 0 && (
                  <p className="mt-2 text-xs text-[#68677a]">
                    Evidence: {activeStep.evidence.map((e) => e.detail).join(" · ")}
                  </p>
                )}
              </div>
            )}

            {activeFlow.limitations.length > 0 && (
              <p className="mt-3 text-xs text-amber-800">
                Limitations: {activeFlow.limitations.join(" ")}
              </p>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
