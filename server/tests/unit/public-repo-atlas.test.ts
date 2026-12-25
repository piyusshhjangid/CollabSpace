import { describe, expect, it } from "vitest";
import { matchIssueToSnapshot } from "../../src/services/repo-atlas.service.js";

describe("matchIssueToSnapshot", () => {
  const sampleGraph = {
    overview: "API and UI modules",
    nodes: [
      {
        id: "mod-auth",
        label: "Auth Service",
        description: "Handles JWT and GitHub OAuth login",
        filePaths: ["server/src/services/auth.service.ts", "server/src/routes/auth.routes.ts"],
      },
      {
        id: "mod-atlas",
        label: "RepoAtlas Diagram",
        description: "Renders interactive architecture graph",
        filePaths: ["client/src/components/repo-atlas/RepoAtlasDiagram.tsx"],
      },
    ],
  };

  it("matches relevant modules and files from issue title, body, and labels", () => {
    const matches = matchIssueToSnapshot(
      {
        title: "Fix OAuth token refresh in auth.service.ts",
        body: "JWT refresh fails when rotating tokens.",
        labels: [{ name: "security" }],
      },
      sampleGraph,
    );

    expect(matches).toHaveLength(1);
    expect(matches[0]?.moduleId).toBe("mod-auth");
    expect(matches[0]?.relevantFiles).toContain("server/src/services/auth.service.ts");
  });

  it("returns empty array when no snapshot nodes or no matching terms exist", () => {
    expect(
      matchIssueToSnapshot({ title: "Unrelated CSS typo", body: null, labels: [] }, sampleGraph),
    ).toEqual([]);
    expect(matchIssueToSnapshot({ title: "Fix auth", body: null, labels: [] }, null)).toEqual([]);
  });
});
