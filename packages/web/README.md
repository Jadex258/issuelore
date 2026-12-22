# @issuelore/web

The static browser surface for Issuelore: React, Vite, no server.

## Commands

```bash
pnpm dev
pnpm build
pnpm preview
pnpm test
pnpm test:coverage
pnpm test:browser   # builds, serves dist on a loopback port, runs Playwright
pnpm typecheck
```

Playwright uses Chromium. If port 4173 is busy, set
`ISSUELORE_TEST_PORT=4317` and `PORT=4317` for the same run.

## Transport

`src/adapters/browser-transport.ts` is the only place that calls `fetch`. It:

- accepts `https://api.github.com` paths only,
- omits credentials,
- strips `Authorization`, `Cookie` and `Proxy-Authorization`,
- validates the final URL after redirects,
- applies a request timeout.

The engine receives this transport as an injected dependency.

## Security notes

The production build injects a Content-Security-Policy meta tag: same-origin
scripts and styles, `connect-src https://api.github.com`, no objects, no forms.
`frame-ancestors`, `Referrer-Policy`, `X-Content-Type-Options`,
`Permissions-Policy` and `Cross-Origin-Opener-Policy` cannot be set from a meta
tag. The deployment must add them as HTTP headers.

## Status

The investigation workflow, report, error states and local recent history are
implemented. Deployment and a hosted release are not configured.
