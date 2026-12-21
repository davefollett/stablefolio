import { bindings, defineConfig } from "cf/config";

const LOCAL_D1_ID = "00000000-0000-4000-8000-000000000001";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "stablefolio",
    compatibilityDate: "2026-12-20",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: {
        enabled: true,
        headSamplingRate: 1,
      },
      traces: {
        enabled: true,
        headSamplingRate: 0.1,
      },
    },
    env: {
      DB: bindings.d1(
        mode === "development"
          ? { id: LOCAL_D1_ID, name: "stablefolio-db" }
          : { name: "stablefolio-db" },
      ),
      ATTACHMENTS: bindings.r2({
        name: "stablefolio-attachments",
      }),
      BETTER_AUTH_SECRET: bindings.secret(),
      BETTER_AUTH_URL: bindings.text("http://localhost:4321"),
      IDENTIFIER_ENCRYPTION_KEY_V1: bindings.secret(),
      IDENTIFIER_HMAC_KEY: bindings.secret(),
    },
  },
}));
