import { beforeEach, describe, expect, mock, test } from "bun:test";
import { type SQL, sql } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

interface CapturedSelect {
  limit?: number;
  orderBy: SQL[];
  where?: SQL;
}

const capturedSelects: CapturedSelect[] = [];

function createSelectBuilder() {
  const captured: CapturedSelect = { orderBy: [] };
  const builder = {
    from() {
      return builder;
    },
    where(condition: SQL | undefined) {
      captured.where = condition;
      return builder;
    },
    orderBy(...columns: SQL[]) {
      captured.orderBy = columns;
      return builder;
    },
    limit(value: number) {
      captured.limit = value;
      return builder;
    },
    offset() {
      return builder;
    },
    // Drizzle builders are thenable. Recording the query here is what the
    // assertions observe, so this mock has to be awaitable too.
    // biome-ignore lint/suspicious/noThenProperty: matches the query builder
    then<TResult1 = unknown[], TResult2 = never>(
      onFulfilled?: ((value: unknown[]) => TResult1 | PromiseLike<TResult1>) | null,
      onRejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ) {
      capturedSelects.push(captured);
      return Promise.resolve([]).then(onFulfilled, onRejected);
    },
  };

  return builder;
}

mock.module("@/db", () => ({
  db: {
    select: () => createSelectBuilder(),
  },
}));

async function searchProducts(
  ...args: Parameters<typeof import("./products").searchProducts>
) {
  const { searchProducts: query } = await import("./products");
  return query(...args);
}

async function getProducts(...args: Parameters<typeof import("./products").getProducts>) {
  const { getProducts: query } = await import("./products");
  return query(...args);
}

const dialect = new PgDialect();

async function captureSearch(query: string) {
  capturedSelects.length = 0;
  await searchProducts(query);
  return dialect.sqlToQuery(capturedSelects[0]?.where as SQL);
}

/** The rows and count queries must always share the same filter. */
async function captureGetProducts(opts: Parameters<typeof getProducts>[0]) {
  capturedSelects.length = 0;
  await getProducts(opts);
  expect(capturedSelects).toHaveLength(2);
  const [rows, total] = capturedSelects.map(({ where }) =>
    where ? dialect.sqlToQuery(where) : undefined
  );
  expect(total).toEqual(rows);
  return rows;
}

function toOrderBySql(columns: SQL[] = []) {
  return dialect.sqlToQuery(sql.join(columns, sql`, `)).sql;
}

/** ILIKE patterns, without the is_active and translate() parameters. */
function getPatterns(params: unknown[] = []) {
  return params.filter(
    (param) => typeof param === "string" && param.startsWith("%")
  ) as string[];
}

/** Same behavior as Postgres translate() for equally long `from` and `to`. */
function translate(value: string, from: string, to: string) {
  return Array.from(value, (char) => {
    const index = from.indexOf(char);
    return index === -1 ? char : to[index];
  }).join("");
}

const nameLike = (from: number) =>
  `translate("products"."name", $${from}, $${from + 1}) ilike $${from + 2}`;

beforeEach(() => {
  capturedSelects.length = 0;
});

describe("searchProducts", () => {
  test("returns every match when no limit is requested", async () => {
    await searchProducts("co");

    expect(capturedSelects.map(({ limit }) => limit)).toEqual([undefined]);
  });

  test("caps the POS typeahead at the requested limit", async () => {
    await searchProducts("co", 50);

    expect(capturedSelects.map(({ limit }) => limit)).toEqual([50]);
  });

  test("ignores a non-positive limit so callers still get the full set", async () => {
    await searchProducts("co", 0);

    expect(capturedSelects.map(({ limit }) => limit)).toEqual([undefined]);
  });

  test("truncates a fractional limit before sending it to the database", async () => {
    await searchProducts("papel", 50.9);

    expect(capturedSelects.map(({ limit }) => limit)).toEqual([50]);
  });

  test("orders by most recently sold, then name, then id", async () => {
    await searchProducts("lapiz", 50);

    expect(toOrderBySql(capturedSelects[0]?.orderBy)).toBe(
      '"products"."last_sold_at" desc nulls last, "products"."name" asc, "products"."id" asc'
    );
  });

  test("returns an empty list for a blank search without querying", async () => {
    await expect(searchProducts("")).resolves.toEqual([]);
    await expect(searchProducts(" \t ", 50)).resolves.toEqual([]);

    expect(capturedSelects).toHaveLength(0);
  });

  test("only searches active products", async () => {
    const { sql: where, params } = await captureSearch("lapiz");

    expect(where).toStartWith('("products"."is_active" = $1 and (');
    expect(params[0]).toBe(true);
  });
});

describe("product search matching", () => {
  test("requires every word in the name, or the whole term in barcode or PLU", async () => {
    const { sql: where, params } = await captureSearch("mae tijeras");

    expect(where).toBe(
      `("products"."is_active" = $1 and ((${nameLike(2)} and ${nameLike(5)})` +
        ' or "products"."barcode" ilike $8 or "products"."plu_code" ilike $9))'
    );
    expect(getPatterns(params)).toEqual([
      "%mae%",
      "%tijeras%",
      "%mae tijeras%",
      "%mae tijeras%",
    ]);
  });

  test("builds the same name conditions for any word order", async () => {
    const first = await captureSearch("mae tijeras");
    const second = await captureSearch("tijeras  mae ");

    expect(second.sql).toBe(first.sql);
    expect(getPatterns(second.params).slice(0, 2).sort()).toEqual(
      getPatterns(first.params).slice(0, 2).sort()
    );
  });

  test("strips accents from the search, treating ñ as n", async () => {
    const plain = await captureSearch("lapiz");
    const patterns = async (query: string) =>
      getPatterns((await captureSearch(query)).params)[0];

    expect(getPatterns(plain.params)[0]).toBe("%lapiz%");
    expect(await patterns("lápiz")).toBe("%lapiz%");
    expect(await patterns("la\u0301piz")).toBe("%lapiz%");
    expect(await patterns("LÁPIZ")).toBe("%LAPIZ%");
    expect(await patterns("piñata")).toBe("%pinata%");
    expect(await patterns("cigüeña")).toBe("%ciguena%");
  });

  test("strips the same accents from the name column", async () => {
    const { params } = await captureSearch("lapiz");
    const [, from, to] = params as [boolean, string, string];

    expect(to).toHaveLength(from.length);
    expect(to).toMatch(/^[a-zA-Z]+$/);
    expect(translate("Lápiz Tamaño PIÑATA", from, to)).toBe("Lapiz Tamano PINATA");
    expect(translate("áéíóúüñ ÁÉÍÓÚÜÑ", from, to)).toBe("aeiouun AEIOUUN");
    expect(translate("Çà et là T/C 100%", from, to)).toBe("Ca et la T/C 100%");
  });

  test.each([
    ["t/c", "%tamano carta%"],
    ["T/C", "%tamano carta%"],
    ["t/o", "%tamano oficio%"],
    ["T/O", "%tamano oficio%"],
  ])("%s also matches the full paper size", async (abbreviation, phrase) => {
    const { sql: where, params } = await captureSearch(`folder ${abbreviation}`);

    expect(where).toContain(`(${nameLike(2)} and (${nameLike(5)} or ${nameLike(8)}))`);
    expect(getPatterns(params).slice(0, 3)).toEqual([
      "%folder%",
      `%${abbreviation}%`,
      phrase,
    ]);
  });

  test("only expands the abbreviation as a whole word", async () => {
    const { params } = await captureSearch("t/color constructor");

    expect(getPatterns(params).slice(0, 2)).toEqual(["%t/color%", "%constructor%"]);
    expect(getPatterns(params)).toHaveLength(4);
  });

  test("matches barcode and PLU against the term exactly as typed", async () => {
    const { params } = await captureSearch("Ñ-750 1");

    expect(getPatterns(params).slice(-2)).toEqual(["%Ñ-750 1%", "%Ñ-750 1%"]);
  });

  test("escapes LIKE wildcards in names, barcodes and PLU codes", async () => {
    const { params } = await captureSearch("100% a_b c\\d");
    const term = "%100\\% a\\_b c\\\\d%";

    expect(getPatterns(params)).toEqual(["%100\\%%", "%a\\_b%", "%c\\\\d%", term, term]);
  });
});

describe("getProducts", () => {
  test("uses the same search condition as searchProducts", async () => {
    for (const search of ["lápiz", "tijeras mae", "folder t/c", "100%_\\"]) {
      const fromSearch = await captureSearch(search);

      expect(await captureGetProducts({ search })).toEqual(fromSearch);
    }
  });

  test("matches a 4-digit search only against the exact PLU code", async () => {
    const query = await captureGetProducts({ search: "1234" });

    expect(query?.sql).toBe(
      '("products"."is_active" = $1 and "products"."plu_code" = $2)'
    );
    expect(query?.params).toEqual([true, "1234"]);
  });

  test("does not filter by a blank search", async () => {
    const unfiltered = await captureGetProducts({});

    expect(unfiltered?.sql).toBe('"products"."is_active" = $1');
    expect(await captureGetProducts({ search: "" })).toEqual(unfiltered);
    expect(await captureGetProducts({ search: "   " })).toEqual(unfiltered);
    expect(
      await captureGetProducts({ includeInactive: true, search: "   " })
    ).toBeUndefined();
  });

  test("keeps the category filter next to the search", async () => {
    const query = await captureGetProducts({ category: "Papel", search: "mae" });

    expect(query?.sql).toEndWith(' and "products"."category" = $7)');
    expect(query?.params.at(-1)).toBe("Papel");
  });

  test("stays in alphabetical order", async () => {
    await getProducts({ search: "lapiz" });

    expect(toOrderBySql(capturedSelects[0]?.orderBy)).toBe(
      '"products"."name" asc, "products"."id" asc'
    );
  });
});
