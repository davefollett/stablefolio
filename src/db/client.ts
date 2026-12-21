import { drizzle, type DrizzleD1Database } from "drizzle-orm/d1";
import * as schema from "./schema/index.ts";

export type AppDb = DrizzleD1Database<typeof schema>;

/**
 * Creates a request-scoped Drizzle ORM client bound to the Worker's D1 binding.
 * Never store a D1 client at module scope.
 */
export function createDb(d1: D1Database): AppDb {
  return drizzle(d1, { schema });
}
