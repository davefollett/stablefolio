/// <reference types="astro/client" />

type ToastVariant = "info" | "success" | "error";

interface Window {
  sfToast?: (
    message: string,
    options?: { variant?: ToastVariant; durationMs?: number },
  ) => void;
  sfQueueToast?: (message: string, variant?: ToastVariant) => void;
}

declare namespace App {
  interface Locals {
    user: {
      id: string;
      email: string;
      name: string;
      primaryRole: import("./db/schema/auth.ts").PrimaryRole;
      systemRole: import("./db/schema/auth.ts").SystemRole;
    } | null;
  }
}
