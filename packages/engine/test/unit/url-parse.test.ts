import { describe, expect, it } from "vitest";

import { parseRepositoryApiUrl } from "../../src/domain/identity";
import { InputError } from "../../src/errors";
import { parseIssueInput } from "../../src/url/parse-issue-input";

describe("issue URL parsing", () => {
  it("accepts a canonical issue URL", () => {
    const parsed = parseIssueInput("https://github.com/simolus3/drift/issues/3912");
    expect(parsed.ref).toEqual({ owner: "simolus3", repo: "drift", number: 3912 });
    expect(parsed.kind).toBe("issue");
    expect(parsed.canonical).toBe("https://github.com/simolus3/drift/issues/3912");
  });

  it("accepts the short owner/repository#number form", () => {
    const parsed = parseIssueInput("simolus3/drift#3912");
    expect(parsed.ref).toEqual({ owner: "simolus3", repo: "drift", number: 3912 });
    expect(parsed.canonical).toBe("simolus3/drift#3912");
  });

  it("accepts a scheme-less path", () => {
    const parsed = parseIssueInput("github.com/simolus3/drift/issues/3912");
    expect(parsed.ref).toEqual({ owner: "simolus3", repo: "drift", number: 3912 });
  });

  it("accepts www, trailing slash, query and fragment", () => {
    const parsed = parseIssueInput("https://www.github.com/o/r/issues/12/?utm=1#issuecomment-99");
    expect(parsed.ref).toEqual({ owner: "o", repo: "r", number: 12 });
    expect(parsed.original).toContain("#issuecomment-99");
  });

  it("marks pull request URLs", () => {
    const parsed = parseIssueInput("https://github.com/simolus3/drift/pull/3940");
    expect(parsed.kind).toBe("pull_request");
    expect(parsed.ref.number).toBe(3940);
  });

  it("rejects other hosts", () => {
    expect(() => parseIssueInput("https://gitlab.com/o/r/issues/1")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.example.com/o/r/issues/1")).toThrow(InputError);
  });

  it("rejects credentials, ports and non-http schemes", () => {
    expect(() => parseIssueInput("https://user:pass@github.com/o/r/issues/1")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.com:8443/o/r/issues/1")).toThrow(InputError);
    expect(() => parseIssueInput("ftp://github.com/o/r/issues/1")).toThrow(InputError);
  });

  it("rejects repository, gist and extra path segments", () => {
    expect(() => parseIssueInput("https://github.com/o/r")).toThrow(InputError);
    expect(() => parseIssueInput("https://gist.github.com/o/r")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.com/o/r/issues/1/files")).toThrow(InputError);
  });

  it("rejects missing repository numbers and invalid issue numbers", () => {
    expect(() => parseIssueInput("#123")).toThrow(InputError);
    expect(() => parseIssueInput("123")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.com/o/r/issues/0")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.com/o/r/issues/abc")).toThrow(InputError);
  });

  it("rejects empty, oversized and unsafe segments", () => {
    expect(() => parseIssueInput("   ")).toThrow(InputError);
    expect(() => parseIssueInput(`https://github.com/o/r/issues/1${"0".repeat(2000)}`)).toThrow(
      InputError,
    );
    expect(() => parseIssueInput("https://github.com/../r/issues/1")).toThrow(InputError);
    expect(() => parseIssueInput("https://github.com/%2e%2e/r/issues/1")).toThrow(InputError);
  });

  it("parses repository URLs from REST payloads", () => {
    expect(parseRepositoryApiUrl("https://api.github.com/repos/o/r")).toEqual({
      owner: "o",
      repo: "r",
    });
    expect(parseRepositoryApiUrl("https://api.github.com/repos/o/r/")).toEqual({
      owner: "o",
      repo: "r",
    });
    expect(parseRepositoryApiUrl("https://evil.example/repos/o/r")).toBeNull();
    expect(parseRepositoryApiUrl("https://api.github.com/users/o")).toBeNull();
    expect(parseRepositoryApiUrl("not a url")).toBeNull();
  });

  it("keeps a stable error code and hint", () => {
    try {
      parseIssueInput("https://example.com/o/r/issues/1");
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InputError);
      const inputError = error as InputError;
      expect(inputError.code).toBe("invalid_url");
    }
  });
});
