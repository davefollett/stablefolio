import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createDb } from "@/db/client.ts";
import { accounts, sessions, users, verifications } from "@/db/schema/auth.ts";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
}

/**
 * Instantiates Better Auth per request using Cloudflare Worker bindings.
 * Never cache a Better Auth instance across requests in Cloudflare Workers.
 */
export function createAuth(env: AuthEnv) {
  const db = createDb(env.DB);

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: {
        user: users,
        session: sessions,
        account: accounts,
        verification: verifications,
      },
    }),
    emailAndPassword: {
      enabled: true,
    },
    user: {
      additionalFields: {
        phone: {
          type: "string",
          required: false,
        },
        timezone: {
          type: "string",
          required: false,
          defaultValue: "America/New_York",
        },
        unitSystem: {
          type: "string",
          required: false,
          defaultValue: "imperial",
        },
        managedByUserId: {
          type: "string",
          required: false,
        },
      },
    },
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
