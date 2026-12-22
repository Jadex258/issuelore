const ALLOWED_HOSTS = new Set([
  "github.com",
  "www.github.com",
  "docs.github.com",
  "api.github.com",
]);

/**
 * Only https links to documented GitHub hosts may be rendered as links.
 * Everything else is returned as null and must be rendered as plain text.
 */
export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null;
  return url.toString();
}

export function safeOwnersUrl(owner: string, repo: string): string {
  return `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}`;
}
