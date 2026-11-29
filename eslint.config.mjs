import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import tseslint from "typescript-eslint";

export default [
  { ignores: ["**/dist/**", "**/coverage/**", ".tools/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    ...reactHooks.configs.flat.recommended,
    files: ["frontend/src/**/*.{ts,tsx}"],
  },
  {
    files: ["backend/src/electron/preload.cts"],
    rules: {
      "@typescript-eslint/no-require-imports": [
        "error",
        { allowAsImport: true },
      ],
    },
  },
];
