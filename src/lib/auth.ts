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
  APP_ENV?: string;
}

const VALID_PRIMARY_ROLES = new Set<string>(PRIMARY_ROLES);

function isAllowedDynamicOrigin(url: URL, appEnv: string | undefined): boolean {
  if (url.protocol === "https:" && url.hostname.endsWith(".workers.dev")) {
    return true;
  }
  if (
    appEnv === "development" &&
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  ) {
    return true;
  }
  return false;
}

export function resolveAuthBaseUrl(
  env: Pick<AuthEnv, "BETTER_AUTH_URL" | "APP_ENV">,
  requestUrl?: string,
): { baseURL: string; trustedOrigins: string[] } {
  const configured = env.BETTER_AUTH_URL?.trim();
  if (configured) {
    const trusted = [configured];
    if (env.APP_ENV === "preview") {
      trusted.push("https://*.workers.dev");
    }
    return { baseURL: configured, trustedOrigins: trusted };
  }

  if (requestUrl) {
    try {
      const parsed = new URL(requestUrl);
      if (isAllowedDynamicOrigin(parsed, env.APP_ENV)) {
        const origin = parsed.origin;
        const trusted =
          env.APP_ENV === "preview"
            ? [origin, "https://*.workers.dev"]
            : [origin];
        return { baseURL: origin, trustedOrigins: trusted };
      }
    } catch {
      // Fall through to safe default
    }
  }

  return {
    baseURL: "http://localhost:4321",
    trustedOrigins:
      env.APP_ENV === "preview"
        ? ["https://*.workers.dev"]
        : ["http://localhost:4321"],
  };
}

/**
 * Instantiates Better Auth per request using Cloudflare Worker bindings.
 * Never cache a Better Auth instance across requests in Cloudflare Workers.
 */
export function createAuth(env: AuthEnv, requestUrl?: string) {
  const db = createDb(env.DB);
  const { baseURL, trustedOrigins } = resolveAuthBaseUrl(env, requestUrl);

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL,
    trustedOrigins,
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
