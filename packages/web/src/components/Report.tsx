import {
  renderMarkdown,
  safeExternalUrl,
  type ContributionResources,
  type InvestigationReport,
  type RelatedPullRequest,
  type ResourceLink,
  type ResourceStatus,
} from "@issuelore/engine";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import {
  formatDate,
  formatDateTime,
  lifecycleLabel,
  plural,
  relevanceLabel,
  shortNumber,
} from "../lib/format";

function SourceLink({ url, children }: { url: string | null; children: ReactNode }) {
  const safe = safeExternalUrl(url);
  if (!safe) return <span>{children}</span>;
  return (
    <a href={safe} target="_blank" rel="noopener noreferrer" className="source-link">
      {children}
      <span className="external-mark" aria-hidden="true">
        ↗
      </span>
    </a>
  );
}

function isOpenImplementation(pr: RelatedPullRequest): boolean {
  return (
    (pr.lifecycle === "open" || pr.lifecycle === "draft") &&
    (pr.relevance === "implementation" || pr.relevance === "mixed")
  );
}

export function IssueHeader({ report }: { report: InvestigationReport }) {
  const issue = report.issue;
  return (
    <header className="issue-header">
      <p className="breadcrumb">
        <SourceLink url={report.repository.htmlUrl}>{report.repository.fullName}</SourceLink>
        <span aria-hidden="true"> · </span>
        <span>#{issue.ref.number}</span>
        <span aria-hidden="true"> · </span>
        <span className="mono-muted">issue</span>
        {report.status === "partial" ? <span className="chip chip-partial">Partial</span> : null}
      </p>
      <h1 className="issue-title" tabIndex={-1}>
        {issue.title}
      </h1>
      <div className="issue-meta">
        <span className={`chip chip-lifecycle chip-${issue.state}`}>
          {issue.state === "open" ? "Open" : "Closed"}
        </span>
        {issue.stateReason ? <span className="meta-text">{issue.stateReason}</span> : null}
        {issue.labels.map((label) => (
          <span className="chip chip-label" key={label}>
            {label}
          </span>
        ))}
        <span className="meta-text">opened {formatDate(issue.createdAt)}</span>
        <span className="meta-text">updated {formatDate(issue.updatedAt)}</span>
        {issue.comments > 0 ? (
          <span className="meta-text">{plural(issue.comments, "comment")}</span>
        ) : null}
        {issue.locked ? <span className="meta-text">locked</span> : null}
        <SourceLink url={issue.htmlUrl}>Open on GitHub</SourceLink>
      </div>
    </header>
  );
}

export function SummaryFacts({ report }: { report: InvestigationReport }) {
  const related = report.relatedPullRequests;
  const openImplementations = related.filter(isOpenImplementation).length;
  const merged = related.filter((pr) => pr.lifecycle === "merged").length;
  const closed = related.filter((pr) => pr.lifecycle === "closed_unmerged").length;
  const docs = related.filter((pr) => pr.relevance === "documentation").length;
  const textual = related.filter((pr) => pr.relationship === "textual").length;
  const core = report.rateLimit.find((snapshot) => snapshot.resource === "core");
  const search = report.rateLimit.find((snapshot) => snapshot.resource === "search");
  const quota = (snapshot: typeof core) =>
    snapshot
      ? `${snapshot.remaining ?? "unknown"}/${snapshot.limit ?? "unknown"}${snapshot.resetAt ? ` · resets ${formatDateTime(snapshot.resetAt)}` : " · reset unknown"}`
      : "unknown";
  const facts: [string, string][] = [
    ["Related PRs", String(related.length - textual)],
    ["Text matches", String(textual)],
    ["Open implementations", String(openImplementations)],
    ["Merged", String(merged)],
    ["Closed attempts", String(closed)],
    ["Docs", String(docs)],
    ["Requests", `${report.requests.core} core · ${report.requests.search} search`],
    ["Quota left", quota(core)],
    ...(search ? ([["Search quota", quota(search)]] as [string, string][]) : []),
  ];
  return (
    <>
      <dl className="facts" aria-label="Investigation summary">
        {facts.map(([label, value]) => (
          <div className="fact" key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <p className="facts-note">
        Lifecycle and change type are counted separately and can overlap: a merged documentation
        pull request appears in both Merged and Docs. Counts come from the readable timeline, not
        from all of GitHub.
      </p>
    </>
  );
}

function ProvenanceNotice({
  report,
  cachedAt,
}: {
  report: InvestigationReport;
  cachedAt: string | null;
}) {
  const requests = report.requests;
  const originText: Record<InvestigationReport["dataOrigin"], string> = {
    cache:
      "No GitHub request was made by this analysis. The data comes from this session's cache and was not re-verified with GitHub.",
    mixed: `${requests.total} GitHub request(s) were made by this analysis, and some sections came from this session's cache. Not every section was re-checked.`,
    network: `${requests.total} GitHub request(s) were made by this analysis (${requests.core} core, ${requests.search} search).`,
    unknown: "The data source of this report is unknown. Treat it as unverified.",
  };
  return (
    <div
      className={`provenance provenance-${report.dataOrigin}`}
      role="note"
      aria-label="Data freshness"
    >
      <p>
        <strong>Data:</strong> {originText[report.dataOrigin]}
      </p>
      <p>
        {requests.lastResponseAt
          ? `Last GitHub response: ${formatDateTime(requests.lastResponseAt)}.`
          : "Last GitHub response time is unavailable in this report."}
      </p>
      {requests.notModified !== null && requests.notModified > 0 ? (
        <p>
          {requests.notModified} {requests.notModified === 1 ? "response was" : "responses were"}{" "}
          revalidated with GitHub (304). Their bodies were reused, not fetched again.
        </p>
      ) : null}
      {requests.failed === null ? (
        <p>Failed-attempt count is unavailable for this saved report; it was not recorded.</p>
      ) : requests.failed > 0 ? (
        <p>
          {requests.failed} request {requests.failed === 1 ? "attempt" : "attempts"} failed during
          the run.
        </p>
      ) : null}
      {report.status === "partial" ? (
        <p>The report is partial: some data could not be read.</p>
      ) : (
        <p>The final report status is complete.</p>
      )}
      {cachedAt ? (
        <p>
          Saved report from {formatDateTime(cachedAt)}. It is not live, and opening it does not
          contact GitHub.
        </p>
      ) : null}
      <p className="muted">
        Run again reuses cached GitHub responses when available. It does not guarantee fresh data.
      </p>
    </div>
  );
}

function PartialCallout({ report }: { report: InvestigationReport }) {
  if (report.partialSignals.length === 0) return null;
  return (
    <div className="callout callout-caution" role="note">
      <p className="callout-title">Possible partial work · needs review</p>
      {report.partialSignals.map((signal) => (
        <p key={signal.kind}>{signal.message}</p>
      ))}
    </div>
  );
}

type Group = { id: string; title: string; note: string; items: RelatedPullRequest[] };

export function groupRelated(related: RelatedPullRequest[]): Group[] {
  const groups: Group[] = [
    {
      id: "open",
      title: "Open implementations",
      note: "Open or draft pull requests that change source code. Drafts are included because work may already exist, but a draft is not ready to merge.",
      items: [],
    },
    {
      id: "merged",
      title: "Merged work",
      note: "Merged pull requests of any change type. A merge does not mean the issue is fixed.",
      items: [],
    },
    {
      id: "closed",
      title: "Closed attempts",
      note: "Closed without merging. Evidence of earlier work, not active work.",
      items: [],
    },
    {
      id: "docs",
      title: "Documentation and meta",
      note: "Documentation, tests or repository metadata only. These are not implementation work.",
      items: [],
    },
    {
      id: "uncertain",
      title: "Uncertain",
      note: "Relevance could not be established from readable files.",
      items: [],
    },
    {
      id: "textual",
      title: "Found by text search, not linked",
      note: "Search found a mention, not a timeline link. Lifecycle and relevance are not verified.",
      items: [],
    },
  ];
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const pr of related) {
    if (pr.relationship === "textual") byId.get("textual")?.items.push(pr);
    else if (isOpenImplementation(pr)) byId.get("open")?.items.push(pr);
    else if (pr.lifecycle === "merged") byId.get("merged")?.items.push(pr);
    else if (pr.lifecycle === "closed_unmerged") byId.get("closed")?.items.push(pr);
    else if (
      pr.relevance === "documentation" ||
      pr.relevance === "meta" ||
      pr.relevance === "test_only"
    )
      byId.get("docs")?.items.push(pr);
    else byId.get("uncertain")?.items.push(pr);
  }
  return groups.filter((group) => group.items.length > 0);
}

function PrRow({ pr }: { pr: RelatedPullRequest }) {
  return (
    <article className={`pr-row pr-${pr.lifecycle}`}>
      <div className="pr-head">
        <span className="pr-number">#{pr.number}</span>
        <h3 className="pr-title">
          <SourceLink url={pr.url}>{pr.title}</SourceLink>
        </h3>
      </div>
      <div className="pr-chips">
        <span className={`chip chip-lifecycle chip-${pr.lifecycle}`}>
          {lifecycleLabel(pr.lifecycle)}
        </span>
        <span className={`chip chip-relevance chip-${pr.relevance}`}>
          {relevanceLabel(pr.relevance)}
        </span>
        <span className="chip chip-quiet">
          {pr.relationship === "textual" ? "Textual match" : "Linked"}
        </span>
        {pr.confidence === "uncertain" ? (
          <span className="chip chip-quiet">Needs review</span>
        ) : null}
      </div>
      <p className="pr-meta">
        <span>{pr.author ?? "unknown author"}</span>
        <span>opened {formatDate(pr.createdAt)}</span>
        {pr.mergedAt ? <span>merged {formatDate(pr.mergedAt)}</span> : null}
        {!pr.mergedAt && pr.closedAt ? <span>closed {formatDate(pr.closedAt)}</span> : null}
        {pr.files ? (
          <span>
            {plural(pr.files.total, "file")}: {pr.files.source} source, {pr.files.docs} docs,{" "}
            {pr.files.tests} test
          </span>
        ) : (
          <span>files not read</span>
        )}
        {pr.filesTruncated ? <span className="warn-text">file list truncated</span> : null}
      </p>
      <p className="pr-reason">{pr.relevanceReason}</p>
      {pr.evidence.length > 0 ? (
        <details className="evidence">
          <summary>Evidence ({pr.evidence.length})</summary>
          <ul>
            {pr.evidence.map((evidence, index) => (
              <li key={`${evidence.claim}-${index}`}>
                <span className="evidence-tier">{evidence.tier}</span>
                <span>{evidence.claim}</span>
                {evidence.refs.map((ref, refIndex) => (
                  <SourceLink key={refIndex} url={ref.url}>
                    {ref.quote ? `“${ref.quote}”` : "source"}
                  </SourceLink>
                ))}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

const GROUP_PREVIEW = 6;

function PrGroup({ group }: { group: Group }) {
  const [expanded, setExpanded] = useState(false);
  const collapsible = group.items.length > GROUP_PREVIEW;
  const visible = collapsible && !expanded ? group.items.slice(0, GROUP_PREVIEW) : group.items;

  return (
    <section className="pr-group" aria-labelledby={`group-${group.id}`}>
      <div className="group-head">
        <h3 id={`group-${group.id}`}>{group.title}</h3>
        <span className="section-count">{group.items.length}</span>
      </div>
      <p className="group-note">{group.note}</p>
      {visible.map((pr) => (
        <PrRow pr={pr} key={pr.identity} />
      ))}
      {collapsible ? (
        <button
          type="button"
          className="quiet-button group-toggle"
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? "Show fewer" : `Show ${group.items.length - GROUP_PREVIEW} more`}
        </button>
      ) : null}
    </section>
  );
}

function textSearchLine(report: InvestigationReport): string {
  const { status, matches } = report.scope.textSearch ?? {
    status: "not_recorded" as const,
    matches: 0,
  };
  switch (status) {
    case "not_recorded":
      return "The text-search state was not recorded in this saved report.";
    case "not_requested":
      return "Text search was not run. It is optional: a normal run uses one search request, a cached result uses no request, and retries can use more.";
    case "not_eligible":
      return "Text search was not run: the timeline was not complete, or related work was already listed.";
    case "no_hits":
      return "Text search ran and found no additional pull request to list separately.";
    case "matches":
      return `Text search found ${matches} pull request(s) to list separately. They are not linked from the timeline.`;
    case "unavailable":
      return "Text search was unavailable in this run.";
  }
}

function RelatedSection({
  report,
  onSearchText,
  searching,
}: {
  report: InvestigationReport;
  onSearchText?: (() => void) | undefined;
  searching?: boolean | undefined;
}) {
  const linked = report.relatedPullRequests.filter((pr) => pr.relationship === "linked");
  const groups = groupRelated(report.relatedPullRequests);
  const complete = report.scope.timelineComplete;
  const textSearch = report.scope.textSearch ?? { status: "not_recorded" as const, matches: 0 };
  const canSearch =
    Boolean(onSearchText) &&
    complete &&
    linked.length === 0 &&
    textSearch.status === "not_requested";
  const searchUrl = `https://github.com/${report.issue.ref.owner}/${report.issue.ref.repo}/pulls?q=${encodeURIComponent(`is:pr #${report.issue.ref.number}`)}`;
  const contributing = report.resources.contributing;
  const contributingStatus = report.resources.status.contributing;
  return (
    <section className="section" aria-labelledby="related-title">
      <div className="section-head">
        <h2 id="related-title">Related pull requests</h2>
        <span className="section-count">{linked.length}</span>
      </div>
      {linked.length === 0 ? (
        <div className="empty-block">
          <p>
            {complete
              ? `No cross-referenced pull request was found in the ${report.scope.timelineEventsRead} timeline events that were read.`
              : `No related pull request is shown, but only ${report.scope.timelineEventsRead} timeline events could be read. This is missing evidence, not proof of absence.`}
          </p>
          <p className="muted">{textSearchLine(report)}</p>
          {canSearch ? (
            <>
              <button
                type="button"
                className="quiet-button"
                onClick={onSearchText}
                disabled={searching}
              >
                {searching ? "Searching pull request text…" : "Search pull request text"}
              </button>
              <p className="muted">
                A normal run makes one search request; a cached result uses no request, and retries
                can use more. The request counts show what was actually used. No core requests are
                used.
              </p>
            </>
          ) : null}
          <p>
            <SourceLink url={searchUrl}>Search pull requests on GitHub</SourceLink>
          </p>
          <p>
            {contributing ? (
              <>
                CONTRIBUTING: <SourceLink url={contributing.url}>{contributing.path}</SourceLink>
              </>
            ) : contributingStatus === "unavailable" ? (
              "CONTRIBUTING could not be checked: repository metadata was unavailable."
            ) : (
              "The community profile did not list CONTRIBUTING. Package-specific instructions may exist elsewhere."
            )}
          </p>
          <p className="muted">
            This does not prove nobody is working on it. Unlinked work can exist in forks or without
            a cross-reference.
          </p>
        </div>
      ) : (
        <>
          {!complete ? (
            <p className="inline-warning">
              The timeline was not read completely. This list may be missing related work.
            </p>
          ) : null}
          <p className="section-note">
            Merged does not mean the issue is fixed. Neither open nor merged proves ownership of the
            issue.
          </p>
        </>
      )}
      {groups.map((group) => (
        <PrGroup group={group} key={group.id} />
      ))}
    </section>
  );
}

function HistorySection({ report }: { report: InvestigationReport }) {
  const [expanded, setExpanded] = useState(false);
  const entries = report.history;
  const visible = expanded ? entries : entries.slice(0, 12);
  return (
    <section className="section" aria-labelledby="history-title">
      <div className="section-head">
        <h2 id="history-title">History</h2>
        <span className="section-count">{entries.length}</span>
      </div>
      {entries.length === 0 ? (
        <p className="muted">No condensed history was extracted. The full record is on GitHub.</p>
      ) : (
        <>
          <ol className="history-list">
            {visible.map((entry, index) => (
              <li className={`history-row history-${entry.kind}`} key={`${entry.at}-${index}`}>
                <time className="history-date" dateTime={entry.at}>
                  {formatDate(entry.at)}
                </time>
                <div className="history-body">
                  <p>{entry.summary}</p>
                  {entry.actor ? <p className="history-actor">by {entry.actor}</p> : null}
                  {entry.quote ? (
                    <blockquote className="history-quote">{entry.quote}</blockquote>
                  ) : null}
                  {entry.url ? (
                    <p className="history-source">
                      <SourceLink url={entry.url}>source</SourceLink>
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
          {entries.length > 12 ? (
            <button
              type="button"
              className="quiet-button"
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Show fewer" : `Show all ${entries.length}`}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

function ResourceItem({
  label,
  item,
  status,
}: {
  label: string;
  item: ResourceLink | null;
  status: ResourceStatus;
}) {
  if (status === "unavailable") {
    return (
      <div className="resource">
        <dt>{label}</dt>
        <dd>
          Could not be checked: repository metadata was unavailable.
          {item ? (
            <>
              {" "}
              Known link: <SourceLink url={item.url}>{item.path}</SourceLink>
            </>
          ) : null}
        </dd>
      </div>
    );
  }
  if (status === "not_found") {
    return (
      <div className="resource">
        <dt>{label}</dt>
        <dd>
          The repository&apos;s community profile did not list this resource. Package-specific
          instructions may exist elsewhere (for example inside a package directory). This was not a
          search of the whole default branch.
        </dd>
      </div>
    );
  }
  if (!item) {
    return (
      <div className="resource">
        <dt>{label}</dt>
        <dd>Reported as present, but no link was readable.</dd>
      </div>
    );
  }
  return (
    <div className="resource">
      <dt>{label}</dt>
      <dd>
        <SourceLink url={item.url}>{item.path}</SourceLink>
        {item.excerpt ? <p className="resource-excerpt">{item.excerpt}</p> : null}
      </dd>
    </div>
  );
}

function ResourcesSection({ report }: { report: InvestigationReport }) {
  const resources: ContributionResources = report.resources;
  const activity = report.activity;
  return (
    <section className="section" aria-labelledby="resources-title">
      <div className="section-head">
        <h2 id="resources-title">Contribution resources</h2>
      </div>
      <dl className="resource-list">
        <ResourceItem
          label="CONTRIBUTING"
          item={resources.contributing}
          status={resources.status.contributing}
        />
        <ResourceItem
          label="Pull request template"
          item={resources.pullRequestTemplate}
          status={resources.status.pullRequestTemplate}
        />
      </dl>
      {resources.documentedCommands.length > 0 ? (
        <div className="commands">
          <h3>Documented commands</h3>
          <p className="group-note">Quoted from CONTRIBUTING. Not interpreted.</p>
          <ul>
            {resources.documentedCommands.map((command) => (
              <li key={command.excerpt}>
                <code>{command.excerpt}</code> <SourceLink url={command.url}>source</SourceLink>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="activity">
        <h3>Repository activity</h3>
        <p>
          {activity?.mergedPullRequestsLast90Days !== null &&
          activity?.mergedPullRequestsLast90Days !== undefined
            ? `${activity.mergedPullRequestsLast90Days} merged pull requests since ${activity.windowStart}${activity.incomplete ? " (search incomplete)" : ""}.`
            : `Merged pull request activity unavailable${activity?.unavailableReason ? ` (${activity.unavailableReason})` : ""}.`}
        </p>
        <p className="muted">
          {shortNumber(report.repository.stars)} stars · {shortNumber(report.repository.openIssues)}{" "}
          open issues · {report.repository.archived ? "archived · " : ""}last push{" "}
          {formatDate(report.repository.pushedAt)}
        </p>
      </div>
    </section>
  );
}

function LimitationsSection({ report }: { report: InvestigationReport }) {
  return (
    <section className="section" aria-labelledby="limitations-title">
      <div className="section-head">
        <h2 id="limitations-title">What could not be checked</h2>
      </div>
      {report.limitations.length === 0 ? (
        <p className="muted">No read limitations were observed for this investigation.</p>
      ) : (
        <ul className="limitation-list">
          {report.limitations.map((limitation) => (
            <li key={`${limitation.code}-${limitation.scope}`}>
              <span className="mono-muted">{limitation.code}</span> {limitation.message}
              <span className="limitation-scope"> ({limitation.scope})</span>
            </li>
          ))}
        </ul>
      )}
      <div className="scope-block">
        <h3>Discovery scope</h3>
        <p>
          {report.scope.timelineEventsRead} timeline events over {report.scope.timelinePagesRead}{" "}
          {report.scope.timelinePagesRead === 1 ? "page" : "pages"};{" "}
          {report.scope.enrichedPullRequests} of {report.scope.enrichmentLimit} pull requests
          expanded.
        </p>
        <ul>
          {report.scope.unsearchedWork.map((item) => (
            <li key={item}>Not searched: {item}.</li>
          ))}
        </ul>
      </div>
      <p className="section-note">{report.disclosure.missingDoesNotProveAbsence}</p>
      <p className="section-note">{report.disclosure.closedDoesNotProveFix}</p>
      <p className="muted analysis-time">
        Analysed {formatDateTime(report.analysisTimestamp)} · engine {report.engineVersion} ·
        anonymous API
      </p>
    </section>
  );
}

export function CopyMarkdown({
  report,
  savedAt = null,
}: {
  report: InvestigationReport;
  savedAt?: string | null;
}) {
  const markdown = useMemo(() => renderMarkdown(report, { savedAt }), [report, savedAt]);
  const [state, setState] = useState<"idle" | "copied" | "fallback">("idle");
  const textarea = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (state === "fallback") textarea.current?.select();
  }, [state]);

  const copy = async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error("Clipboard unavailable");
      await navigator.clipboard.writeText(markdown);
      setState("copied");
    } catch {
      setState("fallback");
    }
  };

  return (
    <div className="copy-block">
      <button type="button" className="quiet-button" onClick={() => void copy()}>
        Copy Markdown
      </button>
      <span role="status" aria-live="polite" className="copy-status">
        {state === "copied" ? "Copied." : ""}
      </span>
      {state === "fallback" ? (
        <div className="copy-fallback">
          <p>The clipboard was unavailable. The Markdown is selected below; copy it manually.</p>
          <textarea
            ref={textarea}
            readOnly
            value={markdown}
            rows={8}
            onFocus={(event) => event.currentTarget.select()}
          />
        </div>
      ) : null}
    </div>
  );
}

export function PullRequestPanel({
  report,
  onInvestigateIssue,
}: {
  report: InvestigationReport;
  onInvestigateIssue?: ((number: number) => void) | undefined;
}) {
  const mentioned = report.issue.mentionedIssues ?? [];
  return (
    <section className="state-panel" aria-labelledby="pr-title">
      <p className="eyebrow">Pull request</p>
      <h1 id="pr-title" className="state-title" tabIndex={-1}>
        {report.issue.title}
      </h1>
      <p>
        <SourceLink url={report.repository.htmlUrl}>{report.repository.fullName}</SourceLink> #
        {report.issue.ref.number} is a pull request, not an issue. Related-work investigation
        applies to issues.
      </p>
      <p>
        <SourceLink url={report.issue.htmlUrl}>Open the pull request on GitHub</SourceLink> to find
        the issue it addresses.
      </p>
      <p className="muted">
        State: {report.issue.state}. No timeline or contribution resources were fetched for a pull
        request.
      </p>
      {mentioned.length > 0 ? (
        <div className="mention-actions">
          <p>
            This pull request body mentions same-repository issue
            {mentioned.length === 1 ? "" : "s"}. Nothing runs automatically.
          </p>
          <ul>
            {mentioned.map((number) => (
              <li key={number}>
                <button
                  type="button"
                  className="quiet-button"
                  onClick={() => onInvestigateIssue?.(number)}
                >
                  Investigate #{number}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

export type ReportViewProps = {
  report: InvestigationReport;
  cachedAt?: string | null;
  onRefresh?: () => void;
  onReset?: () => void;
  onSearchText?: (() => void) | undefined;
  onInvestigateIssue?: ((number: number) => void) | undefined;
  searching?: boolean | undefined;
};

export function ReportView({
  report,
  cachedAt = null,
  onRefresh,
  onReset,
  onSearchText,
  onInvestigateIssue,
  searching,
}: ReportViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    container.current?.querySelector("h1")?.focus();
  }, [report.investigationId]);

  if (report.subjectKind === "pull_request") {
    return (
      <div ref={container}>
        <PullRequestPanel report={report} onInvestigateIssue={onInvestigateIssue} />
      </div>
    );
  }
  return (
    <div className="report" ref={container}>
      <IssueHeader report={report} />
      <SummaryFacts report={report} />
      <ProvenanceNotice report={report} cachedAt={cachedAt} />
      <PartialCallout report={report} />
      <RelatedSection report={report} onSearchText={onSearchText} searching={searching} />
      <HistorySection report={report} />
      <ResourcesSection report={report} />
      <LimitationsSection report={report} />
      <div className="report-actions">
        <CopyMarkdown report={report} savedAt={cachedAt} />
        {onRefresh ? (
          <button type="button" className="quiet-button" onClick={onRefresh}>
            Run again
          </button>
        ) : null}
        {onReset ? (
          <button type="button" className="quiet-button" onClick={onReset}>
            Start over
          </button>
        ) : null}
      </div>
    </div>
  );
}
