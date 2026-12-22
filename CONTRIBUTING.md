# Contributing

Issuelore is an early project. Small, focused changes are welcome.

## Before you start

- Read the issue you want to work on, including its comments.
- Check whether a pull request already references it.
- Open an issue before a large change or a public API change.

## Development

Requires Node 22 or newer and pnpm.

```bash
pnpm install
pnpm verify
```

`pnpm verify` runs formatting, linting, strict type checking, all tests and the
production build. Pull requests must pass it.

## Rules

- Keep the engine pure: no React, DOM globals or direct `fetch`.
- Add a test for every behavior change. Tests must not call the network.
- Do not add a runtime dependency without a reason in the pull request.
- Never commit credentials, personal tokens or private repository data.
- Treat GitHub content as untrusted text.
- One concern per pull request.

## Commit messages

Use a short imperative subject, for example `Add timeline pagination guard`.
