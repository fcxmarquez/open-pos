import type { CorteHistoryData, CorteHistoryRange } from "../../lib/corte-history";

// Stub for Storybook — the real server action uses next-auth and the database,
// which are Node-only. Stories pre-seed the QueryClient directly, so this fn is
// never called at runtime.
export async function getAdminCorteHistoryData(_params: {
  offset: number;
  range: CorteHistoryRange;
}): Promise<CorteHistoryData> {
  throw new Error("getAdminCorteHistoryData should not be called in Storybook");
}
