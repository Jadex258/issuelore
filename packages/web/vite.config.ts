import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self'",
  "img-src 'self' data:",
  "font-src 'self'",
  "connect-src https://api.github.com",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "upgrade-insecure-requests",
].join("; ");

/**
 * Adds a Content-Security-Policy only to the production build. The dev server
 * needs inline module bootstrapping and must not inherit the production policy.
 * frame-ancestors cannot be set from a meta tag and belongs to deployment headers.
 */
function cspPlugin(): Plugin {
  return {
    name: "issuelore-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "</head>",
        `    <meta http-equiv="Content-Security-Policy" content="${CSP}" />\n  </head>`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), cspPlugin()],
  build: {
    target: "es2022",
    sourcemap: false,
  },
});
