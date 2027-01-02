import type { RepoAtlasGraph } from "../../api/repoAtlas";

export const INTELLIGENCE_VERSION = "ri-v1" as const;

export type IntelligenceOutputId = "architecture" | "flows" | "context" | "video-prompt";

export type OutputStatus =
  | "NOT_GENERATED"
  | "QUEUED"
  | "PROCESSING"
  | "READY"
  | "PARTIAL"
  | "FAILED"
  | "RETRY_WAIT"
  | "STALE";

export type OverallStatus =
  | "NOT_STARTED"
  | "PROCESSING"
  | "PARTIAL"
  | "COMPLETED"
  | "FAILED"
  | "OUTDATED";

export type ConfidenceLevel = "VERIFIED" | "STRONGLY_INFERRED" | "UNCERTAIN";

export type ExecutionFlowCategory =
  | "Authentication"
  | "Authorization"
  | "User Journey"
  | "API"
  | "Data"
  | "Background Work"
  | "Integration"
  | "Events"
  | "Architecture";

export type StepOperationType =
  | "USER_ACTION"
  | "FRONTEND_EVENT"
  | "API_REQUEST"
  | "ROUTE"
  | "MIDDLEWARE"
  | "AUTHORIZATION"
  | "CONTROLLER"
  | "SERVICE"
  | "FUNCTION_CALL"
  | "DATABASE_READ"
  | "DATABASE_WRITE"
  | "EXTERNAL_API"
  | "QUEUE_PROCESS"
  | "RESPONSE"
  | "SHARED_MODULE";

export type RelationshipKind =
  | "DIRECT_CALL"
  | "FRAMEWORK_REGISTERED"
  | "HTTP_CONTRACT"
  | "RE_EXPORT"
  | "STRONG_INFERENCE"
  | "UNRESOLVED";

export type DiagramKind = "sequence" | "flowchart" | "component" | "event";

export interface EvidenceRef {
  filePath: string;
  commitSha: string;
  lineStart?: number;
  lineEnd?: number;
  evidenceType: string;
  detail: string;
}

export interface ExecutionStep {
  id: string;
  sequence: number;
  title: string;
  description: string;
  component: string;
  filePath: string;
  lineStart?: number;
  lineEnd?: number;
  operationType: StepOperationType;
  confidence: ConfidenceLevel;
  evidence: EvidenceRef[];
}

export interface ExecutionConnection {
  id: string;
  fromStepId: string;
  toStepId: string;
  label: string;
  relationshipKind: RelationshipKind;
  confidence: ConfidenceLevel;
  evidence: EvidenceRef[];
}

export interface ExecutionFlow {
  id: string;
  title: string;
  description: string;
  category: ExecutionFlowCategory;
  importance: "HIGH" | "MEDIUM" | "LOW";
  diagramKind: DiagramKind;
  entryPoint: string;
  trigger: string;
  steps: ExecutionStep[];
  connections: ExecutionConnection[];
  evidence: EvidenceRef[];
  confidence: ConfidenceLevel;
  limitations: string[];
  commitSha: string;
}

export interface ExecutionFlowsResult {
  repository: string;
  commitSha: string;
  analyzerVersion: string;
  generatedAt: string;
  flows: ExecutionFlow[];
  warnings: string[];
  truncated: boolean;
}

export interface ProjectContextSection {
  id: string;
  code: string;
  title: string;
  items: string[];
  summary: string;
  evidence: string[];
  available: boolean;
}

export interface ProjectContextDocument {
  repository: string;
  commitSha: string;
  analyzerVersion: string;
  generatedAt: string;
  sections: ProjectContextSection[];
  markdown: string;
  plainText: string;
  estimatedTokens: number;
  warnings: string[];
}

export interface VideoPromptScene {
  sceneNumber: number;
  startSec: number;
  endSec: number;
  section: string;
  objective: string;
  narration: string;
  onScreenText: string;
  mainVisual: string;
  secondaryVisuals: string;
  animationSequence: string;
  cameraComposition: string;
  transition: string;
  sourceEvidence: string[];
}

export interface ClaudeVideoPromptDocument {
  repository: string;
  commitSha: string;
  analyzerVersion: string;
  generatedAt: string;
  durationSec: 60 | 90 | 120;
  scenes: VideoPromptScene[];
  markdown: string;
  plainText: string;
  warnings: string[];
}

export interface RepositoryIntelligenceInput {
  repository: string;
  commitSha: string;
  branch?: string | null;
  defaultBranch?: string | null;
  visibility?: string;
  analysisMode: string;
  graph: RepoAtlasGraph;
}

export function deriveOverallStatus(statuses: Record<IntelligenceOutputId, OutputStatus>): OverallStatus {
  const values = Object.values(statuses);
  if (values.some((s) => s === "PROCESSING" || s === "QUEUED" || s === "RETRY_WAIT")) return "PROCESSING";
  if (values.some((s) => s === "STALE")) return "OUTDATED";
  const readyCount = values.filter((s) => s === "READY").length;
  const partialCount = values.filter((s) => s === "PARTIAL").length;
  const failedCount = values.filter((s) => s === "FAILED").length;
  if (readyCount === values.length) return "COMPLETED";
  if (readyCount > 0 || partialCount > 0) return "PARTIAL";
  if (failedCount === values.length) return "FAILED";
  return "NOT_STARTED";
}

export function statusLabel(status: OutputStatus): string {
  switch (status) {
    case "READY": return "Ready";
    case "PARTIAL": return "Partial";
    case "PROCESSING": return "Processing";
    case "QUEUED": return "Queued";
    case "RETRY_WAIT": return "Retrying";
    case "FAILED": return "Failed";
    case "STALE": return "Outdated";
    default: return "Not generated";
  }
}

export function confidenceLabel(confidence: ConfidenceLevel): string {
  switch (confidence) {
    case "VERIFIED": return "Verified";
    case "STRONGLY_INFERRED": return "Inferred";
    default: return "Uncertain";
  }
}
