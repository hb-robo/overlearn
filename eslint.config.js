import js from "@eslint/js";
import globals from "globals";
import security from "eslint-plugin-security";

export default [
  { ignores: ["dist/**", "node_modules/**", "legacy/**", "public/**", ".wrangler/**"] },
  js.configs.recommended,
  security.configs.recommended,
  {
    languageOptions: { ecmaVersion: "latest", sourceType: "module", globals: { ...globals.node, ...globals.serviceworker } },
    rules: {
      // Flags every obj[key]; ~130 hits, none real in this codebase (keys come from code or are checked).
      "security/detect-object-injection": "off",
    },
  },
  { files: ["src/client/**/*.js", "scripts/build-brand.mjs"], languageOptions: { globals: globals.browser } },
  {
    // Build scripts and tests read fixed paths and build regexes from fixtures.
    files: ["scripts/**", "test/**"],
    rules: {
      "security/detect-non-literal-fs-filename": "off",
      "security/detect-non-literal-regexp": "off",
      "security/detect-unsafe-regex": "off",
      "no-useless-assignment": "off",
    },
  },
];
