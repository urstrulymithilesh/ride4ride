import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    // Mirror tsconfig paths ("@/*" -> "./src/*") without adding a dep.
    alias: {
      "@": path.resolve(__dirname, "src"),
      // server-only throws outside Server Components by design; stub it.
      "server-only": path.resolve(__dirname, "test/stubs/server-only.ts"),
    },
  },
  test: { environment: "node" },
});
