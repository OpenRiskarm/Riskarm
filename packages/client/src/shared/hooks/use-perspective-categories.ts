import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { fetchPerspectiveCategoriesApi } from "../api/perspective-categories";
import { perspectivesKeys } from "../api/query-keys";
import { toTextOptions } from "../components/combobox-field";

export function usePerspectiveCategoriesQuery(deleted?: "only") {
  return useQuery({
    queryKey: perspectivesKeys.categories(deleted),
    queryFn: () => fetchPerspectiveCategoriesApi(deleted),
  });
}

/** 診断観点・テンプレートのフォームの分類の候補。すべてのスコープの分類を、同じく定義の順に並べる */
export function usePerspectiveCategoryOptions() {
  const { data } = usePerspectiveCategoriesQuery();
  return useMemo(() => toTextOptions(data ?? []), [data]);
}
