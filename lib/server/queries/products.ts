import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { db } from "@/db";
import { products, saleItems } from "@/db/schema";
import { PLU_CODE_REGEX, PRODUCTS_PAGE_SIZE } from "@/lib/constants/products";
import type { Category } from "@/lib/store";

// biome-ignore lint/security/noSecrets: a list of letters, not a secret
const ACCENTED_LOWERCASE = "áàâäãåéèêëíìîïóòôöõúùûüñçýÿ";
const ACCENTED_LETTERS = ACCENTED_LOWERCASE + ACCENTED_LOWERCASE.toUpperCase();
// translate() maps by position, so this must stay one letter per accented letter.
const PLAIN_LETTERS = stripAccents(ACCENTED_LETTERS);

// Search words that also match a longer phrase in the name (without accents).
const SEARCH_ABBREVIATIONS = new Map([
  ["t/c", "tamano carta"],
  ["t/o", "tamano oficio"],
]);

function normalizePaginationValue(
  value: number | undefined,
  fallback: number,
  max: number
) {
  const numericValue = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(numericValue)) {
    return fallback;
  }

  const normalized = Math.trunc(numericValue);
  if (normalized < 1) {
    return 1;
  }

  return Math.min(normalized, max);
}

function buildContainsPattern(rawValue: string): string {
  const escapedValue = rawValue.replace(/[\\%_]/g, "\\$&");
  return `%${escapedValue}%`;
}

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Matches products whose name contains every word of the search, in any order
 * and ignoring case and accents, or whose barcode or PLU code contains the
 * whole search as typed. Returns undefined for a blank search.
 */
function buildSearchCondition(search: string): SQL | undefined {
  const words = stripAccents(search).split(/\s+/).filter(Boolean);
  if (words.length === 0) {
    return undefined;
  }

  const plainName = sql`translate(${products.name}, ${ACCENTED_LETTERS}, ${PLAIN_LETTERS})`;
  const wordConditions = words.map((word) => {
    const phrase = SEARCH_ABBREVIATIONS.get(word.toLowerCase());
    return or(
      ilike(plainName, buildContainsPattern(word)),
      phrase ? ilike(plainName, buildContainsPattern(phrase)) : undefined
    );
  });

  const term = buildContainsPattern(search);
  return or(
    and(...wordConditions),
    ilike(products.barcode, term),
    ilike(products.pluCode, term)
  );
}

export async function getProducts(opts?: {
  search?: string;
  category?: string;
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}) {
  const pageSize = normalizePaginationValue(opts?.pageSize, PRODUCTS_PAGE_SIZE, 200);
  const maxPage = Math.floor(Number.MAX_SAFE_INTEGER / pageSize) + 1;
  const page = normalizePaginationValue(opts?.page, 1, maxPage);
  const offset = (page - 1) * pageSize;
  const conditions = [];

  if (!opts?.includeInactive) {
    conditions.push(eq(products.isActive, true));
  }

  if (opts?.search) {
    conditions.push(
      PLU_CODE_REGEX.test(opts.search)
        ? eq(products.pluCode, opts.search)
        : buildSearchCondition(opts.search)
    );
  }

  if (opts?.category) {
    conditions.push(eq(products.category, opts.category));
  }

  const where = conditions.length > 0 ? and(...conditions) : undefined;
  const [rows, totalRows] = await Promise.all([
    db
      .select()
      .from(products)
      .where(where)
      .orderBy(asc(products.name), asc(products.id))
      .limit(pageSize)
      .offset(offset),
    db
      .select({
        total: count(products.id),
      })
      .from(products)
      .where(where),
  ]);

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return {
    rows,
    total,
    page,
    pageSize,
    totalPages,
    hasPreviousPage: page > 1,
    hasNextPage: page < totalPages,
  };
}

export async function getProductByBarcode(barcode: string) {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.barcode, barcode), eq(products.isActive, true)))
    .limit(1);

  return product ?? null;
}

export async function getProductByPluCode(pluCode: string) {
  const [product] = await db
    .select()
    .from(products)
    .where(and(eq(products.pluCode, pluCode), eq(products.isActive, true)))
    .limit(1);

  return product ?? null;
}

export async function searchProducts(query: string, limit?: number) {
  const searchCondition = buildSearchCondition(query);
  if (!searchCondition) {
    return [];
  }

  // Leading-wildcard ILIKE cannot use the btree indexes, so short queries
  // match most of the catalog. Measured on the development branch: "co"
  // returns 2,636 active products (~39KB of tuples) in ~30ms of SQL, then the
  // POS typeahead renders every row. Pass a limit to keep that response to
  // the N most recently sold matches, so the cap drops products that don't
  // sell. Omit it when a caller needs the full match set.
  const statement = db
    .select()
    .from(products)
    .where(and(eq(products.isActive, true), searchCondition))
    .orderBy(
      sql`${products.lastSoldAt} desc nulls last`,
      asc(products.name),
      asc(products.id)
    );

  if (limit === undefined || !Number.isFinite(limit) || limit < 1) {
    return statement;
  }

  return statement.limit(Math.trunc(limit));
}

export async function getFrequentProducts(limit = 12) {
  const rows = await db
    .select({
      productId: saleItems.productId,
      totalSold: count(saleItems.id).as("total_sold"),
    })
    .from(saleItems)
    .where(isNotNull(saleItems.productId))
    .groupBy(saleItems.productId)
    .orderBy(desc(sql`total_sold`))
    .limit(limit);

  if (rows.length === 0) return [];

  const ids = rows.map((r) => r.productId!);

  const productRows = await db
    .select()
    .from(products)
    .where(and(eq(products.isActive, true), inArray(products.id, ids)));

  const orderMap = new Map(ids.map((id, i) => [id, i]));
  return productRows.sort(
    (a, b) => (orderMap.get(a.id) ?? 0) - (orderMap.get(b.id) ?? 0)
  );
}

export async function barcodeExists(
  barcode: string,
  excludeId?: string
): Promise<boolean> {
  const whereClause = excludeId
    ? and(eq(products.barcode, barcode), ne(products.id, excludeId))
    : eq(products.barcode, barcode);

  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(whereClause)
    .limit(1);

  return existing.length > 0;
}

export async function pluCodeExists(
  pluCode: string,
  excludeId?: string
): Promise<boolean> {
  const whereClause = excludeId
    ? and(eq(products.pluCode, pluCode), ne(products.id, excludeId))
    : eq(products.pluCode, pluCode);

  const existing = await db
    .select({ id: products.id })
    .from(products)
    .where(whereClause)
    .limit(1);

  return existing.length > 0;
}

export async function getPendingProducts() {
  return db
    .select()
    .from(products)
    .where(
      and(isNotNull(products.barcode), isNull(products.name), eq(products.isActive, true))
    )
    .orderBy(desc(products.createdAt));
}

export interface BulkProductUpdates {
  price?: number;
  costPrice?: number | null;
  category?: Category;
}

export async function bulkUpdateProducts(ids: string[], updates: BulkProductUpdates) {
  if (ids.length === 0) {
    return 0;
  }

  const updateData: Partial<typeof products.$inferInsert> = {
    updatedAt: new Date(),
  };

  if (updates.price !== undefined) {
    updateData.price = updates.price.toFixed(2);
  }

  if (updates.costPrice !== undefined) {
    updateData.costPrice =
      updates.costPrice === null ? null : updates.costPrice.toFixed(2);
  }

  if (updates.category !== undefined) {
    updateData.category = updates.category;
  }

  if (Object.keys(updateData).length === 1) {
    return 0;
  }

  const updated = await db
    .update(products)
    .set(updateData)
    .where(and(eq(products.isActive, true), inArray(products.id, ids)))
    .returning({ id: products.id });

  return updated.length;
}

export async function bulkDeleteProducts(ids: string[]): Promise<number> {
  if (ids.length === 0) {
    return 0;
  }

  const deleted = await db
    .update(products)
    .set({
      isActive: false,
      updatedAt: new Date(),
    })
    .where(and(eq(products.isActive, true), inArray(products.id, ids)))
    .returning({ id: products.id });

  return deleted.length;
}
