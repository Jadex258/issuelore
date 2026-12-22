import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import { investigateIssue } from "../../src/investigate/orchestrator";
import { renderMarkdown } from "../../src/report/markdown";
import { FixtureTransport, loadFixtureEntries, makeEnvironment } from "../helpers/env";

async function run(
  id: string,
  url: string,
): Promise<{ json: string; markdown: string; hash: string }> {
  const env = makeEnvironment(new FixtureTransport(loadFixtureEntries(id)));
  const report = await investigateIssue(url, env.deps);
  const json = JSON.stringify(report);
  const markdown = renderMarkdown(report);
  const hash = createHash("sha256").update(`${json}\n${markdown}`).digest("hex");
  return { json, markdown, hash };
}

describe("determinism", () => {
  it("produces byte-identical report and Markdown for identical fixtures and clock", async () => {
    const first = await run("drift-3912", "https://github.com/simolus3/drift/issues/3912");
    const second = await run("drift-3912", "https://github.com/simolus3/drift/issues/3912");
    expect(second.json).toBe(first.json);
    expect(second.markdown).toBe(first.markdown);
    expect(second.hash).toBe(first.hash);
    expect(first.hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("produces a different report for a different issue", async () => {
    const drift = await run("drift-3912", "https://github.com/simolus3/drift/issues/3912");
    const swagger = await run(
      "swagger-508",
      "https://github.com/Carapacik/swagger_parser/issues/508",
    );
    expect(swagger.hash).not.toBe(drift.hash);
  });
});
