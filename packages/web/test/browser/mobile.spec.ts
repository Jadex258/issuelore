import { expect, test } from "@playwright/test";

import {
  fillIssue,
  installRoutes,
  loadFixture,
  screenshotPath,
  type FixtureEntry,
} from "./harness";

test.use({ viewport: { width: 360, height: 800 }, hasTouch: true });

test.beforeEach(async ({ page }) => {
  // Fixtures are historical. Fix Date only; timers stay real.
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00Z"));
});

function repoPayload(name: string) {
  return {
    full_name: name,
    html_url: `https://github.com/${name}`,
    description: "browser test repository",
    stargazers_count: 10,
    forks_count: 1,
    open_issues_count: 2,
    default_branch: "main",
    archived: false,
    has_issues: true,
    pushed_at: "2026-12-01T00:00:00Z",
    license: null,
    owner: { type: "User" },
  };
}

function issuePayload(number: number, title: string, extra: Record<string, unknown> = {}) {
  return {
    number,
    title,
    state: "open",
    state_reason: null,
    labels: [],
    user: { login: "reporter" },
    author_association: "NONE",
    created_at: "2025-01-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    closed_at: null,
    comments: 0,
    html_url: `https://github.com/o/r/issues/${number}`,
    locked: false,
    ...extra,
  };
}

function minimalApi(name: string, number: number, title: string): FixtureEntry[] {
  return [
    { path: `/repos/${name}`, body: repoPayload(name) },
    { path: `/repos/${name}/issues/${number}`, body: issuePayload(number, title) },
    { path: `/repos/${name}/issues/${number}/timeline`, body: [] },
    { path: `/repos/${name}/community/profile`, body: { files: {} } },
    { path: "/search/issues", body: { total_count: 0, incomplete_results: false, items: [] } },
  ];
}

async function assertTargets(page: import("@playwright/test").Page, label: string) {
  const result = await page.evaluate(() => {
    const elements = [
      ...document.querySelectorAll(
        "a[href], button, summary, input, textarea, select, [role='button']",
      ),
    ];
    const visible = elements
      .map((element) => ({ element, rect: element.getBoundingClientRect() }))
      .filter(({ element, rect }) => {
        if (rect.width === 0 || rect.height === 0) return false;
        const style = getComputedStyle(element);
        if (style.visibility === "hidden" || style.display === "none") return false;
        let current: Element | null = element;
        while (current) {
          if (current instanceof HTMLDetailsElement && !current.open) {
            const summary = current.querySelector(":scope > summary");
            if (!summary || !summary.contains(element)) return false;
          }
          current = current.parentElement;
        }
        return true;
      });
    const chain = (element: Element) => {
      const parts: string[] = [];
      let current: Element | null = element;
      for (let depth = 0; depth < 6 && current; depth++) {
        const rect = current.getBoundingClientRect();
        const open = current instanceof HTMLDetailsElement ? ` open=${current.open}` : "";
        parts.push(
          `${current.tagName.toLowerCase()}.${typeof current.className === "string" ? current.className : ""}[h${Math.round(rect.height)} y${Math.round(rect.top)}${open}]`,
        );
        current = current.parentElement;
      }
      return parts.join("<");
    };
    const describe = (element: Element) => {
      const rect = element.getBoundingClientRect();
      return `${element.tagName.toLowerCase()} ${Math.round(rect.width)}x${Math.round(rect.height)} @${Math.round(rect.left)},${Math.round(rect.top)} ${chain(element)} ${(element.textContent ?? "").trim().slice(0, 30)}`;
    };
    const small = visible
      .filter(({ rect }) => rect.width < 43.5 || rect.height < 43.5)
      .map(({ element }) => describe(element));
    const overlaps: string[] = [];
    for (let i = 0; i < visible.length; i++) {
      for (let j = i + 1; j < visible.length; j++) {
        const a = visible[i]!;
        const b = visible[j]!;
        if (a.element.contains(b.element) || b.element.contains(a.element)) continue;
        const width = Math.min(a.rect.right, b.rect.right) - Math.max(a.rect.left, b.rect.left);
        const height = Math.min(a.rect.bottom, b.rect.bottom) - Math.max(a.rect.top, b.rect.top);
        if (width > 1 && height > 1)
          overlaps.push(`${describe(a.element)} <> ${describe(b.element)}`);
      }
    }
    return {
      small,
      overlaps,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });
  expect(result, label).toEqual({ small: [], overlaps: [], overflow: false });
}

test("landing, error and pull request states meet 44 px targets at 360 px", async ({
  page,
  context,
  baseURL,
}) => {
  await page.goto("/");
  await assertTargets(page, "landing");

  await installRoutes(context, { baseURL: baseURL!, api: [] });
  await fillIssue(page, "https://example.com/o/r/issues/1");
  await expect(page.getByRole("alert")).toBeVisible();
  await assertTargets(page, "error");

  const api: FixtureEntry[] = [
    { path: "/repos/o/r", body: repoPayload("o/r") },
    {
      path: "/repos/o/r/issues/5",
      body: issuePayload(5, "A pull request", {
        html_url: "https://github.com/o/r/pull/5",
        pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/5" },
        body: "Related to #2",
      }),
    },
  ];
  await installRoutes(context, { baseURL: baseURL!, api });
  await fillIssue(page, "https://github.com/o/r/pull/5");
  await expect(page.getByText(/is a pull request, not an issue/)).toBeVisible({
    timeout: 15_000,
  });
  await assertTargets(page, "pull request");
  await page.screenshot({ path: screenshotPath("mobile-pr"), fullPage: true });
});

test("complete, expanded, partial, text-only and empty reports meet 44 px targets", async ({
  page,
  context,
  baseURL,
}) => {
  await installRoutes(context, { baseURL: baseURL!, api: loadFixture("drift-3912") });
  await page.goto("/");
  await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
  await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
    timeout: 15_000,
  });
  await assertTargets(page, "complete report");
  await page.screenshot({ path: screenshotPath("mobile-complete"), fullPage: true });

  const summary = page.locator("article").first().locator("summary").first();
  await summary.tap();
  await expect(page.locator("details[open] summary").first()).toBeVisible();
  await assertTargets(page, "expanded evidence");

  const timelinePage = (count: number) =>
    Array.from({ length: count }, () => ({
      event: "commented",
      created_at: "2026-01-01T00:00:00Z",
      actor: { login: "someone" },
      body: "note",
      author_association: "NONE",
    }));
  const partialApi: FixtureEntry[] = [
    { path: "/repos/o/r", body: repoPayload("o/r") },
    { path: "/repos/o/r/issues/1", body: issuePayload(1, "Partial issue") },
    { path: "/repos/o/r/issues/1/timeline", query: { page: "1" }, body: timelinePage(100) },
    { path: "/repos/o/r/issues/1/timeline", query: { page: "2" }, body: timelinePage(100) },
    { path: "/repos/o/r/issues/1/timeline", query: { page: "3" }, body: timelinePage(100) },
    { path: "/repos/o/r/community/profile", status: 404, body: { message: "Not Found" } },
    { path: "/search/issues", body: { total_count: 0, incomplete_results: false, items: [] } },
  ];
  await installRoutes(context, { baseURL: baseURL!, api: partialApi });
  await fillIssue(page, "https://github.com/o/r/issues/1");
  await expect(page.getByRole("heading", { level: 1, name: "Partial issue" })).toBeVisible({
    timeout: 15_000,
  });
  await assertTargets(page, "partial report");
  await page.screenshot({ path: screenshotPath("mobile-partial"), fullPage: true });

  const textApi = minimalApi("o/r", 3, "Text issue");
  await installRoutes(context, {
    baseURL: baseURL!,
    api: textApi,
    override: (url) => {
      if (url.pathname !== "/search/issues") return undefined;
      if (!(url.searchParams.get("q") ?? "").includes('"#3"')) return undefined;
      return {
        path: "/search/issues",
        body: {
          total_count: 1,
          incomplete_results: false,
          items: [
            {
              number: 9,
              title: "Unlinked",
              html_url: "https://github.com/o/r/pull/9",
              repository_url: "https://api.github.com/repos/o/r",
              pull_request: {},
              body: "Mentions #3 in passing.",
            },
          ],
        },
      };
    },
  });
  await fillIssue(page, "https://github.com/o/r/issues/3");
  await expect(page.getByRole("heading", { level: 1, name: "Text issue" })).toBeVisible({
    timeout: 15_000,
  });
  await page.getByRole("button", { name: /Search pull request text/ }).tap();
  await expect(page.getByRole("heading", { name: "Found by text search, not linked" })).toBeVisible(
    {
      timeout: 15_000,
    },
  );
  await assertTargets(page, "text-only report");

  await installRoutes(context, { baseURL: baseURL!, api: loadFixture("swagger-508") });
  await fillIssue(page, "https://github.com/Carapacik/swagger_parser/issues/508");
  await expect(page.getByText(/No cross-referenced pull request was found/)).toBeVisible({
    timeout: 15_000,
  });
  await assertTargets(page, "empty report");

  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(
    page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
    ),
  ).resolves.toBe(true);
  await page.screenshot({ path: screenshotPath("mobile-desktop-after"), fullPage: true });
});
