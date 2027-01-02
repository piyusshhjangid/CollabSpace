import { estimateTokenCount, formatAsciiTree } from "../../components/repo-atlas/context-export";
import {
  INTELLIGENCE_VERSION,
  type ExecutionFlowsResult,
  type ProjectContextDocument,
  type ProjectContextSection,
  type RepositoryIntelligenceInput,
} from "./types";

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function buildProjectContextDocument(
  input: RepositoryIntelligenceInput,
  flowsResult?: ExecutionFlowsResult | null,
): ProjectContextDocument {
  const { repository, commitSha, branch, defaultBranch, analysisMode, graph } = input;
  const diagramNodes = graph.diagram?.nodes ?? [];
  const diagramEdges = graph.diagram?.edges ?? [];
  const allFiles = unique(graph.contextFiles ?? graph.nodes.flatMap((n) => n.filePaths)).sort();
  const entryPoints = unique([
    ...diagramNodes.filter((n) => n.entryPoint).map((n) => n.path),
    ...graph.nodes.filter((n) => n.entryPoint).flatMap((n) => n.filePaths),
  ]);

  const languages = unique([
    ...diagramNodes.map((n) => n.language).filter((v): v is string => Boolean(v)),
    ...graph.nodes.map((n) => n.language).filter((v): v is string => Boolean(v)),
    ...(graph.analysis?.supportedLanguages ?? []),
  ]);
  const frameworks = unique(
    graph.nodes.map((n) => n.framework).filter((v): v is string => Boolean(v)),
  );
  const integrations = diagramNodes.filter((n) => n.role === "integration");
  const dataNodes = diagramNodes.filter((n) => n.role === "data");
  const apiNodes = diagramNodes.filter((n) => n.role === "api" || n.role === "requests");
  const jobNodes = diagramNodes.filter((n) => n.role === "jobs");
  const httpContracts = diagramEdges.filter((e) => e.evidence?.kind === "http-contract");

  const configFiles = allFiles.filter((file) =>
    /(^|\/)(package\.json|tsconfig.*\.json|pyproject\.toml|requirements\.txt|Cargo\.toml|go\.mod|pom\.xml|build\.gradle|README\.md|Dockerfile|docker-compose\.ya?ml)$/i.test(file),
  );

  const centralNodes = [...diagramNodes]
    .sort((a, b) => ((b.metrics?.incoming ?? 0) + (b.metrics?.outgoing ?? 0)) - ((a.metrics?.incoming ?? 0) + (a.metrics?.outgoing ?? 0)))
    .slice(0, 6);

  const sections: ProjectContextSection[] = [
    {
      id: "overview",
      code: "A",
      title: "Project Overview",
      summary: graph.overview || `Repository ${repository} analyzed at commit ${commitSha.slice(0, 8)}.`,
      items: [
        `Repository: ${repository}`,
        `Analyzed commit: ${commitSha}`,
        ...(branch ? [`Branch: ${branch}`] : []),
        ...(defaultBranch ? [`Default branch: ${defaultBranch}`] : []),
        `Analysis mode: ${analysisMode}`,
        `Coverage: ${graph.stats.filesAnalyzed} files analyzed, ${graph.stats.filesSkipped} skipped, ${graph.stats.importCount} import edges indexed.`,
      ],
      evidence: entryPoints.slice(0, 5),
      available: true,
    },
    {
      id: "tech-stack",
      code: "B",
      title: "Technology Stack",
      summary: languages.length || frameworks.length || graph.externalDependencies.length
        ? "Derived from indexed source files and declared dependencies."
        : "No technology stack metadata was detected in this snapshot.",
      items: [
        ...(languages.length ? [`Languages: ${languages.join(", ")}`] : []),
        ...(frameworks.length ? [`Frameworks: ${frameworks.join(", ")}`] : []),
        ...(graph.externalDependencies.length
          ? [`Key external dependencies: ${graph.externalDependencies.slice(0, 20).join(", ")}`]
          : []),
      ],
      evidence: configFiles.slice(0, 5),
      available: Boolean(languages.length || frameworks.length || graph.externalDependencies.length),
    },
    {
      id: "architecture",
      code: "C",
      title: "Architecture",
      summary: `Contains ${graph.nodes.length} structural module(s) and ${diagramNodes.length} mapped diagram file(s) with ${diagramEdges.length} verified/inferred connection(s).`,
      items: graph.nodes.slice(0, 12).map(
        (node) => `${node.label} (${node.kind}): ${node.description || `${node.filePaths.length} file(s)`}`,
      ),
      evidence: graph.nodes.slice(0, 6).flatMap((n) => n.filePaths.slice(0, 1)),
      available: graph.nodes.length > 0,
    },
    {
      id: "functionality",
      code: "D",
      title: "Important Functionality",
      summary: entryPoints.length
        ? `Identified ${entryPoints.length} entry point(s) across the analyzed repository.`
        : "No explicit entry points were classified in this snapshot.",
      items: diagramNodes
        .filter((n) => n.entryPoint || n.role === "api" || n.role === "ui" || n.role === "jobs")
        .slice(0, 12)
        .map((n) => `${n.title} (${n.path})${n.role ? ` — role: ${n.role}` : ""}`),
      evidence: entryPoints.slice(0, 8),
      available: diagramNodes.length > 0,
    },
    {
      id: "execution",
      code: "E",
      title: "Execution Behaviour",
      summary: flowsResult?.flows.length
        ? `Traced ${flowsResult.flows.length} bounded execution flow(s) from the same commit snapshot.`
        : "No multi-step execution flows were traced in this snapshot.",
      items: (flowsResult?.flows ?? []).map(
        (flow) => `[${flow.category} · ${flow.confidence}] ${flow.title}: ${flow.steps.length} step(s), starting at ${flow.entryPoint}`,
      ),
      evidence: (flowsResult?.flows ?? []).slice(0, 5).map((f) => f.entryPoint),
      available: Boolean(flowsResult?.flows.length),
    },
    {
      id: "data",
      code: "F",
      title: "Data & Persistence",
      summary: dataNodes.length
        ? `Detected ${dataNodes.length} data/persistence module(s).`
        : "No dedicated data-access modules were classified in this snapshot.",
      items: dataNodes.slice(0, 10).map((n) => `${n.title} (${n.path})`),
      evidence: dataNodes.slice(0, 6).map((n) => n.path),
      available: dataNodes.length > 0,
    },
    {
      id: "apis",
      code: "G",
      title: "APIs & Communication",
      summary: apiNodes.length || integrations.length || httpContracts.length || jobNodes.length
        ? "Summarizes verified API routes, HTTP contracts, background jobs, and integration modules."
        : "No API routes, HTTP contracts, or external integration modules were classified in this snapshot.",
      items: [
        ...httpContracts.slice(0, 10).map(
          (edge) => `HTTP contract: ${edge.evidence?.contract?.method} ${edge.evidence?.contract?.path} (${edge.source} → ${edge.target})`,
        ),
        ...apiNodes.slice(0, 8).map((n) => `API/Request module: ${n.title} (${n.path})`),
        ...integrations.slice(0, 8).map((n) => `Integration module: ${n.title} (${n.path})`),
        ...jobNodes.slice(0, 6).map((n) => `Background job module: ${n.title} (${n.path})`),
      ],
      evidence: unique([
        ...apiNodes.slice(0, 3).map((n) => n.path),
        ...integrations.slice(0, 3).map((n) => n.path),
      ]),
      available: Boolean(apiNodes.length || integrations.length || httpContracts.length || jobNodes.length),
    },
    {
      id: "setup",
      code: "H",
      title: "Project Setup & Configuration",
      summary: configFiles.length
        ? "Configuration and documentation files detected in the repository index. Secret values are never displayed or inferred."
        : "No standard setup/manifest files were indexed in this snapshot.",
      items: configFiles.slice(0, 15).map((file) => `Manifest/config file: ${file}`),
      evidence: configFiles.slice(0, 8),
      available: configFiles.length > 0,
    },
    {
      id: "files",
      code: "I",
      title: "Important Files & Directories",
      summary: allFiles.length
        ? `Bounded directory tree covering ${Math.min(allFiles.length, 40)} of ${allFiles.length} indexed file(s).`
        : "No file paths were returned in this snapshot.",
      items: allFiles.length ? [formatAsciiTree(allFiles.slice(0, 40), repository.split("/")[1] || repository)] : [],
      evidence: allFiles.slice(0, 6),
      available: allFiles.length > 0,
    },
    {
      id: "orientation",
      code: "J",
      title: "Developer Orientation",
      summary: "Suggested reading order based on entry points and module centrality.",
      items: [
        ...(entryPoints.slice(0, 4).map((p) => `Start with entry point: ${p}`)),
        ...(centralNodes.slice(0, 5).map(
          (n) => `Central module: ${n.path} (in: ${n.metrics?.incoming ?? 0}, out: ${n.metrics?.outgoing ?? 0})`,
        )),
        ...(graph.warnings.length ? [`Analysis limitations: ${graph.warnings.join(" | ")}`] : []),
        ...(graph.stats.truncated ? ["Note: Analysis was bounded; inspect omitted directories directly in GitHub."] : []),
      ],
      evidence: unique([...entryPoints.slice(0, 3), ...centralNodes.slice(0, 3).map((n) => n.path)]),
      available: true,
    },
  ];

  const mdLines = [
    `# Project Context — ${repository}`,
    "",
    `- **Commit:** \`${commitSha}\``,
    ...(branch ? [`- **Branch:** \`${branch}\``] : []),
    `- **Analysis mode:** ${analysisMode}`,
    `- **Analyzer:** ${INTELLIGENCE_VERSION}`,
    "",
    "> All facts below are derived from repository evidence at the pinned commit. Missing sections are omitted rather than invented.",
    "",
  ];

  for (const section of sections) {
    if (!section.available) continue;
    mdLines.push(`## ${section.code}. ${section.title}`);
    mdLines.push(section.summary);
    mdLines.push("");
    if (section.id === "files" && section.items[0]) {
      mdLines.push("```text");
      mdLines.push(section.items[0]);
      mdLines.push("```");
    } else {
      for (const item of section.items) {
        mdLines.push(`- ${item}`);
      }
    }
    mdLines.push("");
  }

  const markdown = mdLines.join("\n").trim() + "\n";
  const plainText = markdown
    .replace(/^#{1,3}\s+/gm, "")
    .replace(/\*\*/g, "")
    .replace(/`/g, "");

  return {
    repository,
    commitSha,
    analyzerVersion: INTELLIGENCE_VERSION,
    generatedAt: new Date().toISOString(),
    sections,
    markdown,
    plainText,
    estimatedTokens: estimateTokenCount(markdown),
    warnings: [...graph.warnings],
  };
}
