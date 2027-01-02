import {
  INTELLIGENCE_VERSION,
  type ConfidenceLevel,
  type DiagramKind,
  type EvidenceRef,
  type ExecutionConnection,
  type ExecutionFlow,
  type ExecutionFlowCategory,
  type ExecutionFlowsResult,
  type ExecutionStep,
  type RelationshipKind,
  type RepositoryIntelligenceInput,
  type StepOperationType,
} from "./types";

type DiagramNode = NonNullable<RepositoryIntelligenceInput["graph"]["diagram"]>["nodes"][number];
type DiagramEdge = NonNullable<RepositoryIntelligenceInput["graph"]["diagram"]>["edges"][number];

const MAX_FLOWS = 8;
const MAX_STEPS_PER_FLOW = 8;

function inferOperationType(node: DiagramNode): StepOperationType {
  const path = node.path.toLowerCase();
  const role = (node.role ?? "").toLowerCase();
  if (role === "ui") return "FRONTEND_EVENT";
  if (role === "requests") return "API_REQUEST";
  if (role === "api") {
    if (path.includes("route")) return "ROUTE";
    if (path.includes("middleware") || path.includes("auth")) return "MIDDLEWARE";
    if (path.includes("controller")) return "CONTROLLER";
    return "ROUTE";
  }
  if (role === "jobs") return "QUEUE_PROCESS";
  if (role === "data") return path.includes("write") || path.includes("create") ? "DATABASE_WRITE" : "DATABASE_READ";
  if (role === "integration") return "EXTERNAL_API";
  if (role === "logic") return "SERVICE";
  if (role === "entry") return "USER_ACTION";
  if (path.includes("middleware") || path.includes("guard")) return "AUTHORIZATION";
  if (path.includes("controller")) return "CONTROLLER";
  if (path.includes("service")) return "SERVICE";
  if (path.includes("route")) return "ROUTE";
  if (path.includes("repositor") || path.includes("prisma") || path.includes("db")) return "DATABASE_READ";
  return "SHARED_MODULE";
}

function inferRelationshipKind(edge: DiagramEdge): { kind: RelationshipKind; confidence: ConfidenceLevel } {
  const ev = edge.evidence;
  if (!ev) return { kind: "STRONG_INFERENCE", confidence: "STRONGLY_INFERRED" };
  if (ev.kind === "http-contract") return { kind: "HTTP_CONTRACT", confidence: "VERIFIED" };
  if (ev.kind === "re-export") return { kind: "RE_EXPORT", confidence: "VERIFIED" };
  if (ev.usage?.kind === "route" || ev.usage?.kind === "middleware") {
    return { kind: "FRAMEWORK_REGISTERED", confidence: "VERIFIED" };
  }
  if (ev.usage?.kind === "call" || ev.usage?.kind === "render") {
    return { kind: "DIRECT_CALL", confidence: "VERIFIED" };
  }
  if (ev.kind === "static-import" || ev.kind === "require") {
    return { kind: "STRONG_INFERENCE", confidence: ev.line ? "VERIFIED" : "STRONGLY_INFERRED" };
  }
  if (ev.kind === "dynamic-import") return { kind: "UNRESOLVED", confidence: "UNCERTAIN" };
  return { kind: "STRONG_INFERENCE", confidence: "STRONGLY_INFERRED" };
}

function inferCategory(nodes: DiagramNode[], edges: DiagramEdge[]): ExecutionFlowCategory {
  const text = nodes.map((n) => `${n.title} ${n.path} ${n.role ?? ""}`).join(" ").toLowerCase();
  if (/\b(oauth|login|logout|session|jwt|auth)\b/.test(text)) return "Authentication";
  if (/\b(rbac|permission|role|guard|authorize|workspace)\b/.test(text)) return "Authorization";
  if (nodes.some((n) => n.role === "jobs") || /\b(worker|queue|bullmq|cron|schedule)\b/.test(text)) return "Background Work";
  if (nodes.some((n) => n.role === "integration") || edges.some((e) => e.evidence?.kind === "http-contract")) {
    return nodes.some((n) => n.role === "ui" || n.role === "requests") ? "API" : "Integration";
  }
  if (nodes.some((n) => n.role === "api")) return "API";
  if (nodes.some((n) => n.role === "data")) return "Data";
  if (nodes.some((n) => n.role === "ui")) return "User Journey";
  return "Architecture";
}

function inferDiagramKind(category: ExecutionFlowCategory, edges: DiagramEdge[]): DiagramKind {
  if (category === "Authentication" || category === "API" || category === "Integration") return "sequence";
  if (category === "Background Work" || category === "Events") return "event";
  if (edges.some((e) => e.evidence?.kind === "http-contract")) return "sequence";
  return "flowchart";
}

function nodeEvidence(node: DiagramNode, commitSha: string): EvidenceRef {
  return {
    filePath: node.path,
    commitSha,
    evidenceType: node.classification?.method ?? "static-analysis",
    detail: node.classification?.evidence?.join("; ") || `Indexed module (${node.title})`,
  };
}

function edgeEvidence(edge: DiagramEdge, commitSha: string): EvidenceRef {
  const ev = edge.evidence;
  const line = ev?.usage?.line ?? ev?.line;
  const detail = ev?.contract
    ? `HTTP ${ev.contract.method} ${ev.contract.path}`
    : ev?.usage?.member
      ? `${ev.kind}: ${ev.usage.kind} (${ev.usage.member})`
      : ev
        ? `${ev.kind}${ev.usage ? ` (${ev.usage.kind})` : ""}`
        : edge.label;
  return {
    filePath: ev?.file ?? edge.source,
    commitSha,
    ...(typeof line === "number" && line > 0 ? { lineStart: line, lineEnd: line } : {}),
    evidenceType: ev?.kind ?? "inferred-edge",
    detail,
  };
}

function scoreSeedNode(node: DiagramNode, outgoingCount: number): number {
  const path = node.path.toLowerCase();
  const role = (node.role ?? "").toLowerCase();
  let score = Math.min(outgoingCount * 2, 10);
  if (node.entryPoint) score += 8;
  if (/\b(auth|oauth|login|session)\b/.test(path)) score += 7;
  if (role === "api" || role === "requests") score += 6;
  if (role === "jobs" || /\b(worker|queue)\b/.test(path)) score += 6;
  if (role === "integration" || /\b(github|webhook|email|gemini)\b/.test(path)) score += 5;
  if (role === "ui" && path.includes("page")) score += 4;
  return score;
}

function categoryImportance(category: ExecutionFlowCategory, stepCount: number, hasHttp: boolean): "HIGH" | "MEDIUM" | "LOW" {
  if (category === "Authentication" || category === "Authorization" || category === "Background Work" || hasHttp) {
    return "HIGH";
  }
  if (stepCount >= 4) return "HIGH";
  if (stepCount >= 3) return "MEDIUM";
  return "LOW";
}

function flowTitleForSeed(seed: DiagramNode, category: ExecutionFlowCategory): string {
  const cleanTitle = seed.title.replace(/\.[^.]+$/, "");
  if (category === "Authentication") return `${cleanTitle} authentication flow`;
  if (category === "Background Work") return `${cleanTitle} background processing`;
  if (category === "API") return `${cleanTitle} request lifecycle`;
  if (category === "Integration") return `${cleanTitle} integration flow`;
  if (category === "Data") return `${cleanTitle} data flow`;
  if (category === "User Journey") return `${cleanTitle} user flow`;
  return `${cleanTitle} execution path`;
}

export function deriveExecutionFlows(input: RepositoryIntelligenceInput): ExecutionFlowsResult {
  const { repository, commitSha, graph } = input;
  const diagram = graph.diagram;
  const warnings: string[] = [];

  if (!diagram || diagram.nodes.length === 0 || diagram.edges.length === 0) {
    return {
      repository,
      commitSha,
      analyzerVersion: INTELLIGENCE_VERSION,
      generatedAt: new Date().toISOString(),
      flows: [],
      warnings: [
        "No verified cross-file connections were found in the current snapshot, so execution flows could not be traced without fabricating steps.",
      ],
      truncated: Boolean(diagram?.truncated),
    };
  }

  const nodeById = new Map(diagram.nodes.map((node) => [node.id, node]));
  const outgoing = new Map<string, DiagramEdge[]>();
  for (const edge of diagram.edges) {
    if (!nodeById.has(edge.source) || !nodeById.has(edge.target) || edge.source === edge.target) continue;
    const list = outgoing.get(edge.source) ?? [];
    list.push(edge);
    outgoing.set(edge.source, list);
  }

  // Rank candidate entry points strictly by real structure & outgoing edges.
  const seeds = diagram.nodes
    .filter((node) => (outgoing.get(node.id)?.length ?? 0) > 0)
    .map((node) => ({ node, score: scoreSeedNode(node, outgoing.get(node.id)?.length ?? 0) }))
    .sort((a, b) => b.score - a.score || a.node.path.localeCompare(b.node.path));

  const flows: ExecutionFlow[] = [];
  const usedSignatures = new Set<string>();

  for (const { node: seed } of seeds) {
    if (flows.length >= MAX_FLOWS) break;

    const visitedNodes: DiagramNode[] = [seed];
    const visitedIds = new Set<string>([seed.id]);
    const walkedEdges: DiagramEdge[] = [];
    const limitations: string[] = [];
    const queue: DiagramNode[] = [seed];

    while (queue.length > 0 && visitedNodes.length < MAX_STEPS_PER_FLOW) {
      const current = queue.shift()!;
      const edges = (outgoing.get(current.id) ?? []).slice(0, 3);
      for (const edge of edges) {
        if (visitedNodes.length >= MAX_STEPS_PER_FLOW) {
          limitations.push("Trace bounded to 8 verified steps for readability.");
          break;
        }
        const target = nodeById.get(edge.target);
        if (!target) continue;
        walkedEdges.push(edge);
        if (!visitedIds.has(target.id)) {
          visitedIds.add(target.id);
          visitedNodes.push(target);
          queue.push(target);
        }
      }
    }

    if (visitedNodes.length < 2 || walkedEdges.length === 0) continue;

    const signature = visitedNodes.map((n) => n.id).sort().join("|");
    if (usedSignatures.has(signature)) continue;
    usedSignatures.add(signature);

    const category = inferCategory(visitedNodes, walkedEdges);
    const hasHttp = walkedEdges.some((e) => e.evidence?.kind === "http-contract");
    const stepByNodeId = new Map<string, ExecutionStep>();
    const steps: ExecutionStep[] = visitedNodes.map((node, index) => {
      const step: ExecutionStep = {
        id: `${seed.id}-s${index + 1}`,
        sequence: index + 1,
        title: node.title,
        description: node.description || `Participates in the ${category.toLowerCase()} path via ${node.path}.`,
        component: node.groupId || node.role || "module",
        filePath: node.path,
        operationType: inferOperationType(node),
        confidence: node.classification?.confidence === "high" ? "VERIFIED" : "STRONGLY_INFERRED",
        evidence: [nodeEvidence(node, commitSha)],
      };
      stepByNodeId.set(node.id, step);
      return step;
    });

    const connections: ExecutionConnection[] = [];
    let unresolvedCount = 0;
    let verifiedCount = 0;
    for (const edge of walkedEdges) {
      const from = stepByNodeId.get(edge.source);
      const to = stepByNodeId.get(edge.target);
      if (!from || !to) continue;
      const rel = inferRelationshipKind(edge);
      if (rel.kind === "UNRESOLVED") unresolvedCount += 1;
      if (rel.confidence === "VERIFIED") verifiedCount += 1;
      const ev = edgeEvidence(edge, commitSha);
      if (typeof ev.lineStart === "number" && !from.lineStart) {
        from.lineStart = ev.lineStart;
        from.lineEnd = ev.lineEnd;
      }
      connections.push({
        id: `${edge.id}`,
        fromStepId: from.id,
        toStepId: to.id,
        label: edge.label || rel.kind.toLowerCase().replace(/_/g, " "),
        relationshipKind: rel.kind,
        confidence: rel.confidence,
        evidence: [ev],
      });
    }

    if (unresolvedCount > 0) {
      limitations.push(`${unresolvedCount} dynamic or unresolved import edge(s) require manual inspection.`);
    }
    if (diagram.truncated) {
      limitations.push("Derived from a bounded snapshot of the repository; some downstream files may be omitted.");
    }

    const overallConfidence: ConfidenceLevel =
      unresolvedCount > 0 && verifiedCount === 0
        ? "UNCERTAIN"
        : verifiedCount >= Math.max(1, Math.ceil(connections.length / 2))
          ? "VERIFIED"
          : "STRONGLY_INFERRED";

    flows.push({
      id: `flow-${flows.length + 1}`,
      title: flowTitleForSeed(seed, category),
      description: `Traces ${steps.length} connected modules starting at ${seed.path}.`,
      category,
      importance: categoryImportance(category, steps.length, hasHttp),
      diagramKind: inferDiagramKind(category, walkedEdges),
      entryPoint: seed.path,
      trigger: seed.entryPoint ? `Entry point (${seed.title})` : `Invocation of ${seed.title}`,
      steps,
      connections,
      evidence: [...steps.flatMap((s) => s.evidence), ...connections.flatMap((c) => c.evidence)],
      confidence: overallConfidence,
      limitations,
      commitSha,
    });
  }

  if (graph.analysis?.unresolvedImports?.length) {
    warnings.push(
      `${graph.analysis.unresolvedImports.length} import specifier(s) could not be resolved statically and were excluded from flow connections.`,
    );
  }
  if (diagram.truncated) {
    warnings.push("Architecture diagram is bounded; additional flows may exist outside the analyzed file subset.");
  }

  return {
    repository,
    commitSha,
    analyzerVersion: INTELLIGENCE_VERSION,
    generatedAt: new Date().toISOString(),
    flows,
    warnings,
    truncated: Boolean(diagram.truncated),
  };
}

export function executionFlowToMermaid(flow: ExecutionFlow): string {
  const clean = (value: string) =>
    [...value].map((ch) => ('"[]<>\r\n'.includes(ch) ? " " : ch)).join("").slice(0, 64);

  if (flow.diagramKind === "sequence") {
    const lines = [
      "sequenceDiagram",
      ...flow.steps.map((s, idx) => `  participant S${idx + 1} as ${clean(s.title)}`),
      ...flow.connections.map((c) => {
        const fromIdx = flow.steps.findIndex((s) => s.id === c.fromStepId) + 1;
        const toIdx = flow.steps.findIndex((s) => s.id === c.toStepId) + 1;
        const arrow = c.relationshipKind === "UNRESOLVED" || c.relationshipKind === "STRONG_INFERENCE" ? "-->>" : "->>";
        return `  S${fromIdx}${arrow}S${toIdx}: ${clean(c.label)}`;
      }),
    ];
    return lines.join("\n");
  }

  const lines = [
    "flowchart LR",
    ...flow.steps.map((s, idx) => `  S${idx + 1}["${clean(s.title)}<br/>${clean(s.filePath)}"]`),
    ...flow.connections.map((c) => {
      const fromIdx = flow.steps.findIndex((s) => s.id === c.fromStepId) + 1;
      const toIdx = flow.steps.findIndex((s) => s.id === c.toStepId) + 1;
      const arrow = c.relationshipKind === "UNRESOLVED" || c.relationshipKind === "STRONG_INFERENCE" ? "-.->" : "-->";
      return `  S${fromIdx} ${arrow}|${clean(c.label)}| S${toIdx}`;
    }),
  ];
  return lines.join("\n");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function executionFlowToSvg(flow: ExecutionFlow): string {
  const cols = Math.min(4, Math.max(1, flow.steps.length));
  const boxW = 200;
  const boxH = 74;
  const gapX = 56;
  const gapY = 58;
  const padX = 36;
  const padY = 64;
  const rows = Math.ceil(flow.steps.length / cols);
  const width = padX * 2 + cols * boxW + Math.max(0, cols - 1) * gapX;
  const height = padY + 32 + rows * boxH + Math.max(0, rows - 1) * gapY;

  const pos = new Map<string, { x: number; y: number }>();
  flow.steps.forEach((step, index) => {
    const row = Math.floor(index / cols);
    const col = index % cols;
    pos.set(step.id, { x: padX + col * (boxW + gapX), y: padY + row * (boxH + gapY) });
  });

  const edgesSvg = flow.connections
    .map((c) => {
      const a = pos.get(c.fromStepId);
      const b = pos.get(c.toStepId);
      if (!a || !b) return "";
      const x1 = a.x + boxW / 2;
      const y1 = a.y + boxH / 2;
      const x2 = b.x + boxW / 2;
      const y2 = b.y + boxH / 2;
      const dashed = c.relationshipKind === "UNRESOLVED" || c.relationshipKind === "STRONG_INFERENCE";
      return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${dashed ? "#7c3aed" : "#2563eb"}" stroke-width="2"${dashed ? ' stroke-dasharray="6 4"' : ""} marker-end="url(#ri-arrow)" />`;
    })
    .join("");

  const nodesSvg = flow.steps
    .map((step) => {
      const p = pos.get(step.id)!;
      const shortPath = step.filePath.length > 28 ? "…" + step.filePath.slice(-27) : step.filePath;
      return `<g>
        <rect x="${p.x}" y="${p.y}" width="${boxW}" height="${boxH}" rx="10" fill="#ffffff" stroke="#17213f" stroke-width="1.5" />
        <text x="${p.x + 12}" y="${p.y + 22}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="11" font-weight="700" fill="#7c3aed">${step.sequence}. ${escapeXml(step.operationType.replace(/_/g, " "))}</text>
        <text x="${p.x + 12}" y="${p.y + 42}" font-family="ui-sans-serif,system-ui,sans-serif" font-size="13" font-weight="700" fill="#17213f">${escapeXml(step.title.slice(0, 24))}</text>
        <text x="${p.x + 12}" y="${p.y + 60}" font-family="ui-monospace,monospace" font-size="10" fill="#5e6981">${escapeXml(shortPath)}</text>
      </g>`;
    })
    .join("");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
    <defs>
      <marker id="ri-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
        <path d="M 0 0 L 10 5 L 0 10 z" fill="#2563eb" />
      </marker>
    </defs>
    <rect width="100%" height="100%" fill="#f8f7fc" />
    <text x="${padX}" y="30" font-family="ui-sans-serif,system-ui,sans-serif" font-size="16" font-weight="700" fill="#17213f">${escapeXml(flow.title)}</text>
    <text x="${padX}" y="48" font-family="ui-monospace,monospace" font-size="11" fill="#5e6981">commit ${escapeXml(flow.commitSha.slice(0, 8))} · ${escapeXml(flow.category)} · ${flow.steps.length} steps</text>
    ${edgesSvg}
    ${nodesSvg}
  </svg>`;
}
