import { notFound, serviceUnavailable, unauthorized } from "../lib/AppError.js";
import { getGithubAccessToken } from "./github-oauth.service.js";

export async function githubRequest(userId: string, path: string, init: RequestInit = {}) {
  const token = await getGithubAccessToken(userId);
  const url = new URL(path, "https://api.github.com");
  const response = await fetch(url, {
    ...init,
    headers: {
      accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "CollabSpace",
      authorization: `Bearer ${token}`,
      ...(init.body ? { "content-type": "application/json" } : {}),
      ...init.headers,
    },
  });
  if (response.status === 401) throw unauthorized("GitHub authorization expired. Reconnect your GitHub account.");
  if (response.status === 404) throw notFound("GitHub resource not found or is not accessible to this account.");
  if (response.status === 403) {
    if (response.headers.get("x-ratelimit-remaining") === "0") throw serviceUnavailable("GitHub API rate limit reached. Try again after the reset time.");
    const error = await response.json().catch(() => ({})) as { message?: string };
    throw serviceUnavailable(error.message || "GitHub denied this operation. Check repository permissions.");
  }
  if (!response.ok) {
    const error = await response.json().catch(() => ({})) as { message?: string };
    throw serviceUnavailable(error.message || `GitHub request failed (${response.status}).`);
  }
  return response;
}

export async function githubJSON<T>(userId: string, path: string, init?: RequestInit): Promise<T> {
  const response = await githubRequest(userId, path, init);
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}
