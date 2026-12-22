import { eq } from "drizzle-orm";
import { defineMiddleware } from "astro:middleware";
import { env } from "cloudflare:workers";
import { createDb } from "@/db/client.ts";
import { users } from "@/db/schema/auth.ts";
import { createAuth } from "@/lib/auth.ts";

const PROTECTED_PREFIXES = ["/horses", "/barns", "/admin"];
const AUTH_PAGES = new Set(["/login", "/signup"]);

export const onRequest = defineMiddleware(async (context, next) => {
  const { pathname } = context.url;

  // Hono handles /api/* directly (including /api/auth/* and /api/v1/*)
  if (pathname.startsWith("/api/")) {
    return next();
  }

  context.locals.user = null;

  // Load Better Auth session + live user roles from D1
  if (env.DB && env.BETTER_AUTH_SECRET) {
    try {
      const auth = createAuth(env, context.request.url);
      const session = await auth.api.getSession({
        headers: context.request.headers,
      });
      if (session?.user) {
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

        if (dbUser) {
          context.locals.user = dbUser;
        }
      }
    } catch (error) {
      console.error(
        JSON.stringify({
          message: "session lookup failed in middleware",
          path: pathname,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }

  // Redirect signed-in users away from auth pages
  if (context.locals.user && AUTH_PAGES.has(pathname)) {
    const nextUrl = context.url.searchParams.get("next");
    const safeTarget =
      nextUrl && nextUrl.startsWith("/") && !nextUrl.startsWith("//")
        ? nextUrl
        : "/";
    return context.redirect(safeTarget);
  }

  // Require login on protected app routes
  if (
    !context.locals.user &&
    PROTECTED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    )
  ) {
    const dest = encodeURIComponent(pathname + context.url.search);
    return context.redirect(`/login?next=${dest}`);
  }

  // Enforce platform admin role on /admin routes
  if (
    (pathname === "/admin" || pathname.startsWith("/admin/")) &&
    context.locals.user?.systemRole !== "admin"
  ) {
    return new Response("Forbidden: Platform admin access required.", {
      status: 403,
    });
  }

  return next();
});
