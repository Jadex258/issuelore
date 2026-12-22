import type { FormEvent } from "react";

export type IssueFormProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  error: string | null;
  busy: boolean;
  exampleActive: boolean;
  onUseExample: () => void;
};

export function IssueForm({
  value,
  onChange,
  onSubmit,
  error,
  busy,
  exampleActive,
  onUseExample,
}: IssueFormProps) {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <form className="issue-form" onSubmit={handleSubmit} noValidate>
      <label className="field-label" htmlFor="issue-input">
        Public GitHub issue URL or <code>owner/repository#number</code>
      </label>
      <div className="input-row">
        <input
          id="issue-input"
          className="issue-input"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder="https://github.com/owner/repo/issues/123"
          autoComplete="off"
          spellCheck={false}
          inputMode="url"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "issue-help issue-error" : "issue-help"}
        />
        <button className="primary-button" type="submit" aria-busy={busy}>
          {busy ? "Investigating…" : "Investigate"}
        </button>
      </div>
      {error ? (
        <p className="field-error" id="issue-error" role="alert">
          {error}
        </p>
      ) : null}
      <p className="field-help" id="issue-help">
        A full issue link, <code>owner/repo#123</code>, or <code>owner/repo/issues/123</code>. A
        pull request link is recognised and explained.
      </p>
      <p className="example-line">
        Example:{" "}
        <button type="button" className="link-button" onClick={onUseExample}>
          simolus3/drift#3912
        </button>
        {exampleActive ? (
          <span className="example-note">
            Example filled in. Press Investigate to fetch live data.
          </span>
        ) : null}
      </p>
    </form>
  );
}
