"use server";

import {
  type CorteHistoryRange,
  isCorteHistoryRange,
  normalizeCorteHistoryOffset,
} from "@/lib/corte-history";
import { requireActionAccess } from "@/lib/server/action-access";
import { getCorteHistoryData as queryCorteHistoryData } from "@/lib/server/queries/corte-history";

export async function getAdminCorteHistoryData(params: {
  offset: number;
  range: CorteHistoryRange;
}) {
  await requireActionAccess("admin");

  if (!isCorteHistoryRange(params.range)) {
    throw new Error("Invalid corte history range");
  }

  return queryCorteHistoryData({
    offset: normalizeCorteHistoryOffset(params.offset),
    range: params.range,
  });
}
