import {
  INTELLIGENCE_VERSION,
  type ClaudeVideoPromptDocument,
  type ExecutionFlowsResult,
  type RepositoryIntelligenceInput,
  type VideoPromptScene,
} from "./types";

function unique<T>(items: T[]): T[] {
  return [...new Set(items)];
}

export function chooseDefaultVideoDuration(input: RepositoryIntelligenceInput): 60 | 90 | 120 {
  const nodeCount = input.graph.diagram?.nodes.length ?? input.graph.nodes.length;
  if (nodeCount <= 8) return 60;
  if (nodeCount >= 22) return 120;
  return 90;
}

function scaleTimestamps(durationSec: 60 | 90 | 120): Array<[number, number]> {
  if (durationSec === 60) {
    return [
      [0, 8],
      [8, 18],
      [18, 32],
      [32, 46],
      [46, 54],
      [54, 60],
    ];
  }
  if (durationSec === 120) {
    return [
      [0, 14],
      [14, 34],
      [34, 62],
      [62, 90],
      [90, 108],
      [108, 120],
    ];
  }
  return [
    [0, 10],
    [10, 25],
    [25, 45],
    [45, 65],
    [65, 80],
    [80, 90],
  ];
}

export function buildClaudeVideoPrompt(
  input: RepositoryIntelligenceInput,
  flowsResult?: ExecutionFlowsResult | null,
  requestedDuration?: 60 | 90 | 120,
): ClaudeVideoPromptDocument {
  const { repository, commitSha, branch, defaultBranch, graph } = input;
  const durationSec = requestedDuration ?? chooseDefaultVideoDuration(input);
  const ranges = scaleTimestamps(durationSec);
  const shortSha = commitSha.slice(0, 8);
  const diagramNodes = graph.diagram?.nodes ?? [];
  const diagramEdges = graph.diagram?.edges ?? [];

  const languages = unique([
    ...diagramNodes.map((n) => n.language).filter((v): v is string => Boolean(v)),
    ...graph.nodes.map((n) => n.language).filter((v): v is string => Boolean(v)),
    ...(graph.analysis?.supportedLanguages ?? []),
  ]);
  const frameworks = unique(
    graph.nodes.map((n) => n.framework).filter((v): v is string => Boolean(v)),
  );
  const stackSummary = unique([...languages, ...frameworks, ...graph.externalDependencies.slice(0, 8)]);
  const entryPoints = unique(diagramNodes.filter((n) => n.entryPoint).map((n) => n.path));
  const keyModules = graph.nodes.slice(0, 6);
  const topFlows = (flowsResult?.flows ?? []).slice(0, 3);
  const integrationNodes = diagramNodes.filter((n) => n.role === "integration").slice(0, 4);
  const dataNodes = diagramNodes.filter((n) => n.role === "data").slice(0, 4);

  const flowNames = topFlows.length
    ? topFlows.map((f) => `${f.title} (${f.steps.map((s) => s.title).slice(0, 4).join(" → ")})`).join("; ")
    : "No verified multi-step execution flows were available in this snapshot; visualize only the confirmed module connections.";

  const archList = keyModules.length
    ? keyModules.map((m) => `${m.label} (${m.kind})`).join(", ")
    : diagramNodes.slice(0, 6).map((n) => n.title).join(", ");

  const scenes: VideoPromptScene[] = [
    {
      sceneNumber: 1,
      startSec: ranges[0]![0],
      endSec: ranges[0]![1],
      section: "Introduction",
      objective: "Identify the repository, its verified purpose, and the pinned commit.",
      narration: `${repository} is analyzed here at commit ${shortSha}. ${graph.overview || "Let's walk through its verified architecture, stack, and execution paths."}`,
      onScreenText: `${repository}\nCommit ${shortSha}${branch ? ` · ${branch}` : ""}`,
      mainVisual: `Dark navy canvas (#0A0D1E) revealing the title card "${repository}" framed by a subtle purple-to-blue gradient node grid (#9333EA → #3B82F6).`,
      secondaryVisuals: `Floating subtle badges showing "${graph.stats.filesAnalyzed} files analyzed" and "${diagramNodes.length} mapped components".`,
      animationSequence: "0s–2s: grid lines draw in smoothly; 2s–5s: repository title fades and rises slightly; 5s–end: camera glides subtly toward the center node.",
      cameraComposition: "Centered widescreen 16:9 composition with generous negative space.",
      transition: "Morph center node into the technology stack constellation.",
      sourceEvidence: [`snapshot:${shortSha}`, ...entryPoints.slice(0, 2)],
    },
    {
      sceneNumber: 2,
      startSec: ranges[1]![0],
      endSec: ranges[1]![1],
      section: "Technology",
      objective: "Present only the verified languages, frameworks, and key dependencies.",
      narration: stackSummary.length
        ? `Under the hood, the analyzed files use ${stackSummary.slice(0, 6).join(", ")}. Every technology shown is taken directly from the repository snapshot.`
        : "The analyzed snapshot did not declare explicit framework metadata, so this scene highlights the confirmed file types present in the repository.",
      onScreenText: stackSummary.length ? stackSummary.slice(0, 8).join(" · ") : "Verified repository files",
      mainVisual: `Clean orbital layout of verified stack chips: ${stackSummary.slice(0, 8).join(", ") || "indexed source files"}.`,
      secondaryVisuals: "Minimal monospace counters showing analyzed vs. skipped files.",
      animationSequence: "Chips stagger in with 120ms ease-out transitions; thin gradient lines connect related runtime layers.",
      cameraComposition: "Balanced horizontal band keeping text legible at 1080p.",
      transition: "Chips slide upward and compress into a top metadata bar as the architecture map builds below.",
      sourceEvidence: graph.nodes.slice(0, 4).flatMap((n) => n.filePaths.slice(0, 1)),
    },
    {
      sceneNumber: 3,
      startSec: ranges[2]![0],
      endSec: ranges[2]![1],
      section: "Architecture",
      objective: "Visualize the actual components and verified dependencies.",
      narration: `Structurally, the repository organizes around ${archList || "its indexed source modules"}, linked by ${diagramEdges.length} mapped dependency connections.`,
      onScreenText: `Architecture Map\n${graph.nodes.length} modules · ${diagramEdges.length} connections`,
      mainVisual: `Animated directed graph of actual modules: ${keyModules.map((m) => m.label).join(" → ") || diagramNodes.slice(0, 6).map((n) => n.title).join(" → ")}.`,
      secondaryVisuals: `Subtle cluster halos grouping related roles (${unique(diagramNodes.map((n) => n.role).filter(Boolean)).join(", ") || "core modules"}).`,
      animationSequence: "Nodes pop in by architectural layer (entry → UI/API → logic → data/integrations). Gradient strokes draw along verified edges in topological order.",
      cameraComposition: "Slight pan across the graph from entry points toward downstream layers.",
      transition: "Dim unrelated nodes and spotlight the highest-importance execution path.",
      sourceEvidence: diagramEdges.slice(0, 6).map((e) => e.evidence?.file ?? e.source),
    },
    {
      sceneNumber: 4,
      startSec: ranges[3]![0],
      endSec: ranges[3]![1],
      section: "Execution",
      objective: "Animate real traced execution flows with directional arrows.",
      narration: topFlows.length
        ? `When the system runs, key verified paths include: ${flowNames}.`
        : "Because static analysis found limited cross-file call evidence, this scene traces only the confirmed module links without adding speculative runtime steps.",
      onScreenText: topFlows.length ? topFlows[0]!.title : "Verified module links",
      mainVisual: topFlows.length
        ? `Step-by-step animated flow for "${topFlows[0]!.title}" showing: ${topFlows[0]!.steps.map((s) => s.title).join(" → ")}.`
        : `Highlight the verified edges between ${diagramNodes.slice(0, 4).map((n) => n.title).join(" and ")}.`,
      secondaryVisuals: "Traveling glowing pulse along each directional arrow; subtle file path caption under the active node.",
      animationSequence: "Highlight each step sequentially, holding briefly on handoff arrows. Use dashed strokes for inferred or unresolved edges.",
      cameraComposition: "Smooth horizontal tracking shot following the active signal pulse.",
      transition: "Cross-fade into a focused split view of key implementation modules.",
      sourceEvidence: topFlows.length ? topFlows[0]!.steps.map((s) => s.filePath) : diagramEdges.slice(0, 4).map((e) => e.source),
    },
    {
      sceneNumber: 5,
      startSec: ranges[4]![0],
      endSec: ranges[4]![1],
      section: "Implementation",
      objective: "Spotlight concrete modules, data stores, and integration boundaries.",
      narration: `Important implementation areas include ${[...dataNodes, ...integrationNodes].slice(0, 4).map((n) => n.title).join(", ") || diagramNodes.slice(0, 4).map((n) => n.title).join(", ")}.`,
      onScreenText: "Key Modules & Boundaries",
      mainVisual: "Clean two-column card highlight showing verified file paths and module responsibilities (no invented code snippets).",
      secondaryVisuals: `Minimal callout badges for ${dataNodes.length} data module(s) and ${integrationNodes.length} integration module(s).`,
      animationSequence: "Cards slide in with soft vertical parallax; active border highlights sequentially.",
      cameraComposition: "Tight focus on the two cards with crisp monospace file labels.",
      transition: "Cards shrink cleanly into a checklist for developers getting started.",
      sourceEvidence: unique([...dataNodes, ...integrationNodes, ...diagramNodes].slice(0, 5).map((n) => n.path)),
    },
    {
      sceneNumber: 6,
      startSec: ranges[5]![0],
      endSec: ranges[5]![1],
      section: "Contribution",
      objective: "Close with verified developer starting points and commit identity.",
      narration: entryPoints.length
        ? `If you're exploring or contributing to ${repository}, start with ${entryPoints.slice(0, 3).join(", ")}. All insights reflect commit ${shortSha}.`
        : `All architecture and flow visuals reflect ${repository} at commit ${shortSha}. Explore the source files directly on GitHub to dive deeper.`,
      onScreenText: `Start reading:\n${entryPoints.slice(0, 3).join("\n") || repository}\nCommit ${shortSha}`,
      mainVisual: "Clean closing card with purple-to-blue gradient hairline, verified starting-point file list, and repository URL.",
      secondaryVisuals: `Small footer watermark: "Evidence-backed by GitCollab · commit ${shortSha}".`,
      animationSequence: "Starting-point paths fade in line by line; subtle shimmer sweeps across the gradient rule before holding cleanly.",
      cameraComposition: "Centered closing frame with steady 1.5-second hold.",
      transition: "Fade cleanly to dark navy (#0A0D1E).",
      sourceEvidence: entryPoints.slice(0, 4),
    },
  ];

  const warnings: string[] = [];
  if (!topFlows.length) {
    warnings.push("No multi-step execution flows were traced; Scene 4 is limited to confirmed structural edges.");
  }
  if (graph.stats.truncated) {
    warnings.push("Repository analysis was bounded; omitted modules should not be invented in the video.");
  }

  const md = [
    `# Claude Video Prompt — ${repository}`,
    "",
    `Create a polished **${durationSec}-second** motion-graphics explainer video for **${repository}** (pinned to commit \`${commitSha}\`${branch ? `, branch \`${branch}\`` : ""}${defaultBranch ? `, default branch \`${defaultBranch}\`` : ""}).`,
    "",
    "## 1. Project Identity & Purpose",
    `- **Repository:** ${repository}`,
    `- **Commit SHA:** \`${commitSha}\``,
    `- **Purpose:** ${graph.overview || "Explain the verified structure and behaviour of the repository."}`,
    "",
    "## 2. Audience & Narrative Objective",
    "- **Audience:** Software engineers and open-source contributors encountering this codebase for the first time.",
    "- **Narrative Objective:** Teach how the system is actually structured, what technologies it uses, and how key paths execute — prioritizing factual clarity over marketing hype.",
    "",
    "## 3. Target Duration & Visual Identity",
    `- **Duration:** ${durationSec} seconds (16:9, 1080p, 30fps or 60fps).`,
    "- **Background:** Deep navy (`#0A0D1E`) with subtle grid texture.",
    "- **Accents:** Purple-to-blue gradient (`#9333EA` → `#3B82F6`) with restrained cyan (`#06B6D4`) highlights for active pulses.",
    "- **Typography:** Clean modern sans-serif (e.g., Inter / Space Grotesk) for headings and crisp monospace (e.g., JetBrains Mono) for file paths and commit SHAs.",
    "- **Audio Guidance:** Calm, minimal ambient electronic bed kept well below narration volume; subtle soft-click/whoosh SFX on node transitions only.",
    "",
    "## 4. Strict Accuracy Rules (MUST FOLLOW)",
    "- Use **only** the supplied repository information below as the factual basis.",
    "- **Do NOT** invent functionality, technologies, APIs, database tables, integrations, or execution steps.",
    "- **Do NOT** depict unsupported features or fake code snippets.",
    "- Mark inferred/uncertain relationships visually with dashed lines or omit them.",
    "- Keep every displayed module name, file path, and commit SHA consistent with the supplied evidence.",
    "",
    "## 5. Storyboard & Scene-by-Scene Directions",
    "",
    "| Time | Section | Objective |",
    "|---|---|---|",
    ...scenes.map((s) => `| ${s.startSec}–${s.endSec}s | ${s.section} | ${s.objective} |`),
    "",
    ...scenes.flatMap((s) => [
      `### Scene ${s.sceneNumber}: ${s.section} (${s.startSec}–${s.endSec}s)`,
      `- **Objective:** ${s.objective}`,
      `- **Narration:** "${s.narration}"`,
      `- **On-screen text:** \`${s.onScreenText.replace(/\n/g, " | ")}\``,
      `- **Main visual:** ${s.mainVisual}`,
      `- **Secondary visuals:** ${s.secondaryVisuals}`,
      `- **Animation sequence:** ${s.animationSequence}`,
      `- **Camera / composition:** ${s.cameraComposition}`,
      `- **Transition:** ${s.transition}`,
      `- **Source evidence:** ${s.sourceEvidence.length ? s.sourceEvidence.map((e) => `\`${e}\``).join(", ") : "Repository snapshot"}`,
      "",
    ]),
    "## 6. Factual Repository Evidence Summary",
    `- **Files analyzed:** ${graph.stats.filesAnalyzed} (skipped: ${graph.stats.filesSkipped})`,
    `- **Modules:** ${graph.nodes.map((n) => n.label).join(", ") || "None classified"}`,
    `- **Verified stack:** ${stackSummary.join(", ") || "None declared"}`,
    `- **Entry points:** ${entryPoints.join(", ") || "None classified"}`,
    `- **Execution flows traced:** ${topFlows.length}`,
    ...(warnings.length ? ["", "### Limitations to Respect", ...warnings.map((w) => `- ${w}`)] : []),
    "",
  ].join("\n");

  const plainText = md.replace(/^#{1,3}\s+/gm, "").replace(/\*\*/g, "").replace(/`/g, "");

  return {
    repository,
    commitSha,
    analyzerVersion: INTELLIGENCE_VERSION,
    generatedAt: new Date().toISOString(),
    durationSec,
    scenes,
    markdown: md,
    plainText,
    warnings,
  };
}
