import { startGithubOAuth, type GithubOAuthIntent } from "../api/auth";
import type { LoginResult } from "../types/auth";

type OAuthMessage = {
  type?: string;
  intent?: "LOGIN" | "LINK";
  session?: LoginResult;
  connected?: boolean;
  username?: string;
  error?: string;
};

function expectedOrigin() {
  return new URL(import.meta.env.VITE_API_BASE_URL ?? window.location.origin, window.location.origin).origin;
}

export async function runGithubOAuth(intent: GithubOAuthIntent): Promise<OAuthMessage> {
  const popup = window.open("about:blank", "collabspace-github-oauth", "popup=yes,width=560,height=720");
  if (!popup) throw new Error("Your browser blocked the GitHub sign-in window. Allow popups and try again.");
  popup.document.title = "Connecting to GitHub";

  try {
    const authorizationUrl = await startGithubOAuth(intent);
    popup.location.replace(authorizationUrl);
  } catch (error) {
    popup.close();
    throw error;
  }

  return new Promise<OAuthMessage>((resolve, reject) => {
    const timeout = window.setTimeout(() => finish(new Error("GitHub sign-in timed out. Try again.")), 5 * 60 * 1000);
    const closed = window.setInterval(() => {
      if (popup.closed) finish(new Error("GitHub sign-in was closed before it finished."));
    }, 400);
    const origin = expectedOrigin();

    const onMessage = (event: MessageEvent<OAuthMessage>) => {
      if (event.origin !== origin || event.data?.type !== "COLLABSPACE_GITHUB_OAUTH_RESULT") return;
      if (event.data.error) finish(new Error(event.data.error));
      else finish(undefined, event.data);
    };
    const finish = (error?: Error, value?: OAuthMessage) => {
      window.clearTimeout(timeout);
      window.clearInterval(closed);
      window.removeEventListener("message", onMessage);
      if (!popup.closed) popup.close();
      if (error) reject(error);
      else resolve(value ?? {});
    };
    window.addEventListener("message", onMessage);
  });
}
