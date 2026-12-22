import { BudgetLedger, MemoryResponseCache, RestGithubClient } from "@issuelore/engine";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createBrowserTransport } from "../src/adapters/browser-transport";

function abortError(): Error {
  return Object.assign(new Error("The operation was aborted."), { name: "AbortError" });
}

afterEach(() => {
  vi.useRealTimers();
});

function response(
  body: string,
  init: { status?: number; url?: string; headers?: Record<string, string> } = {},
) {
  const headers = new Headers(init.headers ?? {});
  return {
    status: init.status ?? 200,
    url: init.url ?? "https://api.github.com/repos/a/b",
    headers,
    text: async () => body,
  } as unknown as Response;
}

describe("browser transport", () => {
  it("only allows the documented API origin", async () => {
    const fetchImpl = vi.fn();
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      transport.send({ url: "https://evil.example/repos/a/b", method: "GET", headers: {} }),
    ).rejects.toMatchObject({ code: "redirect_rejected" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("omits credentials and strips credential headers", async () => {
    const fetchImpl = vi.fn(async () => response("{}"));
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await transport.send({
      url: "https://api.github.com/repos/a/b",
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer secret",
        Cookie: "a=b",
      },
    });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.credentials).toBe("omit");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(headers.Cookie).toBeUndefined();
    expect(headers.Accept).toBe("application/vnd.github+json");
  });

  it("rejects a redirect that leaves the API origin", async () => {
    const fetchImpl = vi.fn(async () => response("{}", { url: "https://evil.example/repos/a/b" }));
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      transport.send({ url: "https://api.github.com/repos/a/b", method: "GET", headers: {} }),
    ).rejects.toMatchObject({ code: "redirect_rejected" });
  });

  it("returns status, headers, body and the validated final URL", async () => {
    const fetchImpl = vi.fn(async () =>
      response("hello", { status: 200, headers: { etag: 'W/"1"' } }),
    );
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const result = await transport.send({
      url: "https://api.github.com/repos/a/b",
      method: "GET",
      headers: {},
    });
    expect(result.status).toBe(200);
    expect(result.body).toBe("hello");
    expect(result.headers.etag).toBe('W/"1"');
    expect(result.url).toBe("https://api.github.com/repos/a/b");
  });
});

describe("browser transport redirects and deadlines", () => {
  it("uses manual redirect handling so the browser cannot follow a redirect before validation", async () => {
    const fetchImpl = vi.fn(async () => response("{}"));
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await transport.send({ url: "https://api.github.com/repos/a/b", method: "GET", headers: {} });
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.redirect).toBe("manual");
  });

  it("reports an opaque redirect without guessing the destination", async () => {
    const fetchImpl = vi.fn(async () => {
      return {
        status: 0,
        type: "opaqueredirect",
        url: "",
        headers: new Headers(),
        text: async () => "",
      } as unknown as Response;
    });
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    await expect(
      transport.send({ url: "https://api.github.com/repos/a/b", method: "GET", headers: {} }),
    ).rejects.toThrow(/cannot be validated in the browser/i);
  });

  it("reports a deadline as a typed timeout, not as user cancellation", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(abortError()));
      });
    });
    const transport = createBrowserTransport({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 50,
    });
    const promise = transport.send({
      url: "https://api.github.com/repos/a/b",
      method: "GET",
      headers: {},
    });
    const expectation = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(60);
    await expectation;
  });

  it("reports a deadline while the response body is being read", async () => {
    vi.useFakeTimers();
    const fetchImpl = vi.fn(async (_url: string, init: RequestInit) => {
      return {
        status: 200,
        url: "https://api.github.com/repos/a/b",
        headers: new Headers(),
        text: () =>
          new Promise<string>((_resolve, reject) => {
            init.signal?.addEventListener("abort", () => reject(abortError()));
          }),
      } as unknown as Response;
    });
    const transport = createBrowserTransport({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 50,
    });
    const promise = transport.send({
      url: "https://api.github.com/repos/a/b",
      method: "GET",
      headers: {},
    });
    const expectation = expect(promise).rejects.toMatchObject({ name: "TimeoutError" });
    await vi.advanceTimersByTimeAsync(60);
    await expectation;
  });

  it("dispatches zero requests for an already-aborted caller signal", async () => {
    const fetchImpl = vi.fn(async () => response("{}"));
    const transport = createBrowserTransport({ fetchImpl: fetchImpl as unknown as typeof fetch });
    const controller = new AbortController();
    controller.abort();
    await expect(
      transport.send(
        { url: "https://api.github.com/repos/a/b", method: "GET", headers: {} },
        controller.signal,
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("keeps caller cancellation quiet and distinct from a timeout", async () => {
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(abortError()));
      });
    });
    const transport = createBrowserTransport({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 10_000,
    });
    const controller = new AbortController();
    const promise = transport.send(
      { url: "https://api.github.com/repos/a/b", method: "GET", headers: {} },
      controller.signal,
    );
    controller.abort();
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
  });

  it("maps an adapter timeout to a typed engine timeout with bounded retries and accounting", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const fetchImpl = vi.fn((_url: string, init: RequestInit) => {
      attempts++;
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(abortError()));
      });
    });
    const transport = createBrowserTransport({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      timeoutMs: 10,
    });
    const ledger = new BudgetLedger();
    const client = new RestGithubClient({
      transport,
      cache: new MemoryResponseCache(),
      ledger,
      clock: { now: () => new Date("2026-12-21T12:00:00Z") },
      sleep: async () => {},
      maxRetries: 2,
      baseDelayMs: 1,
    });
    const promise = client.getRepository({ owner: "a", repo: "b" });
    await vi.advanceTimersByTimeAsync(200);
    const result = await promise;
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe("timeout");
    expect(attempts).toBe(3);
    expect(ledger.summary().retries).toBe(2);
  });
});
