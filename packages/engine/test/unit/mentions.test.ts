import { describe, expect, it } from "vitest";

import { extractSameRepoMentions, MAX_MENTIONED_ISSUES } from "../../src/investigate/mentions";

const ref = { owner: "o", repo: "r" };

describe("same-repository issue mentions", () => {
  it("returns nothing when the body is missing or has no mention", () => {
    expect(extractSameRepoMentions(null, ref, 5)).toEqual([]);
    expect(extractSameRepoMentions("", ref, 5)).toEqual([]);
    expect(extractSameRepoMentions("No issue here", ref, 5)).toEqual([]);
  });

  it("deduplicates repeated mentions and keeps first-appearance order", () => {
    expect(extractSameRepoMentions("See #3, then #2, then #3 again", ref, 5)).toEqual([3, 2]);
  });

  it("extracts whole numbers without splitting them", () => {
    expect(extractSameRepoMentions("Only #39120 here", ref, 5)).toEqual([39120]);
    expect(extractSameRepoMentions("Both #39 and #39120", ref, 5)).toEqual([39, 39120]);
  });

  it("ignores cross-repository references", () => {
    expect(extractSameRepoMentions("other/repo#7 and another/x#8", ref, 5)).toEqual([]);
    expect(extractSameRepoMentions("see other/repo #7", ref, 5)).toEqual([]);
    expect(extractSameRepoMentions("o/r#9 is this repository", ref, 5)).toEqual([9]);
  });

  it("accepts a full same-repository issue URL", () => {
    expect(
      extractSameRepoMentions(
        "See https://github.com/o/r/issues/4 and https://github.com/other/x/issues/6",
        ref,
        5,
      ),
    ).toEqual([4]);
  });

  it("excludes the pull request itself, zero and oversized numbers", () => {
    expect(extractSameRepoMentions("#5 #0 #99999999999999999999 #6", ref, 5)).toEqual([6]);
  });

  it("ignores mentions inside code and HTML comments", () => {
    expect(extractSameRepoMentions("```\n#1\n```\n`#2`\n<!-- #3 -->\nreal #4", ref, 5)).toEqual([
      4,
    ]);
  });

  it("bounds the result", () => {
    const result = extractSameRepoMentions("#1 #2 #3 #4 #5 #6 #7", ref, 99);
    expect(result).toHaveLength(MAX_MENTIONED_ISSUES);
    expect(result).toEqual([1, 2, 3, 4, 5]);
  });
});
