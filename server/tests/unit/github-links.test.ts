import { describe, expect, it } from "vitest";
import { githubClosingIssueNumbers } from "../../src/lib/github-links.js";

describe("githubClosingIssueNumbers", () => {
  it("extracts GitHub closing references from a title and description", () => {
    expect(githubClosingIssueNumbers("Fixes #12", "Resolves #18 and closes #23")).toEqual([12, 18, 23]);
  });

  it("normalizes duplicate references without treating a plain mention as a link", () => {
    expect(githubClosingIssueNumbers("Fixes #7", "Context for #8. fixes #7 again.")).toEqual([7]);
  });

  it("ignores malformed, zero, and negative references", () => {
    expect(githubClosingIssueNumbers("Fixes #0", "Fixes #-2, resolves issue 4")).toEqual([]);
  });
});
