import { expect, test } from "@playwright/test";

import {
  expectNoAxeViolations,
  fillIssue,
  installRoutes,
  loadFixture,
  screenshotPath,
  type FixtureEntry,
} from "./harness";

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

function tail(name: string): FixtureEntry[] {
  return [
    { path: `/repos/${name}/community/profile`, body: { files: {} } },
    { path: "/search/issues", body: { total_count: 0, incomplete_results: false, items: [] } },
  ];
}

function minimalApi(
  name: string,
  number: number,
  title: string,
  extra: Record<string, unknown> = {},
): FixtureEntry[] {
  return [
    { path: `/repos/${name}`, body: repoPayload(name) },
    { path: `/repos/${name}/issues/${number}`, body: issuePayload(number, title, extra) },
    { path: `/repos/${name}/issues/${number}/timeline`, body: [] },
    ...tail(name),
  ];
}

test.beforeEach(async ({ page }) => {
  // Fixtures are historical. Fix Date only; timers stay real.
  await page.clock.setFixedTime(new Date("2026-12-21T12:00:00Z"));
});

test.describe("investigation workflow in Chromium", () => {
  test("landing is useful and spends no API request", async ({ page, context, baseURL }) => {
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
    });
    await page.goto("/");
    await expect(
      page.getByRole("heading", { level: 1, name: "See what has already been tried." }),
    ).toBeVisible();
    await expect(page.getByLabel(/Public GitHub issue URL/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Investigate" })).toBeVisible();
    expect(harness.requests).toHaveLength(0);
    expect(harness.violations).toEqual([]);
    await expectNoAxeViolations(page, "landing");
    await page.screenshot({ path: screenshotPath("01-landing-desktop"), fullPage: true });
  });

  test("example fills the field without investigating", async ({ page, context, baseURL }) => {
    const harness = await installRoutes(context, { baseURL: baseURL!, api: [] });
    await page.goto("/");
    await page.getByRole("button", { name: "simolus3/drift#3912" }).click();
    await expect(page.getByLabel(/Public GitHub issue URL/)).toHaveValue("simolus3/drift#3912");
    await expect(
      page.getByText("Example filled in. Press Investigate to fetch live data."),
    ).toBeVisible();
    expect(harness.requests).toHaveLength(0);
  });

  test("the route and the stored report keep only normalized identity", async ({
    page,
    context,
    baseURL,
  }) => {
    await installRoutes(context, { baseURL: baseURL!, api: loadFixture("drift-3912") });
    await page.goto("/");
    await fillIssue(
      page,
      "https://github.com/simolus3/drift/issues/3912?secret=MARKER#MARKER-FRAGMENT",
    );
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    expect(page.url()).not.toContain("MARKER");
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("issuelore.recent.v1")))
      .not.toBeNull();
    const stored = await page.evaluate(() => localStorage.getItem("issuelore.recent.v1") ?? "");
    expect(stored).not.toContain("MARKER");
    expect(JSON.parse(stored).entries[0].report.input.original).toBe(
      "https://github.com/simolus3/drift/issues/3912",
    );
  });

  test("a query URL reloads into the same issue", async ({ page, context, baseURL }) => {
    await installRoutes(context, { baseURL: baseURL!, api: minimalApi("o/r", 1, "Query issue") });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: "Query issue" })).toBeVisible({
      timeout: 15_000,
    });
    const url = page.url();
    expect(url).toContain("issue=");
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Query issue" })).toBeVisible({
      timeout: 15_000,
    });
    expect(page.url()).toBe(url);
  });

  test("invalid input is corrected inline with no request", async ({ page, context, baseURL }) => {
    const harness = await installRoutes(context, { baseURL: baseURL!, api: [] });
    await page.goto("/");
    await fillIssue(page, "https://example.com/o/r/issues/1");
    await expect(page.getByRole("alert")).toContainText(
      "Only public github.com URLs are supported.",
    );
    expect(harness.requests).toHaveLength(0);
    await page.screenshot({ path: screenshotPath("08-invalid-input"), fullPage: true });
  });

  test("full Drift report separates lifecycle, relevance and history", async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(
      page.getByRole("heading", { level: 1, name: "sqlparser: nested SELECT with alias rejected" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();

    await expect(
      page.locator(".fact", { hasText: "Open implementations" }).locator("dd"),
    ).toHaveText("0");
    await expect(page.locator(".fact", { hasText: "Merged" }).locator("dd")).toHaveText("3");
    await expect(page.locator(".fact", { hasText: "Closed attempts" }).locator("dd")).toHaveText(
      "2",
    );
    await expect(page.locator(".fact", { hasText: "Docs" }).locator("dd")).toHaveText("1");
    await expect(page.getByRole("heading", { name: "Merged work" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "Closed attempts" })).toBeVisible();
    await expect(page.getByText("Possible partial work · needs review")).toBeVisible();
    await expect(page.getByText("Merged does not mean the issue is fixed.")).toBeVisible();

    const merged = page.locator("article", { hasText: "#3940" });
    await expect(merged.getByText("Merged", { exact: true })).toBeVisible();
    await expect(merged.getByText("Implementation", { exact: true })).toBeVisible();
    await merged.getByText(/Evidence \(/).click();
    await expect(merged.getByText("Cross-referenced in the issue timeline.")).toBeVisible();
    await expect(merged.locator("summary").first()).toBeFocused();

    expect(harness.requests.filter((request) => request.matched)).toHaveLength(
      harness.requests.length,
    );

    const links = await page.locator("a[href]").evaluateAll((anchors) =>
      anchors.map((anchor) => ({
        href: anchor.getAttribute("href") ?? "",
        rel: anchor.getAttribute("rel") ?? "",
        target: anchor.getAttribute("target") ?? "",
      })),
    );
    expect(links.length).toBeGreaterThan(10);
    for (const anchor of links) {
      const allowed =
        anchor.href.startsWith("https://github.com/") ||
        anchor.href.startsWith("https://api.github.com/") ||
        anchor.href.startsWith("#");
      expect(allowed, JSON.stringify(anchor)).toBe(true);
      if (anchor.target === "_blank") expect(anchor.rel).toContain("noopener");
    }

    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByRole("button", { name: "Copy Markdown" }).click();
      await expect(page.getByText("Copied.")).toBeVisible();
    } else {
      test.info().annotations.push({
        type: "clipboard",
        description:
          "Playwright cannot grant clipboard permissions in this engine; the denied-clipboard fallback is covered by its own test.",
      });
    }
    await expectNoAxeViolations(page, "full report");
    await page.screenshot({ path: screenshotPath("03-report-full"), fullPage: true });
    await merged.scrollIntoViewIfNeeded();
    await merged.screenshot({ path: screenshotPath("05-evidence-expanded") });
  });

  test("documentation PR with example code stays documentation", async ({
    page,
    context,
    baseURL,
  }) => {
    await installRoutes(context, { baseURL: baseURL!, api: loadFixture("fcn-1069") });
    await page.goto("/");
    await fillIssue(page, "https://github.com/Baseflow/flutter_cached_network_image/issues/1069");
    const card = page.locator("article", { hasText: "#1075" });
    await expect(card).toBeVisible({ timeout: 15_000 });
    await expect(card.getByText("Documentation", { exact: true })).toBeVisible();
    await expect(card.getByText("Implementation", { exact: true })).toHaveCount(0);
  });

  test("no related work is scoped and never called unclaimed", async ({
    page,
    context,
    baseURL,
  }) => {
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("swagger-508"),
      override: (url) => {
        if (url.pathname !== "/search/issues") return undefined;
        if (!(url.searchParams.get("q") ?? "").includes('"#508"')) return undefined;
        return {
          path: "/search/issues",
          body: { total_count: 0, incomplete_results: false, items: [] },
        };
      },
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/Carapacik/swagger_parser/issues/508");
    await expect(page.getByText(/No cross-referenced pull request was found/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/This does not prove nobody is working on it/)).toBeVisible();
    await expect(page.getByText(/unclaimed/i)).toHaveCount(0);
    await expect(page.getByText(/Text search was not run/)).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Search pull requests on GitHub/ }),
    ).toHaveAttribute("href", /^https:\/\/github\.com\/Carapacik\/swagger_parser\/pulls\?q=/);
    await expect(page.getByRole("link", { name: /CONTRIBUTING.md/ }).first()).toHaveAttribute(
      "href",
      "https://github.com/Carapacik/swagger_parser/blob/main/CONTRIBUTING.md",
    );
    const searchBefore = harness.requests.filter((request) =>
      request.url.includes("/search/issues"),
    ).length;
    await page.getByRole("button", { name: /Search pull request text/ }).click();
    await expect(
      page.getByText(/Text search ran and found no additional pull request/),
    ).toBeVisible({ timeout: 15_000 });
    expect(
      harness.requests.filter((request) => request.url.includes("/search/issues")).length,
    ).toBe(searchBefore + 1);
    await expectNoAxeViolations(page, "no results");
    await page.screenshot({ path: screenshotPath("06-no-results"), fullPage: true });
  });

  test("text search is an explicit action that lists unlinked matches separately", async ({
    page,
    context,
    baseURL,
  }) => {
    const api = minimalApi("o/r", 1, "Main issue");
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api,
      override: (url) => {
        if (url.pathname !== "/search/issues") return undefined;
        if (!(url.searchParams.get("q") ?? "").includes('"#1"')) return undefined;
        return {
          path: "/search/issues",
          body: {
            total_count: 1,
            incomplete_results: false,
            items: [
              {
                number: 9,
                title: "Unlinked work",
                html_url: "https://github.com/o/r/pull/9",
                repository_url: "https://api.github.com/repos/o/r",
                pull_request: {},
                body: "This mentions #1 and not #10.",
              },
            ],
          },
        };
      },
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: "Main issue" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/Text search was not run/)).toBeVisible();
    const searchBefore = harness.requests.filter((request) =>
      request.url.includes("/search/issues"),
    ).length;
    const coreBefore = harness.requests.filter(
      (request) => !request.url.includes("/search/issues"),
    ).length;
    await page.getByRole("button", { name: /Search pull request text/ }).click();
    await expect(
      page.getByRole("heading", { name: "Found by text search, not linked" }),
    ).toBeVisible({ timeout: 15_000 });
    await page
      .locator("article", { hasText: "#9" })
      .getByText(/Evidence \(/)
      .click();
    await expect(page.getByText(/This mentions #1 and not #10/)).toBeVisible();
    await expect(page.getByRole("heading", { name: "Merged work" })).toHaveCount(0);
    expect(
      harness.requests.filter((request) => request.url.includes("/search/issues")).length,
    ).toBe(searchBefore + 1);
    expect(
      harness.requests.filter((request) => !request.url.includes("/search/issues")).length,
    ).toBe(coreBefore);
  });

  test("pull request input is explained, not treated as an issue", async ({
    page,
    context,
    baseURL,
  }) => {
    const api: FixtureEntry[] = [
      { path: "/repos/o/r", body: repoPayload("o/r") },
      {
        path: "/repos/o/r/issues/5",
        body: issuePayload(5, "A pull request", {
          html_url: "https://github.com/o/r/pull/5",
          pull_request: { merged_at: null, html_url: "https://github.com/o/r/pull/5" },
          body: "Related to #2 and to other/repo#3",
        }),
      },
      ...minimalApi("o/r", 2, "Second issue"),
    ];
    const harness = await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/pull/5");
    await expect(page.getByText(/is a pull request, not an issue/)).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    expect(harness.requests.some((request) => request.url.includes("/issues/5/timeline"))).toBe(
      false,
    );
    await page.screenshot({ path: screenshotPath("10-pull-request-input"), fullPage: true });
    await page.getByRole("button", { name: "Investigate #2" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Second issue" })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("inaccessible issue is reported with a way forward", async ({ page, context, baseURL }) => {
    const api: FixtureEntry[] = [
      { path: "/repos/o/r", body: repoPayload("o/r") },
      { path: "/repos/o/r/issues/1", status: 404, body: { message: "Not Found" } },
    ];
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: "Issue not found" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("button", { name: "Try another issue" })).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Issue not found" })).toBeFocused();
    await expectNoAxeViolations(page, "inaccessible issue");
    await page.screenshot({ path: screenshotPath("09-inaccessible-issue"), fullPage: true });
  });

  test("zero quota stops before the next request and explains the reset", async ({
    page,
    context,
    baseURL,
  }) => {
    const api: FixtureEntry[] = [
      {
        path: "/repos/o/r",
        body: repoPayload("o/r"),
        headers: { "x-ratelimit-remaining": "0" },
      },
    ];
    const harness = await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(
      page.getByRole("heading", { level: 1, name: "The anonymous API limit is reached" }),
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.getByText(/0 of 60 remaining/)).toBeVisible();
    await expect(page.locator(".quota-list li").first()).toContainText(/resets/);
    expect(harness.requests).toHaveLength(1);
    await page.screenshot({ path: screenshotPath("07-rate-limit"), fullPage: true });
  });

  test("a slow issue does not overwrite a newer fast issue", async ({ page, context, baseURL }) => {
    const api = [
      ...minimalApi("slow/a", 1, "Slow issue A"),
      ...minimalApi("fast/b", 2, "Fast issue B"),
    ];
    await installRoutes(context, {
      baseURL: baseURL!,
      api,
      delay: (url) => (url.pathname.startsWith("/repos/slow/") ? 900 : 0),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/slow/a/issues/1");
    await page.getByLabel(/Public GitHub issue URL/).fill("https://github.com/fast/b/issues/2");
    await page.getByLabel(/Public GitHub issue URL/).press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: "Fast issue B" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText("Slow issue A")).toHaveCount(0);
  });

  test("cancelling during a slow response returns to the landing state", async ({
    page,
    context,
    baseURL,
  }) => {
    await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
      delay: (url) => (url.pathname.endsWith("/timeline") ? 1200 : 0),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(
      page.locator(".stage-label").filter({ hasText: "Read the timeline" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(
      page.getByRole("heading", { level: 1, name: "See what has already been tried." }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("H1");
  });

  test("back navigation restores the previous issue", async ({ page, context, baseURL }) => {
    const api = [...minimalApi("o/r", 1, "First issue"), ...minimalApi("o/r", 2, "Second issue")];
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: "First issue" })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByLabel(/Public GitHub issue URL/).fill("https://github.com/o/r/issues/2");
    await page.getByRole("button", { name: "Investigate", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Second issue" })).toBeVisible({
      timeout: 15_000,
    });
    await page.goBack();
    await expect(page.getByRole("heading", { level: 1, name: "First issue" })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("recent history opens a saved report without rerunning it", async ({
    page,
    context,
    baseURL,
  }) => {
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Start over" }).click();
    const before = harness.requests.length;
    await page.locator(".recent-main").click();
    await expect(page.getByText(/Saved report from/)).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible();
    expect(harness.requests.length).toBe(before);
    await page.screenshot({ path: screenshotPath("11-recent-history"), fullPage: true });
    // Refresh reruns the investigation, but the session response cache serves it:
    // zero new network requests is the correct warm-cache behaviour.
    await page.getByRole("button", { name: "Run again" }).click();
    await expect(page.getByText(/Saved report from/)).toHaveCount(0);
    expect(harness.requests.length).toBe(before);
  });

  test("unknown merge facts, truncated pagination and unavailable resources are labelled", async ({
    page,
    context,
    baseURL,
  }) => {
    const timelinePage = (first: unknown[], count: number) => [
      ...first,
      ...Array.from({ length: count }, () => ({
        event: "commented",
        created_at: "2026-01-01T00:00:00Z",
        actor: { login: "someone" },
        body: "note",
        author_association: "NONE",
      })),
    ];
    const crossReference = {
      event: "cross-referenced",
      created_at: "2026-01-01T00:00:00Z",
      source: {
        type: "issue",
        issue: {
          repository_url: "https://api.github.com/repos/o/r",
          number: 1,
          title: "Closed attempt without a merge field",
          state: "closed",
          html_url: "https://github.com/o/r/pull/1",
          pull_request: { html_url: "https://github.com/o/r/pull/1" },
          draft: false,
          closed_at: "2026-02-01T00:00:00Z",
          created_at: "2025-12-01T00:00:00Z",
          user: { login: "contributor" },
        },
      },
    };
    const api: FixtureEntry[] = [
      { path: "/repos/o/r", body: repoPayload("o/r") },
      { path: "/repos/o/r/issues/1", body: issuePayload(1, "Long-running issue") },
      {
        path: "/repos/o/r/issues/1/timeline",
        query: { page: "1" },
        body: timelinePage([crossReference], 99),
      },
      { path: "/repos/o/r/issues/1/timeline", query: { page: "2" }, body: timelinePage([], 100) },
      { path: "/repos/o/r/issues/1/timeline", query: { page: "3" }, body: timelinePage([], 100) },
      {
        path: "/repos/o/r/pulls/1",
        body: {
          number: 1,
          title: "Closed attempt without a merge field",
          state: "closed",
          closed_at: "2026-02-01T00:00:00Z",
          created_at: "2025-12-01T00:00:00Z",
          html_url: "https://github.com/o/r/pull/1",
          user: { login: "contributor" },
          draft: false,
        },
      },
      { path: "/repos/o/r/pulls/1/files", query: { page: "1" }, body: [] },
      { path: "/repos/o/r/community/profile", status: 404, body: { message: "Not Found" } },
      { path: "/search/issues", body: { total_count: 0, incomplete_results: false, items: [] } },
    ];
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: "Long-running issue" })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { level: 1 })).toBeFocused();
    await expect(page.getByText("Unknown", { exact: true })).toBeVisible();
    await expect(page.getByText(/timeline was not read completely/i)).toBeVisible();
    await expect(page.getByText(/timeline_truncated/)).toBeVisible();
    await expect(
      page.getByText(/Could not be checked: repository metadata was unavailable/).first(),
    ).toBeVisible();
    await page.screenshot({ path: screenshotPath("04-partial-report"), fullPage: true });
  });

  test("many pull requests with long unicode titles stay readable", async ({
    page,
    context,
    baseURL,
  }) => {
    const longTitle = `Ünïcode ${"very long title segment ".repeat(16)}<not-html>`;
    const crossReferences = Array.from({ length: 30 }, (_, index) => ({
      event: "cross-referenced",
      created_at: "2026-01-01T00:00:00Z",
      source: {
        type: "issue",
        issue: {
          repository_url: "https://api.github.com/repos/o/r",
          number: index + 1,
          title: `Related pull request ${index + 1}`,
          state: "open",
          html_url: `https://github.com/o/r/pull/${index + 1}`,
          pull_request: { merged_at: null, html_url: `https://github.com/o/r/pull/${index + 1}` },
          draft: false,
          closed_at: null,
          created_at: "2025-12-01T00:00:00Z",
          user: { login: "contributor" },
        },
      },
    }));
    const api: FixtureEntry[] = [
      { path: "/repos/o/r", body: repoPayload("o/r") },
      { path: "/repos/o/r/issues/1", body: issuePayload(1, longTitle) },
      {
        path: "/repos/o/r/issues/1/timeline",
        query: { page: "1" },
        body: [
          ...crossReferences,
          ...Array.from({ length: 70 }, () => ({
            event: "commented",
            created_at: "2026-01-01T00:00:00Z",
            body: "x",
            author_association: "NONE",
          })),
        ],
      },
      { path: "/repos/o/r/issues/1/timeline", query: { page: "2" }, body: [] },
      ...Array.from({ length: 8 }, (_, index) => [
        {
          path: `/repos/o/r/pulls/${index + 1}`,
          body: {
            number: index + 1,
            title: `Related pull request ${index + 1}`,
            state: "open",
            merged_at: null,
            closed_at: null,
            created_at: "2025-12-01T00:00:00Z",
            html_url: `https://github.com/o/r/pull/${index + 1}`,
            user: { login: "contributor" },
            draft: false,
          },
        },
        {
          path: `/repos/o/r/pulls/${index + 1}/files`,
          query: { page: "1" },
          body: [
            {
              filename: `lib/src/file-${index + 1}.ts`,
              status: "modified",
              additions: 1,
              deletions: 0,
              changes: 1,
            },
          ],
        },
      ]).flat(),
      { path: "/repos/o/r/community/profile", body: { files: {} } },
      { path: "/search/issues", body: { total_count: 0, incomplete_results: false, items: [] } },
    ];
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: longTitle })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.locator(".fact", { hasText: "Related PRs" }).locator("dd")).toHaveText("30");
    await expect(
      page.locator(".fact", { hasText: "Open implementations" }).locator("dd"),
    ).toHaveText("8");
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: screenshotPath("13-long-titles-many-results"), fullPage: true });
  });

  test("responsive layouts at mobile, tablet, desktop and simulated 200% zoom", async ({
    page,
    context,
    baseURL,
  }) => {
    await installRoutes(context, { baseURL: baseURL!, api: loadFixture("drift-3912") });
    await page.setViewportSize({ width: 360, height: 640 });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);

    const smallTargets = await page.evaluate(() =>
      [...document.querySelectorAll("button, summary")]
        .filter((element) => {
          const rect = element.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && (rect.width < 44 || rect.height < 44);
        })
        .map(
          (element) =>
            `${element.tagName.toLowerCase()}: ${element.textContent?.trim().slice(0, 40)}`,
        ),
    );
    expect(smallTargets).toEqual([]);
    await page.screenshot({ path: screenshotPath("14-mobile-360"), fullPage: true });

    await page.setViewportSize({ width: 768, height: 1024 });
    await page.screenshot({ path: screenshotPath("15-tablet-768"), fullPage: true });

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: screenshotPath("16-desktop-1280"), fullPage: true });

    // Simulated 200% zoom: half the CSS viewport. This is a reflow simulation,
    // not real browser zoom (Playwright cannot set browser zoom).
    await page.setViewportSize({ width: 640, height: 400 });
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
      ),
    ).toBe(true);
    await page.screenshot({ path: screenshotPath("17-zoom-200-simulated"), fullPage: false });
  });

  test("reduced motion removes the loading pulse", async ({ page, context, baseURL }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
      delay: (url) => (url.pathname.endsWith("/timeline") ? 700 : 0),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(
      page.locator(".stage-label").filter({ hasText: "Read the timeline" }),
    ).toBeVisible();
    const duration = await page
      .locator(".stage-started .stage-indicator")
      .first()
      .evaluate((element) => getComputedStyle(element).animationDuration);
    expect(parseFloat(duration)).toBeLessThan(0.001);
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("keyboard-only workflow with visible focus", async ({ page, context, baseURL }) => {
    await installRoutes(context, { baseURL: baseURL!, api: loadFixture("drift-3912") });
    await page.goto("/");
    let reachedInput = false;
    for (let index = 0; index < 12; index++) {
      await page.keyboard.press("Tab");
      if ((await page.evaluate(() => document.activeElement?.id)) === "issue-input") {
        reachedInput = true;
        break;
      }
    }
    expect(reachedInput).toBe(true);
    const outline = await page.evaluate(
      () => getComputedStyle(document.activeElement as Element).outlineStyle,
    );
    expect(outline).not.toBe("none");
    await page.keyboard.type("https://github.com/simolus3/drift/issues/3912");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });

    let reachedSummary = false;
    for (let index = 0; index < 120; index++) {
      await page.keyboard.press("Tab");
      if ((await page.evaluate(() => document.activeElement?.tagName)) === "SUMMARY") {
        reachedSummary = true;
        break;
      }
    }
    expect(reachedSummary).toBe(true);
    await page.keyboard.press("Enter");
    expect(await page.locator("details[open] summary").count()).toBeGreaterThan(0);
  });

  test("clipboard denial offers a selectable Markdown fallback", async ({
    page,
    context,
    baseURL,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error("denied")) },
      });
    });
    await installRoutes(context, { baseURL: baseURL!, api: loadFixture("drift-3912") });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    await page.getByRole("button", { name: "Copy Markdown" }).click();
    const fallback = page.locator("textarea");
    await expect(fallback).toBeVisible();
    await expect(fallback).toHaveValue(/^# Issue investigation: simolus3\/drift#3912/);
    await page.screenshot({ path: screenshotPath("12-copy-fallback"), fullPage: false });
  });

  test("corrupted storage is reported and only this app's data is cleared", async ({
    page,
    context,
    baseURL,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem("issuelore.recent.v1", "{not json");
      localStorage.setItem("unrelated-app", "keep me");
    });
    await installRoutes(context, { baseURL: baseURL!, api: [] });
    await page.goto("/");
    await expect(page.getByText(/Saved investigations were unreadable/)).toBeVisible();
    await page.getByRole("button", { name: "Clear local data" }).click();
    expect(await page.evaluate(() => localStorage.getItem("issuelore.recent.v1"))).toBeNull();
    expect(await page.evaluate(() => localStorage.getItem("unrelated-app"))).toBe("keep me");
  });

  test("the production build enforces CSP and an API request allowlist", async ({
    page,
    context,
    baseURL,
  }) => {
    const harness = await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
    });
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    page.on("pageerror", (error) => pageErrors.push(error.message));
    const response = await page.goto("/");
    const httpHeaders = response?.headers() ?? {};
    expect(httpHeaders["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(httpHeaders["content-security-policy"]).toContain("connect-src https://api.github.com");
    expect(httpHeaders["referrer-policy"]).toBe("no-referrer");
    expect(httpHeaders["x-content-type-options"]).toBe("nosniff");
    expect(httpHeaders["permissions-policy"]).toContain("camera=()");
    expect(httpHeaders["cross-origin-opener-policy"]).toBe("same-origin");

    const csp = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute("content");
    expect(csp).toContain("connect-src https://api.github.com");
    expect(csp).toContain("script-src 'self'");
    expect(await page.locator("script:not([src])").count()).toBe(0);

    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    expect(harness.violations).toEqual([]);
    expect(
      harness.requests.every((request) => request.url.startsWith("https://api.github.com/")),
    ).toBe(true);
    expect(consoleErrors.filter((message) => /Content Security Policy/i.test(message))).toEqual([]);
    expect(pageErrors).toEqual([]);
  });

  test("loading state is shown while data arrives and is announced", async ({
    page,
    context,
    baseURL,
  }) => {
    await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
      delay: (url) => (url.pathname.endsWith("/timeline") ? 800 : 0),
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(
      page.locator(".stage-label").filter({ hasText: "Read the timeline" }),
    ).toBeVisible();
    await expect(page.locator(".sr-only[role='status']")).toContainText("Read the timeline");
    await expect(page.getByRole("button", { name: "Cancel" })).toBeVisible();
    await page.screenshot({ path: screenshotPath("02-loading"), fullPage: true });
    await expect(page.getByRole("heading", { level: 1, name: /sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
  });

  test("cached reruns are labelled and do not pretend to re-verify changed upstream data", async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    const api = loadFixture("drift-3912");
    const harness = await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /parser|sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    const afterCold = harness.requests.length;
    const originalTitle = await page
      .locator("article", { hasText: "#3940" })
      .locator(".pr-title")
      .innerText();

    const upstream = api.find((entry) => entry.path === "/repos/simolus3/drift/pulls/3940");
    if (upstream?.body && typeof upstream.body === "object") {
      (upstream.body as { title?: string }).title = "CHANGED UPSTREAM TITLE";
    }

    await page.getByRole("button", { name: "Run again" }).click();
    await expect(page.getByText(/no GitHub request was made/i)).toBeVisible();
    expect(harness.requests.length).toBe(afterCold);
    await expect(page.locator("article", { hasText: "#3940" }).locator(".pr-title")).toHaveText(
      originalTitle,
    );
    await expect(page.getByText(/not re-verified/i)).toBeVisible();

    await page.getByRole("button", { name: "Start over" }).click();
    await page.locator(".recent-main").first().click();
    await expect(page.getByText(/Saved report from/)).toBeVisible();
    if (browserName === "chromium") {
      await context.grantPermissions(["clipboard-read", "clipboard-write"]);
      await page.getByRole("button", { name: "Copy Markdown" }).click();
      const markdown = await page.evaluate(() => navigator.clipboard.readText());
      expect(markdown).toContain("Report generated:");
      expect(markdown).toContain("Data source: cache");
      expect(markdown).not.toContain("Observed:");
    } else {
      test.info().annotations.push({
        type: "clipboard",
        description:
          "Playwright cannot grant clipboard permissions in this engine; the saved-report Markdown path is covered in Chromium and by component tests.",
      });
    }
  });

  test("a retried request does not label a complete report as partial", async ({
    page,
    context,
    baseURL,
  }) => {
    let repoCalls = 0;
    await installRoutes(context, {
      baseURL: baseURL!,
      api: loadFixture("drift-3912"),
      override: (url) => {
        if (url.pathname === "/repos/simolus3/drift") {
          repoCalls++;
          if (repoCalls === 1) {
            return { path: "/repos/simolus3/drift", status: 500, body: { message: "temporary" } };
          }
        }
        return undefined;
      },
    });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /parser|sqlparser/ })).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.getByText(/1 request attempt failed/i)).toBeVisible();
    await expect(page.getByText(/report is partial/i)).toHaveCount(0);
    await expect(page.locator(".chip-partial")).toHaveCount(0);
  });

  test("freshness labels distinguish cold, warm, mixed and saved reports", async ({
    page,
    context,
    baseURL,
  }) => {
    const api = loadFixture("drift-3912");
    api.unshift(
      { path: "/repos/simolus3/drift/issues/3913", body: issuePayload(3913, "Another issue") },
      { path: "/repos/simolus3/drift/issues/3913/timeline", query: { page: "1" }, body: [] },
    );
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");

    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /parser|sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });
    await expect(page.getByText(/GitHub request\(s\) were made by this analysis/i)).toBeVisible();
    await page.screenshot({ path: screenshotPath("freshness-cold"), fullPage: true });

    await page.getByRole("button", { name: "Run again" }).click();
    await expect(page.getByText(/No GitHub request was made/i)).toBeVisible();
    await page.locator(".provenance").screenshot({ path: screenshotPath("freshness-warm") });

    await page
      .getByLabel(/Public GitHub issue URL/)
      .fill("https://github.com/simolus3/drift/issues/3913");
    await page.getByRole("button", { name: "Investigate", exact: true }).click();
    await expect(page.getByText(/Not every section was re-checked/i)).toBeVisible();
    await page.setViewportSize({ width: 360, height: 640 });
    await page.screenshot({ path: screenshotPath("freshness-mixed-360"), fullPage: true });

    await page.getByRole("button", { name: "Start over" }).click();
    await page.locator(".recent-main").first().click();
    await expect(page.getByText(/Saved report from/)).toBeVisible();
    await page.locator(".provenance").screenshot({ path: screenshotPath("freshness-saved") });
  });

  test("recent history keeps a legacy saved entry after a later investigation and reload", async ({
    page,
    context,
    baseURL,
  }) => {
    const api = [...loadFixture("drift-3912"), ...loadFixture("fcn-1069")];
    await installRoutes(context, { baseURL: baseURL!, api });
    await page.goto("/");
    await fillIssue(page, "https://github.com/simolus3/drift/issues/3912");
    await expect(page.getByRole("heading", { level: 1, name: /parser|sqlparser/ })).toBeVisible({
      timeout: 15_000,
    });

    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("issuelore.recent.v1")))
      .not.toBeNull();
    await page.evaluate(() => {
      const payload = JSON.parse(localStorage.getItem("issuelore.recent.v1") ?? "{}");
      const report = payload.entries[0].report;
      delete report.dataOrigin;
      delete report.requests.successful;
      delete report.requests.notModified;
      delete report.requests.failed;
      delete report.requests.lastResponseAt;
      localStorage.setItem("issuelore.recent.v1", JSON.stringify(payload));
    });

    await page
      .getByLabel(/Public GitHub issue URL/)
      .fill("https://github.com/Baseflow/flutter_cached_network_image/issues/1069");
    await page.getByRole("button", { name: "Investigate", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: /memCacheWidth/ })).toBeVisible({
      timeout: 15_000,
    });

    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (JSON.parse(localStorage.getItem("issuelore.recent.v1") ?? "{}").entries ?? []).length,
        ),
      )
      .toBe(2);

    await page.goto("/");
    await page.reload();
    await expect(page.locator(".recent-main")).toHaveCount(2);
  });

  test("hostile-looking upstream text stays inert in the browser", async ({
    page,
    context,
    baseURL,
  }) => {
    const hostile = '<img src=x onerror="window.__xss=1"> and <script>window.__xss=2</script>';
    await installRoutes(context, { baseURL: baseURL!, api: minimalApi("o/r", 1, hostile) });
    await page.goto("/");
    await fillIssue(page, "https://github.com/o/r/issues/1");
    await expect(page.getByRole("heading", { level: 1, name: hostile })).toBeVisible({
      timeout: 15_000,
    });
    expect(
      await page.evaluate(() => (window as unknown as { __xss?: number }).__xss),
    ).toBeUndefined();
    expect(await page.locator("img").count()).toBe(0);
    expect(await page.locator("script:not([src])").count()).toBe(0);
  });
});
