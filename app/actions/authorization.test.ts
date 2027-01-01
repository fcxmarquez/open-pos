import { beforeEach, describe, expect, mock, test } from "bun:test";

// Keep the auth and database mocks separate from the UI and query test suites.
if (process.env.ACTION_AUTH_TEST !== "1") {
  test("server action authorization in isolation", () => {
    const result = Bun.spawnSync({
      cmd: [process.execPath, "test", "--isolate", import.meta.path],
      env: { ...process.env, ACTION_AUTH_TEST: "1" },
    });
    if (result.exitCode !== 0) {
      throw new Error(`${result.stdout}\n${result.stderr}`);
    }
  });
} else {
  describe("server action authorization", async () => {
    type Session = { user?: { role?: string } } | null;
    const auth = mock(async (): Promise<Session> => null);
    const query = mock(async () => []);
    const translate = mock(async () => (key: string) => key);

    mock.module("@/auth", () => ({ auth }));
    mock.module("@/db", () => ({ db: {} }));
    mock.module("next-intl/server", () => ({ getTranslations: translate }));
    mock.module("@/lib/server/queries/products", () => ({
      barcodeExists: query,
      pluCodeExists: query,
      bulkDeleteProducts: query,
      bulkUpdateProducts: query,
      getFrequentProducts: query,
      getProducts: query,
      getPendingProducts: query,
      getProductByBarcode: query,
      getProductByPluCode: query,
      searchProducts: query,
    }));
    mock.module("@/lib/server/queries/sessions", () => ({
      getOpenSession: query,
      getSessionHistory: query,
    }));
    mock.module("@/lib/server/queries/sales", () => ({ getOpenSessionSales: query }));
    mock.module("@/lib/server/queries/admin-dashboard", () => ({
      getAdminDashboardData: query,
    }));
    mock.module("@/lib/server/queries/corte-history", () => ({
      getCorteHistoryData: query,
    }));

    const catalog = await import("./product-queries");
    const products = await import("./products");
    const sessions = await import("./session-queries");
    const { closeSession } = await import("./sessions");
    const { completeSale } = await import("./sales");
    const { getAdminDashboardData } = await import("./admin-dashboard");
    const { getAdminCorteHistoryData } = await import("./admin-corte-history");

    const posReads = {
      getProductByBarcode: () => catalog.getProductByBarcode("123"),
      getProductByPluCode: () => catalog.getProductByPluCode("1234"),
      searchProducts: () => catalog.searchProducts("paper"),
      getProducts: () => catalog.getProducts(),
      getPendingProducts: catalog.getPendingProducts,
      getFrequentProducts: () => catalog.getFrequentProducts(),
      getOpenSession: sessions.getOpenSession,
      getOpenSessionSales: sessions.getOpenSessionSales,
    };
    // Invalid inputs exercise validation for allowed users without writing any data.
    const posWrites = {
      createProduct: () => products.createProduct({ price: -1 }),
      updateProduct: () => products.updateProduct({ id: "" }),
      deleteProduct: () => products.deleteProduct({ id: "" }),
      bulkUpdateProducts: () => products.bulkUpdateProducts({ ids: [], updates: {} }),
      bulkDeleteProducts: () => products.bulkDeleteProducts({ ids: [] }),
      closeSession: () => closeSession({ sessionId: "", countedTotal: 0 }),
      completeSale: () => completeSale({ items: [], payment: 0, discountPercent: 0 }),
    };
    const adminReads = {
      getSessionHistory: () => sessions.getSessionHistory(10),
      getAdminDashboardData,
      getAdminCorteHistoryData: () =>
        getAdminCorteHistoryData({ offset: 0, range: "1S" }),
    };

    beforeEach(() => {
      auth.mockResolvedValue(null);
      query.mockClear();
      translate.mockClear();
    });

    for (const [name, run] of Object.entries({
      ...posReads,
      ...posWrites,
      ...adminReads,
    })) {
      describe(name, () => {
        test("requires a valid session before queries or input validation", async () => {
          for (const session of [null, {}, { user: {} }, { user: { role: "unknown" } }]) {
            auth.mockResolvedValue(session);
            await expect(run()).rejects.toThrow("Unauthorized");
          }
          expect(query).not.toHaveBeenCalled();
          expect(translate).not.toHaveBeenCalled();
        });

        test.each(["cashier", "admin"])("enforces %s permissions", async (role) => {
          auth.mockResolvedValue({ user: { role } });
          if (role === "cashier" && name in adminReads) {
            await expect(run()).rejects.toThrow("Unauthorized");
            expect(query).not.toHaveBeenCalled();
          } else if (name in posWrites) {
            expect(await run()).toMatchObject({ success: false });
            expect(translate).toHaveBeenCalled();
          } else {
            expect(await run()).toEqual([]);
            expect(query).toHaveBeenCalledTimes(1);
          }
        });
      });
    }
  });
}
