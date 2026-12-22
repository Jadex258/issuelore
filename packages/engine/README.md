# @issuelore/engine

The pure TypeScript investigation engine behind Issuelore.

## Constraints

- Zero runtime dependencies.
- No React, DOM, `window`, `document`, `localStorage` or `fetch`.
- Network access is injected as an `HttpTransport`.
- Time is injected as a `Clock`.
- Request accounting is injected as a `BudgetLedger`.
- Deterministic: the same fixtures and clock produce byte-identical output.

## Usage

```ts
import {
  BudgetLedger,
  MemoryResponseCache,
  RestGithubClient,
  investigateIssue,
  renderMarkdown,
} from "@issuelore/engine";

const ledger = new BudgetLedger();
const client = new RestGithubClient({
  transport, // your HttpTransport
  cache: new MemoryResponseCache(),
  ledger,
  clock: { now: () => new Date() },
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
});

const report = await investigateIssue("https://github.com/owner/repo/issues/123", {
  client,
  ledger,
  clock: { now: () => new Date() },
  investigationId: "local-1",
});

console.log(renderMarkdown(report));
```

## Main pieces

| Module                     | Responsibility                                                  |
| -------------------------- | --------------------------------------------------------------- |
| `url/parse-issue-input`    | Strict GitHub issue URL parsing and normalization               |
| `github/endpoints`         | Documented API paths on `https://api.github.com` only           |
| `github/guards`            | Runtime validation of untrusted API payloads                    |
| `github/rest-client`       | Requests, caching, ETag revalidation, retries, errors           |
| `github/rate-limit`        | Quota headers and per-investigation request accounting          |
| `github/pagination`        | Page-number pagination without the browser-hidden `Link` header |
| `investigate/orchestrator` | Staged investigation with partial results                       |
| `classify/*`               | Lifecycle, relevance, relationship and partial-work signals     |
| `report/*`                 | Deterministic report assembly and bounded Markdown export       |

## Tests

```bash
pnpm test
pnpm test:coverage
pnpm typecheck
```

All tests are offline. A fixture transport fails on any unexpected request. The
browser compatibility of `api.github.com` was verified separately with a real
Chromium browser before this package was built.

## Rate limits

Anonymous GitHub REST access is 60 requests per hour per IP; search is 10 per
minute. A capped investigation uses at most 24 core requests plus one search.
The engine never uses credentials, never retries blindly and never promises
complete coverage when a read was truncated.
