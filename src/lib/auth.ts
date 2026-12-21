import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { createDb } from "@/db/client.ts";
import {
  accounts,
  PRIMARY_ROLES,
  sessions,
  users,
  verifications,
  type PrimaryRole,
} from "@/db/schema/auth.ts";

export interface AuthEnv {
  DB: D1Database;
  BETTER_AUTH_SECRET: string;
  BETTER_AUTH_URL: string;
}

const VALID_PRIMARY_ROLES = new Set<string>(PRIMARY_ROLES);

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
        primaryRole: {
          type: "string",
          required: false,
          defaultValue: "horse_owner",
          input: true,
        },
        systemRole: {
          type: "string",
          required: false,
          defaultValue: "user",
          // Strictly non-writable via public signup/update endpoints
          input: false,
        },
        managedByUserId: {
          type: "string",
          required: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const requested =
              typeof user.primaryRole === "string" &&
              VALID_PRIMARY_ROLES.has(user.primaryRole)
                ? (user.primaryRole as PrimaryRole)
                : "horse_owner";
            return {
              data: {
                ...user,
                primaryRole: requested,
                // Always enforce standard user on public sign-up
                systemRole: "user",
              },
            };
          },
        },
      },
    },
  });
}

export type AppAuth = ReturnType<typeof createAuth>;
