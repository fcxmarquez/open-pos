// Thin wrapper that exposes only the product queries needed by client components.
// This avoids a module-level "use server" in lib/server/queries/products.ts, which would
// turn every export into a server action.
"use server";

import { PRODUCT_SEARCH_RESULT_LIMIT } from "@/lib/constants/products";
import { requireActionAccess } from "@/lib/server/action-access";
import {
  getFrequentProducts as queryFrequentProducts,
  getProducts as queryGetProducts,
  getPendingProducts as queryPendingProducts,
  getProductByBarcode as queryProductByBarcode,
  getProductByPluCode as queryProductByPluCode,
  searchProducts as querySearchProducts,
} from "@/lib/server/queries/products";

export async function getProductByBarcode(barcode: string) {
  await requireActionAccess("pos");
  return queryProductByBarcode(barcode);
}

export async function getProductByPluCode(pluCode: string) {
  await requireActionAccess("pos");
  return queryProductByPluCode(pluCode);
}

export async function searchProducts(query: string) {
  await requireActionAccess("pos");
  // Cap the interactive search. The catalog agent calls the query directly
  // and still receives every match.
  return querySearchProducts(query, PRODUCT_SEARCH_RESULT_LIMIT);
}

export async function getFrequentProducts(limit?: number) {
  await requireActionAccess("pos");
  return queryFrequentProducts(limit);
}

export async function getProducts(opts?: {
  search?: string;
  category?: string;
  page?: number;
  pageSize?: number;
}) {
  await requireActionAccess("pos");
  return queryGetProducts(opts);
}

export async function getPendingProducts() {
  await requireActionAccess("pos");
  return queryPendingProducts();
}
