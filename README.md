# Issuelore

Investigate the pull requests, attempts and rules around a public GitHub issue.

**Live app:** [issuelore.vercel.app](https://issuelore.vercel.app)

Paste one public GitHub issue URL and get an evidence-linked page: the pull
requests that reference it, whether they were merged, closed or are still open,
what kind of change each one makes, a condensed history, and the repository's
contribution resources.

Issuelore is an early, portfolio-first project. It is deliberately small:

- No account, token, server, database or paid service.
- Every request goes directly from your browser to `api.github.com`.
- Facts and inferences are separate. It never says an issue is fixed or safe.
- Missing evidence is reported as missing, not as proof of absence.

## What it does not do

It does not write code, open pull requests, comment on GitHub, review patches,
claim issues, predict acceptance, or read private repositories. It does not use
generative AI.

## Repository layout

```
packages/engine   Pure TypeScript analysis engine (no runtime dependencies)
packages/web      React + Vite browser surface and the GitHub transport adapter
```

The engine has no React, browser globals or direct network access. It receives an
`HttpTransport`, a clock and a budget ledger. The browser adapter is the only
place that calls `fetch`.

## Development

Requires Node 22 or newer and pnpm.

```bash
pnpm install
pnpm dev          # web app
pnpm test         # all tests, offline
pnpm verify       # format, lint, typecheck, test, build
```

Tests never call GitHub. They run against small sanitized fixtures. See
`packages/engine/README.md` for the engine contract.

## How it works

1. Paste a public issue URL or `owner/repo#123`.
2. The engine reads the issue, its timeline, and the pull requests that reference it.
3. You get lifecycle states, change types, a condensed history, contribution
   resources and a list of everything that could not be checked.

Related work is heuristic. A timeline can be capped, files can be unreadable, and
unlinked work can exist. The report says what could not be checked instead of
turning missing evidence into a negative answer. The optional text search
normally uses one search request; a cached result uses none, and retries after a
server error can use more.

Reports are kept in your browser only (the last five, under 100 KB). There is no
account, no token field and no server. GitHub's anonymous API limit of 60 requests
per hour per IP applies; the app shows what it used and what remains.

## Status

Early. The investigation workflow runs in the browser against the public GitHub
API and is deployed as a static site on Vercel Hobby at
[issuelore.vercel.app](https://issuelore.vercel.app). There is no GitHub release
or tag yet.

## Release

`pnpm build` produces a static `dist/` (`packages/web/dist`). GitHub Actions runs
the `verify` job on pull requests and `main`. See `RELEASING.md` for the
verification gate, hosting, versioning and the release process, and
`CHANGELOG.md` for what changed.

## License

MIT.
