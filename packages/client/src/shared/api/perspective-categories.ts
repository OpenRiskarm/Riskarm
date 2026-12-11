import { apiFetch } from "./client";

// 診断観点の分類は、テンプレートの分類の候補にも使うので feature の外に置く

/** deleted が "only" なら削除済みの診断観点の分類（管理者のみ） */
export async function fetchPerspectiveCategoriesApi(deleted?: "only"): Promise<string[]> {
  return apiFetch<string[]>(`/api/perspectives/categories${deleted ? "?deleted=only" : ""}`);
}
