import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearRecentRepos,
  loadRecentRepos,
  recordRecentRepo,
} from "../lib/recentRepos";

describe("recentRepos", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("returns an empty list when nothing is stored", () => {
    expect(loadRecentRepos()).toEqual([]);
  });

  it("records a repo and loads it back", () => {
    recordRecentRepo("facebook", "react");
    const loaded = loadRecentRepos();
    expect(loaded).toHaveLength(1);
    expect(loaded[0].owner).toBe("facebook");
    expect(loaded[0].repo).toBe("react");
  });

  it("keeps the most recent repo first and removes duplicates", () => {
    recordRecentRepo("facebook", "react");
    recordRecentRepo("vercel", "next.js");
    recordRecentRepo("Facebook", "React");
    const loaded = loadRecentRepos();
    expect(loaded).toHaveLength(2);
    expect(loaded[0].owner).toBe("Facebook");
    expect(loaded[1].owner).toBe("vercel");
  });

  it("keeps at most six repos", () => {
    for (let i = 0; i < 8; i += 1) {
      recordRecentRepo(`owner${i}`, `repo${i}`);
    }
    const loaded = loadRecentRepos();
    expect(loaded).toHaveLength(6);
    expect(loaded[0].owner).toBe("owner7");
  });

  it("returns an empty list for corrupted stored data", () => {
    localStorage.setItem("collabspace-recent-repos", "not-json{{{");
    expect(loadRecentRepos()).toEqual([]);
    localStorage.setItem(
      "collabspace-recent-repos",
      JSON.stringify([{ owner: 42 }, "junk", null]),
    );
    expect(loadRecentRepos()).toEqual([]);
  });

  it("does not throw when storage is unavailable", () => {
    // Spy on the localStorage instance: the Node test environment
    // provides localStorage but no Storage constructor to spy on.
    const denied = () => {
      throw new Error("denied");
    };
    vi.spyOn(localStorage, "getItem").mockImplementation(denied);
    vi.spyOn(localStorage, "setItem").mockImplementation(denied);
    vi.spyOn(localStorage, "removeItem").mockImplementation(denied);
    expect(loadRecentRepos()).toEqual([]);
    expect(() => recordRecentRepo("facebook", "react")).not.toThrow();
    expect(() => clearRecentRepos()).not.toThrow();
  });

  it("clears the stored history", () => {
    recordRecentRepo("facebook", "react");
    clearRecentRepos();
    expect(loadRecentRepos()).toEqual([]);
  });
});
