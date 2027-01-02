import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ContributionTimelineView } from "../components/github/ContributionTimeline";

describe("contribution timeline view", () => {
  it("shows partial history and links events to their sources", () => {
    const html = renderToStaticMarkup(createElement(ContributionTimelineView, {
      timeline: {
        partial: true,
        pullNumbers: [9],
        events: [{ id: "merged:9", kind: "merged", at: "2026-01-05T00:00:00Z", url: "https://github.com/a/b/pull/9", label: "Pull request merged", pullNumber: 9 }],
      },
    }));
    expect(html).toContain("Partial history");
    expect(html).toContain("PR merged");
    expect(html).toContain('href="https://github.com/a/b/pull/9"');
    expect(html).toContain('dateTime="2026-01-05T00:00:00Z"');
  });
});
