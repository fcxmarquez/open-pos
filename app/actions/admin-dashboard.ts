"use server";

import { requireActionAccess } from "@/lib/server/action-access";
import { getAdminDashboardData as queryAdminDashboardData } from "@/lib/server/queries/admin-dashboard";

export async function getAdminDashboardData() {
  await requireActionAccess("admin");
  return queryAdminDashboardData();
}
