"use server";

import { requireSession } from "@/lib/auth/require-session";
import { getOpenSessionSales as queryOpenSessionSales } from "@/lib/server/queries/sales";
import {
  getOpenSession as queryOpenSession,
  getSessionHistory as querySessionHistory,
} from "@/lib/server/queries/sessions";

export async function getOpenSession() {
  await requireSession();
  return queryOpenSession();
}

export async function getSessionHistory(limit?: number) {
  await requireSession();
  return querySessionHistory(limit);
}

export async function getOpenSessionSales() {
  await requireSession();
  return queryOpenSessionSales();
}
