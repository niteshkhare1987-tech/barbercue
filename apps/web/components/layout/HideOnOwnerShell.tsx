"use client";

import type { ReactNode } from "react";
import { usePathname } from "next/navigation";

// The owner/staff dashboard (/dashboard/salons/:id/...) is a full application shell with its own
// header, navigation and search, so the marketing site's header/footer step aside there. Every other
// route (landing, customer pages, the salon list) is untouched. The admin app (/dashboard/admin/...)
// has its own shell too (components/admin/shell/AdminShell).
export const OWNER_SHELL_PATH = /^\/dashboard\/(salons\/[^/]+|admin)(\/.*)?$/;
// Signed-in customer area (/account/...): DashboardShell is a full app shell with its own
// sidebar, top bar (brand, search, city, notifications, theme) and bottom nav, so the marketing
// header/footer step aside there too (Issue DropBox #6: a fresh screen for customers).
export const CUSTOMER_SHELL_PATH = /^\/account(\/.*)?$/;

const STUDENT_PORTAL_PATH = /^\/work(?:\/(?:jobs|me)(?:\/.*)?)?\/?$/;

export function HideOnOwnerShell({ children, studentLinks }: { children: ReactNode; studentLinks?: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/style-advisor" || OWNER_SHELL_PATH.test(pathname) || CUSTOMER_SHELL_PATH.test(pathname)) return null;
  if (STUDENT_PORTAL_PATH.test(pathname)) return <>{studentLinks}</>;
  return <>{children}</>;
}
