import type { APIRoute } from "astro";
import { env } from "cloudflare:workers";
import { createApiApp } from "@/api/app.ts";

export const prerender = false;

export const ALL: APIRoute = async ({ request }) => {
  const app = createApiApp(env);
  return app.fetch(request);
};
