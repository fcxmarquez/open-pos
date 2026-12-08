import { beforeEach, describe, expect, mock, test } from "bun:test";

const ISOLATED_TEST_ENV = "SESSION_GUARD_ISOLATED_TEST";

type MockSession = { user?: { email?: string; role?: string } } | null;

const authMock = mock(async (): Promise<MockSession> => null);
const getTranslationsMock = mock(async () => (key: string) => key);
const revalidatePathMock = mock(() => {});
const dbAccesses: string[] = [];

const productQueryMocks = {
  barcodeExists: mock(async () => false),
  bulkDeleteProducts: mock(async () => 0),
  bulkUpdateProducts: mock(async () => 0),
  getFrequentProducts: mock(async () => []),
  getPendingProducts: mock(async () => []),
  getProductByBarcode: mock(async () => null),
  getProductByPluCode: mock(async () => null),
  getProducts: mock(async () => ({ products: [], total: 0 })),
  pluCodeExists: mock(async () => false),
  searchProducts: mock(async () => []),
};
const sessionQueryMocks = {
  getOpenSession: mock(async () => null),
  getSessionHistory: mock(async () => []),
};
const salesQueryMocks = {
  getOpenSessionSales: mock(async () => []),
};

const workSpies = [
  getTranslationsMock,
  revalidatePathMock,
  ...Object.values(productQueryMocks),
  ...Object.values(sessionQueryMocks),
  ...Object.values(salesQueryMocks),
];

function resetMocks() {
  authMock.mockReset();
  authMock.mockResolvedValue(null);
  for (const spy of workSpies) {
    spy.mockClear();
  }
  dbAccesses.length = 0;
}

function expectNoWorkDone() {
  for (const spy of workSpies) {
    expect(spy).not.toHaveBeenCalled();
  }
  expect(dbAccesses).toEqual([]);
}

function registerSessionGuardTests() {
  mock.module("@/auth", () => ({ auth: authMock }));
  mock.module("next-intl/server", () => ({ getTranslations: getTranslationsMock }));
  mock.module("next/cache", () => ({ revalidatePath: revalidatePathMock }));
  mock.module("@/db", () => ({
    db: new Proxy(
      {},
      {
        get(_target, property) {
          dbAccesses.push(String(property));
          throw new Error("db must not be used by these tests");
        },
      }
    ),
  }));
  mock.module("@/lib/server/queries/products", () => productQueryMocks);
  mock.module("@/lib/server/queries/sessions", () => sessionQueryMocks);
  mock.module("@/lib/server/queries/sales", () => salesQueryMocks);

  describe("requireSession", () => {
    beforeEach(resetMocks);

    test("rejects a missing session", async () => {
      const { requireSession } = await import("@/lib/auth/require-session");
      await expect(requireSession()).rejects.toThrow("Unauthorized");
    });

    test("rejects a session without a user", async () => {
      authMock.mockResolvedValueOnce({});
      const { requireSession } = await import("@/lib/auth/require-session");
      await expect(requireSession()).rejects.toThrow("Unauthorized");
    });

    test("returns the session for a signed-in user", async () => {
      const session = { user: { email: "cajero@example.com", role: "cashier" } };
      authMock.mockResolvedValueOnce(session);
      const { requireSession } = await import("@/lib/auth/require-session");
      expect<unknown>(await requireSession()).toBe(session);
    });
  });

  // Every export of a "use server" module is a public POST endpoint. Each one
  // must refuse an anonymous caller before validating input or touching data.
  const guardedActions: Record<string, () => Promise<unknown>> = {
    createProduct: async () => (await import("./products")).createProduct({} as never),
    updateProduct: async () => (await import("./products")).updateProduct({} as never),
    deleteProduct: async () => (await import("./products")).deleteProduct({} as never),
    bulkUpdateProducts: async () =>
      (await import("./products")).bulkUpdateProducts({} as never),
    bulkDeleteProducts: async () =>
      (await import("./products")).bulkDeleteProducts({} as never),
    completeSale: async () => (await import("./sales")).completeSale({} as never),
    closeSession: async () => (await import("./sessions")).closeSession({} as never),
    getProductByBarcode: async () =>
      (await import("./product-queries")).getProductByBarcode("750100"),
    getProductByPluCode: async () =>
      (await import("./product-queries")).getProductByPluCode("4011"),
    searchProducts: async () =>
      (await import("./product-queries")).searchProducts("lapiz"),
    getFrequentProducts: async () =>
      (await import("./product-queries")).getFrequentProducts(),
    getProducts: async () => (await import("./product-queries")).getProducts(),
    getPendingProducts: async () =>
      (await import("./product-queries")).getPendingProducts(),
    getOpenSession: async () => (await import("./session-queries")).getOpenSession(),
    getSessionHistory: async () =>
      (await import("./session-queries")).getSessionHistory(),
    getOpenSessionSales: async () =>
      (await import("./session-queries")).getOpenSessionSales(),
  };

  describe("server actions without a session", () => {
    beforeEach(resetMocks);

    for (const [name, callAction] of Object.entries(guardedActions)) {
      test(`${name} rejects before doing any work`, async () => {
        await expect(callAction()).rejects.toThrow("Unauthorized");
        expect(authMock).toHaveBeenCalledTimes(1);
        expectNoWorkDone();
      });
    }
  });

  describe("server actions with a session", () => {
    beforeEach(() => {
      resetMocks();
      authMock.mockResolvedValue({
        user: { email: "cajero@example.com", role: "cashier" },
      });
    });

    test("read actions forward to their query", async () => {
      const { getProductByBarcode } = await import("./product-queries");
      await getProductByBarcode("750100");

      expect(productQueryMocks.getProductByBarcode).toHaveBeenCalledWith("750100");
    });

    test("mutations get past the guard to input validation", async () => {
      const { completeSale } = await import("./sales");
      const result = await completeSale({} as never);

      expect(result.success).toBe(false);
      expect(getTranslationsMock).toHaveBeenCalled();
      expect(dbAccesses).toEqual([]);
    });
  });
}

if (process.env[ISOLATED_TEST_ENV] === "1") {
  registerSessionGuardTests();
} else {
  test("runs server action session guards in an isolated module registry", async () => {
    const child = Bun.spawn({
      cmd: [process.execPath, "test", "--isolate", import.meta.path],
      cwd: process.cwd(),
      env: { ...process.env, [ISOLATED_TEST_ENV]: "1" },
      stderr: "pipe",
      stdout: "pipe",
    });
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ]);
    const output = `${stdout}\n${stderr}`;

    if (exitCode !== 0) {
      throw new Error(`Isolated session guard tests failed:\n${output}`);
    }

    expect(output).toMatch(/\b21 pass\b/);
  });
}
