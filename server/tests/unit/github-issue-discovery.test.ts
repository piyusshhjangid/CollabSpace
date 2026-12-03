import { describe, expect, it } from "vitest";
import {
  scoreAndRankIssues,
  type CandidateIssue,
} from "../../src/services/github-issue-matcher.service.js";
import type { ContributorProfileData } from "../../src/services/github-contributor-profile.service.js";

describe("GitHub Issue Matcher & Ranking Engine", () => {
  const mockProfile: ContributorProfileData = {
    id: "profile-1",
    userId: "user-1",
    technologies: ["TypeScript", "React", "Node.js"],
    topics: ["frontend", "devtools"],
    experienceLevel: "BEGINNER",
    learningGoals: ["Rust"],
    preferredIssueTypes: ["good first issue", "bug"],
    experienceSummary: "React and TypeScript developer",
    inferredFromGithub: true,
    lastSyncedAt: new Date().toISOString(),
    githubUsername: "testdev",
    connectedRepositoriesCount: 1,
  };

  const relationships = new Map<string, "OWNED_BY_YOU" | "COLLABSPACE_MEMBER" | "CONTRIBUTED_PREVIOUSLY" | "EXTERNAL">([
    ["collabspace/collabspace", "COLLABSPACE_MEMBER"],
    ["testdev/my-repo", "OWNED_BY_YOU"],
    ["facebook/react", "EXTERNAL"],
  ]);

  it("prioritizes unassigned issues with matching technologies and beginner labels", () => {
    const issues: CandidateIssue[] = [
      {
        id: 101,
        number: 42,
        title: "Fix button focus state in React component",
        body: "The button does not show an outline when focused. Easy starter task using TypeScript.",
        html_url: "https://github.com/collabspace/collabspace/issues/42",
        state: "open",
        comments: 1,
        labels: [{ name: "good first issue" }, { name: "bug" }],
        assignees: [],
        repository_owner: "collabspace",
        repository_name: "collabspace",
        repository_full_name: "collabspace/collabspace",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      {
        id: 102,
        number: 99,
        title: "Refactor core memory allocator in C++",
        body: "Large architectural rewrite of kernel allocator.",
        html_url: "https://github.com/external/engine/issues/99",
        state: "open",
        comments: 20,
        labels: [{ name: "architecture" }],
        assignees: [{ login: "otherdev", avatar_url: "" }],
        repository_owner: "external",
        repository_name: "engine",
        repository_full_name: "external/engine",
        created_at: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
        updated_at: new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString(),
      },
    ];

    const savedKeys = new Set<string>();
    const ranked = scoreAndRankIssues(issues, mockProfile, relationships, savedKeys);

    expect(ranked).toHaveLength(2);
    expect(ranked[0].number).toBe(42);
    expect(ranked[0].matchScore).toBeGreaterThan(ranked[1].matchScore);
    expect(ranked[0].estimatedDifficulty).toBe("BEGINNER");
    expect(ranked[0].recommendationCategory).toBe("GOOD_FIRST_ISSUE");
    expect(ranked[0].technologiesInvolved).toContain("React");
    expect(ranked[0].technologiesInvolved).toContain("TypeScript");
    expect(ranked[0].repositoryRelationship).toBe("COLLABSPACE_MEMBER");
    expect(ranked[0].whyItMatches).toContain("CollabSpace");
  });

  it("classifies stretch goals and learning goal matches accurately", () => {
    const issues: CandidateIssue[] = [
      {
        id: 201,
        number: 10,
        title: "Implement CLI parser in Rust",
        body: "Use clap to parse arguments for the new rust cli binary.",
        html_url: "https://github.com/rust-lang/example/issues/10",
        state: "open",
        comments: 2,
        labels: [{ name: "enhancement" }],
        assignees: [],
        repository_owner: "rust-lang",
        repository_name: "example",
        repository_full_name: "rust-lang/example",
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
    ];

    const ranked = scoreAndRankIssues(issues, mockProfile, relationships, new Set());
    expect(ranked[0].recommendationCategory).toBe("LEARN_NEW");
    expect(ranked[0].technologiesInvolved).toContain("Rust");
    expect(ranked[0].whyItMatches).toContain("learning goals");
  });
});
