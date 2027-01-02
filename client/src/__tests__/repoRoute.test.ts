import { describe, expect, it } from "vitest";
import {
  isReservedAppSegment,
  isValidGithubSegment,
  parseGithubInput,
  targetToAppPath,
  normalizeBranchName,
  branchToAppPath,
} from "../lib/repoRoute";

describe("repoRoute", () => {
  it("reserves application routes from being treated as GitHub owners", () => {
    expect(isReservedAppSegment("issues")).toBe(true);
    expect(isReservedAppSegment("Profile")).toBe(true);
    expect(isReservedAppSegment("context")).toBe(true);
    expect(isReservedAppSegment("facebook")).toBe(false);
  });

  it("validates GitHub owner and repository slugs with dots, hyphens, and underscores", () => {
    expect(isValidGithubSegment("vercel")).toBe(true);
    expect(isValidGithubSegment("next.js")).toBe(true);
    expect(isValidGithubSegment("my_org-1")).toBe(true);
    expect(isValidGithubSegment("..")).toBe(false);
    expect(isValidGithubSegment("a/b")).toBe(false);
  });

  it("parses owner/repo, full GitHub URLs, tree URLs, and issue URLs", () => {
    expect(parseGithubInput("facebook/react")).toEqual({
      kind: "repo",
      owner: "facebook",
      repo: "react",
    });
    expect(parseGithubInput("https://github.com/vercel/next.js")).toEqual({
      kind: "repo",
      owner: "vercel",
      repo: "next.js",
    });
    expect(parseGithubInput("https://github.com/microsoft/vscode/tree/main")).toEqual({
      kind: "repo",
      owner: "microsoft",
      repo: "vscode",
      branch: "main",
    });
    expect(parseGithubInput("https://github.com/facebook/react/issues/42")).toEqual({
      kind: "issue",
      owner: "facebook",
      repo: "react",
      issueNumber: 42,
    });
    expect(parseGithubInput("facebook/react#42")).toEqual({
      kind: "issue",
      owner: "facebook",
      repo: "react",
      issueNumber: 42,
    });
    expect(parseGithubInput("issues/my-repo")).toBeNull();
  });

  it.each([
    "facebook/react.git",
    "/facebook/react.GIT/",
    "https://github.com/facebook/react.git?tab=readme-ov-file#readme",
    "github.com/facebook/react.GIT/",
  ])("normalizes repository suffixes in %s", (input) => {
    const target = parseGithubInput(input);
    expect(target).toEqual({ kind: "repo", owner: "facebook", repo: "react" });
    expect(target && targetToAppPath(target)).toBe("/facebook/react");
  });

  it.each([
    "facebook/react.git#42",
    "/facebook/react.GIT/issues/42/",
    "https://github.com/facebook/react.git/issues/42?foo=bar#issuecomment-123",
    "github.com/facebook/react/issues/42#issuecomment-123",
  ])("round-trips issue targets from %s", (input) => {
    const target = parseGithubInput(input);
    expect(target).toEqual({ kind: "issue", owner: "facebook", repo: "react", issueNumber: 42 });
    if (!target) throw new Error("Expected valid issue target");
    expect(targetToAppPath(target)).toBe("/facebook/react/issues/42");
    expect(parseGithubInput(targetToAppPath(target))).toEqual(target);
  });

  it.each([
    "/facebook/react.git/tree/feature/docs/",
    "https://github.com/facebook/react.GIT/tree/feature/docs?tab=readme-ov-file#readme",
    "github.com/facebook/react/tree/feature%2Fdocs",
  ])("round-trips branch targets from %s", (input) => {
    const target = parseGithubInput(input);
    expect(target).toEqual({ kind: "repo", owner: "facebook", repo: "react", branch: "feature/docs" });
    if (!target) throw new Error("Expected valid repository target");
    expect(targetToAppPath(target)).toBe("/facebook/react/tree/feature%2Fdocs");
    expect(parseGithubInput(targetToAppPath(target))).toEqual(target);
  });

  it("decodes an encoded branch once before building its app route", () => {
    const target = parseGithubInput("https://github.com/facebook/react/tree/topic%23notes");
    expect(target).toEqual({ kind: "repo", owner: "facebook", repo: "react", branch: "topic#notes" });
    if (!target) throw new Error("Expected valid repository target");
    expect(targetToAppPath(target)).toBe("/facebook/react/tree/topic%23notes");
    expect(parseGithubInput(targetToAppPath(target))).toEqual(target);
  });

  it.each(["issues", "Profile", "ARCHITECTURE", "CoNtExT", "pull-REQUESTS"])(
    "rejects reserved owner %s in all supported input forms",
    (owner) => {
      for (const input of [
        `${owner}/react`,
        `${owner}/react#42`,
        `/${owner}/react/issues/42`,
        `/${owner}/react/tree/main`,
        `https://github.com/${owner}/react.git`,
        `https://github.com/${owner}/react/issues/42#issuecomment-123`,
        `github.com/${owner}/react/tree/main`,
      ]) {
        expect(parseGithubInput(input), input).toBeNull();
      }
    },
  );

  it.each([
    "facebook/.git",
    "facebook/..git#42",
    "facebook/.git/issues/42",
    "facebook/.git/tree/main",
    "https://github.com/facebook/.git",
    "https://github.com/facebook/react/tree/%E0%A4",
    "https://example.com/facebook/react",
    "facebook/react/issues/0",
    "facebook/react#9007199254740992",
  ])("rejects invalid targets from %s", (input) => {
    expect(parseGithubInput(input)).toBeNull();
  });

  it("builds clean app paths", () => {
    expect(targetToAppPath({ kind: "repo", owner: "vercel", repo: "next.js" })).toBe("/vercel/next.js");
    expect(targetToAppPath({ kind: "issue", owner: "facebook", repo: "react", issueNumber: 42 })).toBe(
      "/facebook/react/issues/42",
    );
  });
    it("normalizes and validates branch names", () => {
    expect(normalizeBranchName("main")).toBe("main");
    expect(normalizeBranchName(" feature/login-page ")).toBe("feature/login-page");
    expect(normalizeBranchName("release/v1.0")).toBe("release/v1.0");

    expect(normalizeBranchName("")).toBeNull();
    expect(normalizeBranchName("feature//login")).toBeNull();
    expect(normalizeBranchName("../main")).toBeNull();
    expect(normalizeBranchName("feature name")).toBeNull();
    expect(normalizeBranchName("feature\\login")).toBeNull();
  });

  it("builds correct paths for selected and default branches", () => {
    expect(
      branchToAppPath("facebook", "react", "feature/login", "main"),
    ).toBe("/facebook/react/tree/feature%2Flogin");

    expect(
      branchToAppPath("facebook", "react", "main", "main"),
    ).toBe("/facebook/react");

    expect(
      branchToAppPath("facebook", "react", "../main", "main"),
    ).toBeNull();
  });
});
