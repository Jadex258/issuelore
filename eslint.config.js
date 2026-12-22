import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["**/dist/**", "**/coverage/**", "**/node_modules/**", "pnpm-lock.yaml"],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  prettier,
  {
    files: ["packages/engine/src/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: ["react", "react-dom", "react/*", "*.css"],
        },
      ],
      "no-restricted-globals": [
        "error",
        { name: "fetch", message: "Inject an HttpTransport. The engine must not call fetch." },
        { name: "window", message: "The engine must stay platform-neutral." },
        { name: "document", message: "The engine must stay platform-neutral." },
        { name: "localStorage", message: "The engine must stay platform-neutral." },
        { name: "navigator", message: "The engine must stay platform-neutral." },
      ],
    },
  },
  {
    files: [
      "**/*.config.{js,ts}",
      "packages/*/vite.config.ts",
      "packages/web/test/browser/server.mjs",
    ],
    rules: {
      "no-undef": "off",
    },
  },
);
