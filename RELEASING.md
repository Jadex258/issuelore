# Releasing

This is the local release procedure for Issuelore. It describes what exists now.
No hosted release has been made.

## Versioning

Issuelore uses Semantic Versioning.

- The application is `0.1.0`. The npm workspace packages stay private and are not
  published.
- Three numbers are separate: the application version (`0.1.0`), the engine
  implementation version recorded in reports (`engineVersion`, `0.1.0`) and the
  saved-report schema (`schemaVersion`, `1`). Changing the application version
  does not change the schema version; only a saved-report format change does.
- No Git tag or GitHub release exists. The changelog entry stays under
  `Unreleased` until one is created.
- Do not tag or publish until the owner approves the release version and notes.

## Requirements

- Node 22 or newer.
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

## Build

```bash
pnpm build
```

Output is `packages/web/dist/`: `index.html`, one JS file, one CSS file and
`favicon.svg`. There is no server code, no API route and no environment file.

## Hosting

The build is plain static files and can be served by any static host. The planned
host is Vercel Hobby, which is limited to personal or non-commercial use.

The root `vercel.json` declares the workspace build
(`pnpm --filter @issuelore/web build`), the output directory
(`packages/web/dist`) and the security headers:

- `Content-Security-Policy` with the same directives as the meta policy plus
  `frame-ancestors 'none'`, and `connect-src https://api.github.com` only.
- `Referrer-Policy: no-referrer`.
- `X-Content-Type-Options: nosniff`.
- A `Permissions-Policy` with no features enabled.
- `Cross-Origin-Opener-Policy: same-origin`.

No environment variables are needed. The browser tests serve the production
build with the same headers from `vercel.json`, so the configuration is checked
locally. The deployed headers, the Hobby policy and actual Vercel behavior can
only be verified after an authorized deployment.

## Release checklist

1. Owner decisions are recorded (public identity, reporting contact, version,
   license).
2. `pnpm verify` and the browser suite pass at the release tree.
3. `dist/` is rebuilt from that tree and inspected.
4. The changelog is updated and the version decision is applied.
5. A tag and release notes are created only after explicit authorization.
6. The deployed URL is checked for the CSP and the HTTP headers.

No CI workflow exists yet; the checks above are run locally.
