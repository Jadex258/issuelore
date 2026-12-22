// Minimal static server for the built app. Used only by browser tests.
// It sends the same security headers as the root hosting configuration.
import http from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, join, normalize } from "node:path";

const root = join(import.meta.dirname, "..", "..", "dist");
const hosting = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "..", "..", "vercel.json"), "utf8"),
);
const hostedHeaders = Object.fromEntries(
  (hosting.headers?.[0]?.headers ?? []).map(({ key, value }) => [key, value]),
);
// This test server runs on plain http. WebKit upgrades loopback subresources to
// https when upgrade-insecure-requests is present, which cannot be served here.
// The hosted configuration keeps the directive because Vercel serves https.
const csp = hostedHeaders["Content-Security-Policy"];
if (csp) {
  hostedHeaders["Content-Security-Policy"] = csp.replace(/;\s*upgrade-insecure-requests/, "");
}
const port = Number(process.env.PORT ?? 4173);
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json",
  ".ico": "image/x-icon",
};

const server = http.createServer(async (request, response) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const path = normalize(join(root, requested));
  if (!path.startsWith(root)) {
    response.writeHead(400);
    response.end("bad path");
    return;
  }
  try {
    const data = await readFile(path);
    response.writeHead(200, {
      "content-type": types[extname(path)] ?? "application/octet-stream",
      ...hostedHeaders,
    });
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end("not found");
  }
});

server.listen(port, "127.0.0.1");
