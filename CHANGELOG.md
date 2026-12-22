# Changelog

Notable changes are recorded here. The format follows Keep a Changelog and the
project uses Semantic Versioning. No version has been released.

## [0.1.0] - Unreleased

The first version notes. No tag or GitHub release exists yet.

### Added

- Investigate a public GitHub issue from its URL or `owner/repository#number`
  form, with strict URL validation and no token.
- Evidence-linked report: lifecycle and change type shown separately, grouped
  related pull requests, condensed history, contribution resources and
  repository activity.
- Explicit uncertainty: scoped empty states, missing data separated from proof
  of absence, partial work marked for human review, and no claim that an issue is
  fixed or unclaimed.
- Partial results with per-item limitations when the timeline is capped, files
  are unavailable, a request fails or the rate limit is reached.
- Anonymous request budget display, cancellation, stale-result isolation and a
  session cache that makes a repeated investigation cost zero requests.
- Local recent history: five reports, 100 KiB, validated on load, with an
  explicit clear action.
- Markdown copy with a selectable fallback when the clipboard is denied.
- Optional text search for unlinked pull request mentions, as a separate user
  action that never re-runs the issue requests. A normal run uses one search
  request, a cached result uses none, and retries can use more.
- Static production build with a meta Content-Security-Policy.

### Changed

- Legacy saved reports keep unknown outcome counts as unknown, never zero.
- Text-search matches are listed separately from timeline-linked pull requests,
  with a quoted excerpt of the real source text.
- A pull request input offers an explicit action for a same-repository issue
  mentioned in its body.

### Fixed

- Unsafe or evidence-less related items are omitted with an explicit reason
  instead of being shown with substituted evidence.
- Changed-file failures now say "files unavailable" and keep the pull request's
  lifecycle.
- A zero-quota stop keeps the resource, remaining, limit and reset visible.
- The report heading receives focus once per investigation without stealing it
  on rerender.
