import { describe, expect, it } from "vitest";
import { deriveExecutionFlows, executionFlowToMermaid, executionFlowToSvg } from "../lib/repo-intelligence/execution-flows";
import { buildProjectContextDocument } from "../lib/repo-intelligence/project-context";
import { buildClaudeVideoPrompt } from "../lib/repo-intelligence/video-prompt";
import { deriveOverallStatus, type RepositoryIntelligenceInput } from "../lib/repo-intelligence/types";
import {
  clearIntelligenceCache,
  isCacheCommitMatch,
  readIntelligenceCache,
  writeIntelligenceCache,
} from "../lib/repo-intelligence/cache";

const COMMIT = "a1b2c3d4e5f6789012345678901234567890abcd";

function sampleInput(): RepositoryIntelligenceInput {
  return {
    repository: "acme/collab",
    commitSha: COMMIT,
    branch: "main",
    defaultBranch: "main",
    analysisMode: "STATIC",
    graph: {
      schemaVersion: 6,
      overview: "Full-stack TypeScript application for team collaboration.",
      nodes: [
        { id: "ui", label: "Web Client", kind: "APP", description: "React frontend", filePaths: ["client/src/App.tsx", "client/src/api/auth.ts"], language: "TypeScript", framework: "React", entryPoint: true, circularDependency: false },
        { id: "api", label: "API Server", kind: "APP", description: "Express backend", filePaths: ["server/src/app.ts", "server/src/routes/auth.routes.ts"], language: "TypeScript", framework: "Express", entryPoint: true, circularDependency: false },
      ],
      edges: [{ id: "e1", source: "ui", target: "api", label: "HTTP", kind: "IMPORT" }],
      externalDependencies: ["react", "express", "prisma"],
      warnings: [],
      stats: { filesAnalyzed: 12, filesSkipped: 1, importCount: 5, truncated: false },
      contextFiles: ["README.md", "package.json", "client/src/App.tsx", "server/src/app.ts", "server/src/routes/auth.routes.ts"],
      analysis: {
        parserVersion: "ts-ast-v1",
        supportedLanguages: ["TypeScript"],
        indexedFiles: 12,
        unresolvedImports: [{ file: "client/src/App.tsx", specifier: "./missing" }],
      },
      diagram: {
        truncated: false,
        groups: [
          { id: "client", label: "Client" },
          { id: "server", label: "Server" },
        ],
        nodes: [
          { id: "n1", title: "LoginButton", path: "client/src/App.tsx", groupId: "client", entryPoint: true, role: "ui", language: "TypeScript", metrics: { incoming: 0, outgoing: 1 }, classification: { method: "path-and-structure", confidence: "high", evidence: ["entry file"] } },
          { id: "n2", title: "authApi", path: "client/src/api/auth.ts", groupId: "client", entryPoint: false, role: "requests", language: "TypeScript", metrics: { incoming: 1, outgoing: 1 } },
          { id: "n3", title: "authRoutes", path: "server/src/routes/auth.routes.ts", groupId: "server", entryPoint: false, role: "api", language: "TypeScript", metrics: { incoming: 1, outgoing: 1 } },
          { id: "n4", title: "userRepo", path: "server/src/repositories/user.ts", groupId: "server", entryPoint: false, role: "data", language: "TypeScript", metrics: { incoming: 1, outgoing: 0 } },
        ],
        edges: [
          { id: "d1", source: "n1", target: "n2", label: "calls", evidence: { kind: "static-import", file: "client/src/App.tsx", line: 14, usage: { kind: "call", line: 14, member: "startLogin" } } },
          { id: "d2", source: "n2", target: "n3", label: "POST /auth/login", evidence: { kind: "http-contract", file: "client/src/api/auth.ts", contract: { method: "POST", path: "/auth/login", targetLine: 22 } } },
          { id: "d3", source: "n3", target: "n4", label: "queries", evidence: { kind: "dynamic-import", file: "server/src/routes/auth.routes.ts" } },
        ],
      },
    },
  };
}

describe("Repository Intelligence — Execution Flows", () => {
  it("traces ranked flows with verified line numbers and relationship kinds", () => {
    const result = deriveExecutionFlows(sampleInput());
    expect(result.commitSha).toBe(COMMIT);
    expect(result.flows.length).toBeGreaterThan(0);

    const authFlow = result.flows.find((f) => f.steps.length === 4)!;
    expect(authFlow).toBeDefined();
    expect(authFlow.category).toBe("Authentication");
    expect(authFlow.diagramKind).toBe("sequence");
    expect(authFlow.steps.length).toBe(4);
    expect(authFlow.steps[0]!.lineStart).toBe(14);
    expect(authFlow.connections.some((c) => c.relationshipKind === "HTTP_CONTRACT")).toBe(true);
    expect(authFlow.connections.some((c) => c.relationshipKind === "UNRESOLVED")).toBe(true);
    expect(authFlow.limitations.some((l) => l.includes("unresolved"))).toBe(true);

    const mermaid = executionFlowToMermaid(authFlow);
    expect(mermaid).toContain("sequenceDiagram");
    const svg = executionFlowToSvg(authFlow);
    expect(svg).toContain("<svg");
    expect(svg).toContain(COMMIT.slice(0, 8));
  });

  it("does not fabricate flows when the graph has no edges", () => {
    const input = sampleInput();
    input.graph.diagram = { groups: [], nodes: input.graph.diagram!.nodes, edges: [], truncated: false };
    const result = deriveExecutionFlows(input);
    expect(result.flows).toEqual([]);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});

describe("Repository Intelligence — Project Context", () => {
  it("builds Sections A–J grounded in the pinned commit and omits empty sections from Markdown", () => {
    const input = sampleInput();
    const flows = deriveExecutionFlows(input);
    const doc = buildProjectContextDocument(input, flows);
    expect(doc.commitSha).toBe(COMMIT);
    expect(doc.sections.length).toBe(10);
    expect(doc.markdown).toContain(`# Project Context — ${input.repository}`);
    expect(doc.markdown).toContain(COMMIT);
    expect(doc.markdown).toContain("A. Project Overview");
    expect(doc.markdown).toContain("E. Execution Behaviour");
    expect(doc.plainText).not.toContain("**");
    expect(doc.estimatedTokens).toBeGreaterThan(0);
  });

  it("marks unsupported sections unavailable instead of inventing facts", () => {
    const input = sampleInput();
    input.graph.diagram = { groups: [], nodes: [], edges: [], truncated: false };
    input.graph.contextFiles = [];
    input.graph.externalDependencies = [];
    const doc = buildProjectContextDocument(input, null);
    expect(doc.sections.find((s) => s.id === "data")?.available).toBe(false);
    expect(doc.sections.find((s) => s.id === "execution")?.available).toBe(false);
    expect(doc.markdown).not.toContain("F. Data & Persistence");
  });
});

describe("Repository Intelligence — Claude Video Prompt", () => {
  it("generates a complete 90s prompt with consistent storyboard, narration, and accuracy rules", () => {
    const input = sampleInput();
    const flows = deriveExecutionFlows(input);
    const prompt = buildClaudeVideoPrompt(input, flows, 90);
    expect(prompt.durationSec).toBe(90);
    expect(prompt.scenes.length).toBe(6);
    expect(prompt.scenes[0]!.startSec).toBe(0);
    expect(prompt.scenes[5]!.endSec).toBe(90);
    expect(prompt.markdown).toContain(input.repository);
    expect(prompt.markdown).toContain(COMMIT);
    expect(prompt.markdown).toContain("Strict Accuracy Rules");
    expect(prompt.markdown).toContain("#0A0D1E");
    expect(prompt.markdown).toContain("#9333EA");
  });

  it("warns honestly when no multi-step flows were traced", () => {
    const input = sampleInput();
    const prompt = buildClaudeVideoPrompt(input, null, 60);
    expect(prompt.durationSec).toBe(60);
    expect(prompt.warnings.length).toBeGreaterThan(0);
  });
});

describe("Repository Intelligence — overall status derivation", () => {
  it("reports PARTIAL when Architecture succeeds and Video Prompt fails", () => {
    expect(
      deriveOverallStatus({
        architecture: "READY",
        flows: "READY",
        context: "READY",
        "video-prompt": "FAILED",
      }),
    ).toBe("PARTIAL");
  });

  it("reports COMPLETED when all four outputs are READY", () => {
    expect(
      deriveOverallStatus({
        architecture: "READY",
        flows: "READY",
        context: "READY",
        "video-prompt": "READY",
      }),
    ).toBe("COMPLETED");
  });
});

describe("Repository Intelligence — commit-pinned cache", () => {
  it("matches identical commit SHAs and isolates public/private scopes", () => {
    expect(isCacheCommitMatch(COMMIT, COMMIT)).toBe(true);
    expect(isCacheCommitMatch(COMMIT, "0000000")).toBe(false);

    const store = new Map<string, string>();
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window: unknown }).window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    };

    try {
      writeIntelligenceCache("acme/collab", COMMIT, "flows", { commitSha: COMMIT, value: 1 }, "default", "public");
      expect(readIntelligenceCache<{ commitSha: string; value: number }>("acme/collab", COMMIT, "flows", "default", "public")?.value).toBe(1);
      expect(readIntelligenceCache<{ commitSha: string; value: number }>("acme/collab", COMMIT, "flows", "default", "private")).toBeNull();
      expect(readIntelligenceCache<{ commitSha: string; value: number }>("acme/collab", "deadbeef", "flows", "default", "public")).toBeNull();

      store.set("gitcollab:ri:ri-v1:public:acme/collab:" + COMMIT + ":context:default", "{invalid-json");
      expect(readIntelligenceCache("acme/collab", COMMIT, "context", "default", "public")).toBeNull();

      clearIntelligenceCache("acme/collab", COMMIT, "flows", "default", "public");
      expect(readIntelligenceCache("acme/collab", COMMIT, "flows", "default", "public")).toBeNull();
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window: unknown }).window = prevWindow;
      }
    }
  });
});
