import { describe, expect, it } from "vitest";

import { readPages } from "../../src/github/pagination";

describe("page reading without the Link header", () => {
  it("stops on a short page and reports a complete read", async () => {
    const pages = [[1, 2, 3], [4]];
    const result = await readPages(
      async (page) => ({ items: pages[page - 1] ?? [], page, perPage: 3 }),
      { maxPages: 5 },
    );
    expect(result.items).toEqual([1, 2, 3, 4]);
    expect(result.pages).toBe(2);
    expect(result.complete).toBe(true);
    expect(result.truncated).toBe(false);
  });

  it("stops at the cap and reports truncation when the last page was full", async () => {
    const result = await readPages(
      async (page) => ({ items: [page, page, page], page, perPage: 3 }),
      { maxPages: 2 },
    );
    expect(result.pages).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.complete).toBe(false);
  });

  it("uses the raw count, not the parsed count, to decide page fullness", async () => {
    const result = await readPages(
      async (page) => ({ items: [1], rawCount: 3, page, perPage: 3 }),
      { maxPages: 2 },
    );
    expect(result.pages).toBe(2);
    expect(result.truncated).toBe(true);
  });
});
