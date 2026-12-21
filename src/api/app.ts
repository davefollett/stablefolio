import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { createDb } from "@/db/client.ts";
import { users } from "@/db/schema/auth.ts";
import { createAuth } from "@/lib/auth.ts";

type SessionUser = {
  id: string;
  email: string;
  name: string;
};

export function createApiApp(env: Env) {
  const app = new Hono<{ Variables: { env: Env; user: SessionUser | null } }>().basePath("/api");

  // Attach request-scoped Cloudflare Worker bindings
  app.use("*", async (c, next) => {
    c.set("env", env);
    c.set("user", null);
    await next();
  });

  // Public liveness check
  app.get("/health", (c) => {
    return c.json({ ok: true, service: "stablefolio" });
  });

  // Better Auth routes (/api/auth/*)
  app.on(["GET", "POST"], "/auth/*", (c) => {
    const auth = createAuth(c.get("env"));
    return auth.handler(c.req.raw);
  });

  // Strict session guard for all /api/v1/* routes (no RLS in D1)
  app.use("/v1/*", async (c, next) => {
    const auth = createAuth(c.get("env"));
    const session = await auth.api.getSession({
      headers: c.req.raw.headers,
    });

    if (!session?.user) {
      return c.json({ error: "Unauthorized" }, 401);
    }

    c.set("user", {
      id: session.user.id,
      email: session.user.email,
      name: session.user.name,
    });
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

  return app;
}
