import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "backend/tests/**/*.test.ts",
      "backend/src/modules/ot/calculation/**/*.test.ts",
      "frontend/src/**/*.test.ts",
    ],
    environment: "node",
  },
});
