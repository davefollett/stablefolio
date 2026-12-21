import type { PrimaryRole, SystemRole } from "@/db/schema/auth.ts";

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  primaryRole: PrimaryRole;
  systemRole: SystemRole;
}

export type ApiHonoEnv = {
  Variables: {
    env: Env;
    user: SessionUser | null;
  };
};
