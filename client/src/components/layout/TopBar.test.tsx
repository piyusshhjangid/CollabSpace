// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it, vi } from "vitest";
import { markAllGithubNotificationsRead, markGithubNotificationRead } from "../../api/githubPlatform";
import TopBar from "./TopBar";

vi.mock("../../hooks/useAuth", () => ({ useAuth: () => ({ user: null }) }));
vi.mock("../../api/githubPlatform", () => ({
  getGithubNotifications: vi.fn(),
  markAllGithubNotificationsRead: vi.fn(),
  markGithubNotificationRead: vi.fn(),
}));

it("preserves read actions, dismisses outside and restores focus on Escape", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  const client = new QueryClient();
  client.setQueryData(["github-notifications"], {
    unread: 1,
    items: [{ id: "note-1", title: "New review", type: "review", read_at: null, href: "/activity" }],
  });
  try {
    act(() => root.render(
      <MemoryRouter><QueryClientProvider client={client}>
        <TopBar isDarkMode={false} onToggleTheme={vi.fn()} />
      </QueryClientProvider></MemoryRouter>
    ));
    const bell = host.querySelector<HTMLButtonElement>('[aria-label="Notifications"]')!;
    const outside = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
    const press = (target: Element) => {
      act(() => { target.dispatchEvent(new MouseEvent("mousedown", { bubbles: true })); });
    };
    act(() => bell.click());
    press(bell.nextElementSibling!);
    expect(bell.getAttribute("aria-expanded")).toBe("true");
    press(outside);
    expect(bell.getAttribute("aria-expanded")).toBe("false");
    act(() => bell.click());
    bell.nextElementSibling!.querySelector("button")!.focus();
    act(() => { document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(bell.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(bell);
    expect(markAllGithubNotificationsRead).not.toHaveBeenCalled();
    expect(markGithubNotificationRead).not.toHaveBeenCalled();

    act(() => bell.click());
    const menu = bell.nextElementSibling!;
    await act(async () => { menu.querySelector("button")!.click(); });
    expect(markAllGithubNotificationsRead).toHaveBeenCalledTimes(1);
    expect(bell.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { menu.querySelector("a")!.click(); });
    expect(vi.mocked(markGithubNotificationRead).mock.calls[0]?.[0]).toBe("note-1");
    expect(bell.getAttribute("aria-expanded")).toBe("false");
  } finally {
    act(() => root.unmount());
    client.clear();
    host.remove();
    vi.unstubAllGlobals();
  }
});
