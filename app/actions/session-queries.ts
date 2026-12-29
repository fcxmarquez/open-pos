"use server";

import { requireActionAccess } from "@/lib/server/action-access";
import { getOpenSessionSales as queryOpenSessionSales } from "@/lib/server/queries/sales";
import {
  getOpenSession as queryOpenSession,
  getSessionHistory as querySessionHistory,
} from "@/lib/server/queries/sessions";

export async function getOpenSession() {
  await requireActionAccess("pos");
  return queryOpenSession();
}

export async function getSessionHistory(limit?: number) {
  await requireActionAccess("admin");
  return querySessionHistory(limit);
}

export async function getOpenSessionSales() {
  await requireActionAccess("pos");
  return queryOpenSessionSales();
}
