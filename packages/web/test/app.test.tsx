import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { App } from "../src/App";
import type { InvestigationController } from "../src/lib/controller";

const controller: InvestigationController = {
  investigate: async () => {
    throw new Error("not used");
  },
  searchText: async (report) => report,
  rateLimits: () => [],
};

describe("application shell", () => {
  it("renders the landing heading and description without any network access", () => {
    render(<App controller={controller} />);
    expect(
      screen.getByRole("heading", { level: 1, name: "See what has already been tried." }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Paste a public GitHub issue URL. Get its pull requests, attempts and contribution rules in one evidence-linked report.",
      ),
    ).toBeInTheDocument();
  });
});
