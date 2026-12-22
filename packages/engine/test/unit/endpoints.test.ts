import { describe, expect, it } from "vitest";

import { API_ORIGIN, apiUrl, assertAllowedApiUrl, endpoints } from "../../src/github/endpoints";
import { GithubError } from "../../src/errors";

const ref = { owner: "o", repo: "r", number: 7 };

describe("API endpoints", () => {
  it("builds documented endpoints on the API origin", () => {
    expect(endpoints.repository(ref)).toBe(`${API_ORIGIN}/repos/o/r`);
    expect(endpoints.issue(ref)).toBe(`${API_ORIGIN}/repos/o/r/issues/7`);
    expect(endpoints.timeline(ref, 2)).toBe(
      `${API_ORIGIN}/repos/o/r/issues/7/timeline?per_page=100&page=2`,
    );
    expect(endpoints.pullRequest(ref, 9)).toBe(`${API_ORIGIN}/repos/o/r/pulls/9`);
    expect(endpoints.pullRequestFiles(ref, 9, 1)).toBe(
      `${API_ORIGIN}/repos/o/r/pulls/9/files?per_page=100&page=1`,
    );
    expect(endpoints.communityProfile(ref)).toBe(`${API_ORIGIN}/repos/o/r/community/profile`);
    expect(endpoints.content(ref, "docs/a b.md", "main")).toBe(
      `${API_ORIGIN}/repos/o/r/contents/docs/a%20b.md?ref=main`,
    );
  });

  it("encodes search queries", () => {
    const url = endpoints.searchIssues("repo:o/r type:pr is:merged", 1);
    expect(url.startsWith(`${API_ORIGIN}/search/issues?`)).toBe(true);
    const params = new URL(url).searchParams;
    expect(params.get("q")).toBe("repo:o/r type:pr is:merged");
    expect(params.get("per_page")).toBe("1");
  });

  it("rejects non-API origins and undocumented paths", () => {
    expect(() => assertAllowedApiUrl("https://evil.example/repos/o/r")).toThrow(GithubError);
    expect(() => assertAllowedApiUrl("https://api.github.com/user")).toThrow(GithubError);
    expect(() => assertAllowedApiUrl("https://api.github.com/repos/o/r/../../user")).toThrow(
      GithubError,
    );
  });

  it("rejects protocol-relative and control-character paths", () => {
    expect(() => apiUrl("//evil.example/repos/o/r")).toThrow(GithubError);
    expect(() => apiUrl("/repos/o/r\u0000")).toThrow(GithubError);
    expect(() => apiUrl("/repos/o/r\\..\\x")).toThrow(GithubError);
  });

  it("rejects unsafe content paths", () => {
    expect(() => endpoints.content(ref, "../secret", "main")).toThrow(GithubError);
    expect(() => endpoints.content(ref, "docs/../../secret", "main")).toThrow(GithubError);
    expect(() => endpoints.content(ref, "", "main")).toThrow(GithubError);
  });

  it("never emits credentials", () => {
    const url = new URL(endpoints.issue(ref));
    expect(url.username).toBe("");
    expect(url.password).toBe("");
  });
});
