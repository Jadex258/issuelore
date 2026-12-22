import {
  AbortError,
  assertAllowedApiUrl,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "@issuelore/engine";

export type BrowserTransportOptions = {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

export class TransportTimeoutError extends Error {
  readonly code = "timeout" as const;

  constructor(message = "The GitHub request timed out.") {
    super(message);
    this.name = "TimeoutError";
  }
}

export class TransportRedirectError extends Error {
  readonly code = "redirect_rejected" as const;

  constructor(
    message = "GitHub redirected the request. The destination cannot be validated in the browser, so it was not followed. Open the repository or issue on GitHub to confirm its current location.",
  ) {
    super(message);
    this.name = "RedirectError";
  }
}

function withoutCredentials(headers: Readonly<Record<string, string>>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const lower = key.toLowerCase();
    if (lower === "authorization" || lower === "cookie" || lower === "proxy-authorization")
      continue;
    clean[key] = value;
  }
  return clean;
}

/**
 * The only place the browser talks to GitHub. It accepts the documented API
 * origin only, omits credentials, strips credential headers, never lets the
 * browser follow a redirect before the destination is validated, and reports
 * its own deadline as a typed timeout instead of user cancellation.
 */
export function createBrowserTransport(options: BrowserTransportOptions = {}): HttpTransport {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 20_000;

  return {
    async send(request: HttpRequest, signal?: AbortSignal): Promise<HttpResponse> {
      const url = assertAllowedApiUrl(request.url);
      if (signal?.aborted) throw new AbortError();

      const controller = new AbortController();
      let callerAborted = false;
      let timedOut = false;
      const onAbort = () => {
        callerAborted = true;
        controller.abort();
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);

      try {
        const response = await fetchImpl(url.toString(), {
          method: request.method,
          headers: withoutCredentials(request.headers),
          credentials: "omit",
          redirect: "manual",
          signal: controller.signal,
        });

        if (callerAborted) throw new AbortError();
        if (timedOut) throw new TransportTimeoutError();
        if (response.type === "opaqueredirect" || response.status === 0) {
          throw new TransportRedirectError();
        }

        const finalUrl = assertAllowedApiUrl(response.url);
        const headers: Record<string, string> = {};
        response.headers.forEach((value, key) => {
          headers[key] = value;
        });
        const body = await response.text();
        if (callerAborted) throw new AbortError();
        if (timedOut) throw new TransportTimeoutError();
        return { status: response.status, headers, body, url: finalUrl.toString() };
      } catch (error) {
        if (callerAborted) throw new AbortError();
        if (timedOut) throw new TransportTimeoutError();
        throw error;
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
      }
    },
  };
}
