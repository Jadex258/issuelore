# Security policy

## Reporting

Do not open a public issue for a vulnerability. Use GitHub's private
vulnerability reporting from this repository's Security tab. No email address is
published. If private reporting is unavailable, contact the maintainer through
their GitHub profile without posting details publicly.

Include the affected version or commit, a reproduction, and the impact.

## Scope

Issuelore runs entirely in the browser and holds no server-side data. The most
relevant classes are:

- Cross-site scripting through untrusted issue, comment or pull request text.
- Request forgery or redirects to non-GitHub origins.
- Leakage of credentials (the app never collects any).
- Supply-chain issues in dependencies.

## What the app never does

- It never asks for a GitHub token or password.
- It never sends requests anywhere except `https://api.github.com`.
- It never renders untrusted HTML.
- It never executes code from an investigated repository.

## Supported versions

The current state of the default branch. No release has been tagged.
