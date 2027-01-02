import { expect, test as base, type Page, type Route } from "@playwright/test";

type Sent = { method: string; path: string; search: URLSearchParams; body: Record<string, unknown> };
type Answer = { status?: number; json?: unknown };
type Handler = Answer | ((request: Sent) => Answer);

/** Answers the API requests of a test, and remembers them. */
class FakeApi {
  readonly unexpected: string[] = [];
  private readonly sent: Sent[] = [];
  private readonly handlers = new Map<string, Handler>();

  /** `on("GET /api/things", { json: [] })`, or a function of the request. The last one counts. */
  on(route: string, handler: Handler) {
    this.handlers.set(route, handler);
  }

  requests(route: string) {
    return this.sent.filter(({ method, path }) => `${method} ${path}` === route);
  }

  async handle(route: Route) {
    const request = route.request();
    const url = new URL(request.url());
    const sent = { method: request.method(), path: decodeURIComponent(url.pathname), search: url.searchParams, body: request.postDataJSON() };
    this.sent.push(sent);
    const handler = this.handlers.get(`${sent.method} ${sent.path}`);
    if (!handler) this.unexpected.push(`${sent.method} ${sent.path}`);
    const { status = 200, json = {} } = !handler ? { status: 501 } : typeof handler === "function" ? handler(sent) : handler;
    await route.fulfill({ status, json });
  }
}

/**
 * No test talks to GitHub or to a server. Requests to other sites are blocked, and
 * a request to the API that has no answer makes the test fail.
 */
export const test = base.extend<{ api: FakeApi }>({
  api: [
    async ({ page, baseURL }, use) => {
      const api = new FakeApi();
      const { origin } = new URL(baseURL!);
      await page.route((url) => url.origin !== origin, (route) => route.abort());
      await page.route((url) => url.origin === origin && /^\/(api|auth)\//.test(url.pathname), (route) => api.handle(route));
      await use(api);
      expect(api.unexpected, "API requests without an answer").toEqual([]);
    },
    { auto: true },
  ],
});

/** A session as GitHub sign-in leaves it. There is no real token anywhere. */
export async function signIn(page: Page, api: FakeApi) {
  api.on("GET /api/workspaces", { json: { data: [] } });
  await page.addInitScript(() => {
    localStorage.setItem("accessToken", "not-a-real-token");
    localStorage.setItem("collabspace_user", JSON.stringify({ id: "user", name: "Alex", email: "alex@example.com" }));
  });
}

export { expect };
