import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "@/db/client.ts";
import { users } from "@/db/schema/auth.ts";
import { createAuth } from "@/lib/auth.ts";
import { adminRoutes } from "./routes/admin.ts";
import { barnsRoutes } from "./routes/barns.ts";
import { horsesRoutes } from "./routes/horses.ts";
import { identifiersRoutes } from "./routes/identifiers.ts";
import type { ApiHonoEnv, SessionUser } from "./types.ts";

export interface CreateApiAppOptions {
  /**
   * Optional session resolver hook used in unit/integration tests.
   * Defaults to Better Auth cookie/header session verification.
   */
  resolveSession?: (request: Request, env: Env) => Promise<SessionUser | null>;
}

async function defaultResolveSession(
  request: Request,
  env: Env,
): Promise<SessionUser | null> {
  const auth = createAuth(env, request.url);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return null;

  const db = createDb(env.DB);
  const [dbUser] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      primaryRole: users.primaryRole,
      systemRole: users.systemRole,
    })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);

  return dbUser ?? null;
}

export function createApiApp(env: Env, options?: CreateApiAppOptions) {
  const resolveSession = options?.resolveSession ?? defaultResolveSession;
  const app = new Hono<ApiHonoEnv>().basePath("/api");

  app.use("*", async (c, next) => {
    c.set("env", env);
    c.set("user", null);
    await next();
  });

  // Public liveness check
  app.get("/health", (c) => {
    return c.json({ ok: true, service: "stablefolio" });
  });

  // Better Auth endpoints (/api/auth/*)
  app.on(["GET", "POST"], "/auth/*", (c) => {
    const auth = createAuth(c.get("env"), c.req.url);
    return auth.handler(c.req.raw);
  });

  // Strict session guard for all /api/v1/* routes (no RLS in D1)
  app.use("/v1/*", async (c, next) => {
    const user = await resolveSession(c.req.raw, c.get("env"));
    if (!user) {
      return c.json({ error: "Unauthorized" }, 401);
    }
    c.set("user", user);
    await next();
  });

  // Authenticated profile & managed minor accounts
  app.get("/v1/me", async (c) => {
    const currentUser = c.get("user")!;
    const db = createDb(c.get("env").DB);

    const [profile] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        timezone: users.timezone,
        unitSystem: users.unitSystem,
        primaryRole: users.primaryRole,
        systemRole: users.systemRole,
        managedByUserId: users.managedByUserId,
      })
      .from(users)
      .where(eq(users.id, currentUser.id))
      .limit(1);

    const managedAccounts = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
      })
      .from(users)
      .where(eq(users.managedByUserId, currentUser.id));

    return c.json({
      user: profile ?? currentUser,
      managedAccounts,
    });
  });

  // Domain routes under /api/v1
  app.route("/v1", barnsRoutes);
  app.route("/v1", horsesRoutes);
  app.route("/v1", identifiersRoutes);
  app.route("/v1/admin", adminRoutes);

  return app;
}
