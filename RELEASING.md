# Releasing

This is the release procedure for Issuelore. It describes what exists now. A
static production site is deployed at <https://issuelore.vercel.app>. No GitHub
release or tag has been created.

## Versioning

Issuelore uses Semantic Versioning.

- The application is `0.1.0`. The npm workspace packages stay private and are not
  published.
- Three numbers are separate: the application version (`0.1.0`), the engine
  implementation version recorded in reports (`engineVersion`, `0.1.0`) and the
  saved-report schema (`schemaVersion`, `1`). Changing the application version
  does not change the schema version; only a saved-report format change does.
- No Git tag or GitHub release exists. The first version notes are under
  `0.1.0` in the changelog, marked unreleased.
- Do not tag or publish until the owner approves the release version and notes.

## Requirements

- Node 22 or newer. CI uses Node 24. The Vercel build is configured for Node 24
  but was observed running Node 26 because `engines.node` is `>=22`; the shipped
  assets matched the Node 24 build exactly.
- pnpm 12.9.1 (the `packageManager` field).
- No environment variables, secrets or GitHub token. The app is anonymous and
  static.

## Verify before any release

```bash
pnpm install --frozen-lockfile
pnpm verify
pnpm test:coverage
```

Browser tests build the app and serve `dist/` on loopback:

```bash
$env:ISSUELORE_TEST_PORT = "4317"
$env:PORT = "4317"
pnpm test:browser
```

Port 4173 may be busy on this machine; both variables must name the same free
port. Chromium is the configured engine. Firefox and WebKit can be run with
`--browser=firefox` or `--browser=webkit` as smoke coverage only.

GitHub Actions runs `pnpm verify` plus the Chromium browser suite in the stable
required job `verify` for pull requests and pushes to `main`. It uses read-only
permissions, pinned action commits, pnpm 12.9.1 and Node 24.

## Build

```bash
pnpm build
```

Output is `packages/web/dist/`: `index.html`, one JS file, one CSS file and
`favicon.svg`. There is no server code, no API route and no environment file.

## Hosting

The build is plain static files and can be served by any static host. It is
deployed on Vercel Hobby, which is limited to personal or non-commercial use, at
<https://issuelore.vercel.app>.

The root `vercel.json` declares the workspace build
(`pnpm --filter @issuelore/web build`), the output directory
(`packages/web/dist`) and the security headers:

- `Content-Security-Policy` with the same directives as the meta policy plus
  `frame-ancestors 'none'`, and `connect-src https://api.github.com` only.
- `Referrer-Policy: no-referrer`.
- `X-Content-Type-Options: nosniff`.
- A `Permissions-Policy` with no features enabled.
- `Cross-Origin-Opener-Policy: same-origin`.

No environment variables are needed. The production HTML and assets were verified
to send these headers (Vercel also sends HSTS), and the browser tests serve the
production build with the same headers locally. Re-check the deployed headers and
the Hobby policy after any hosting change.

## Release checklist

1. The owner approves the version, release notes and tag.
2. `pnpm verify` and the browser suite pass at the release tree.
3. `dist/` is rebuilt from that tree and inspected.
4. The changelog is updated and the version decision is applied.
5. The change lands through a pull request; `main` is protected.
6. After an authorized deployment, check the production URL for the expected assets, CSP and HTTP headers.
7. Create the tag and GitHub release only after explicit authorization.
