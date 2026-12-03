/**
 * Extract GitHub closing references from a pull request title or description.
 * We deliberately recognise only GitHub's closing-keyword form so a casual
 * `#123` mention is never presented as a task lifecycle link.
 */
export function githubClosingIssueNumbers(title: string, body: string | null | undefined) {
  const references = [...`${title}\n${body ?? ""}`.matchAll(/\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+#(\d+)\b/gi)]
    .map((match) => Number.parseInt(match[1] ?? "", 10))
    .filter((number) => Number.isSafeInteger(number) && number > 0);

  return Array.from(new Set(references)).slice(0, 50);
}
