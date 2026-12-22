import { bindings, defineConfig } from "cf/config";

const LOCAL_D1_ID = "00000000-0000-4000-8000-000000000001";

export default defineConfig(({ mode, isPreview }) => {
  const isDev = mode === "development";
  const appEnv = isDev ? "development" : isPreview ? "preview" : "production";

  const d1Options = isDev
    ? { id: LOCAL_D1_ID, name: "stablefolio-db" }
    : isPreview
      ? {
          ...(process.env.PREVIEW_D1_DATABASE_ID
            ? { id: process.env.PREVIEW_D1_DATABASE_ID }
            : {}),
          name: "stablefolio-db-preview",
        }
      : {
          ...(process.env.PROD_D1_DATABASE_ID
            ? { id: process.env.PROD_D1_DATABASE_ID }
            : {}),
          name: "stablefolio-db",
        };

  const authUrl = isDev
    ? "http://localhost:4321"
    : isPreview
      ? (process.env.PREVIEW_BETTER_AUTH_URL ?? "")
      : (process.env.PROD_BETTER_AUTH_URL ?? "");

  return {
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
        APP_ENV: bindings.text(appEnv),
        DB: bindings.d1(d1Options),
        ATTACHMENTS: bindings.r2({
          name: isPreview
            ? "stablefolio-attachments-preview"
            : "stablefolio-attachments",
        }),
        BETTER_AUTH_SECRET: bindings.secret(),
        BETTER_AUTH_URL: bindings.text(authUrl),
        IDENTIFIER_ENCRYPTION_KEY_V1: bindings.secret(),
        IDENTIFIER_HMAC_KEY: bindings.secret(),
      },
    },
  };
});
