import { matchesDomainAttributes } from "@riskarm/shared";

export const UNCATEGORIZED = "未分類";

interface GroupableItem {
  label: string;
  /** 対象メソッドなどの補足。検索で照合する */
  detail?: string;
  category: string;
  attributeIds: readonly number[];
}

export interface CategoryGroup<T> {
  category: string;
  items: T[];
}

export interface DomainMatchGroups<T> {
  /** ドメインの属性に該当する（属性の無い共通の項目を含む） */
  matched: CategoryGroup<T>[];
  unmatched: CategoryGroup<T>[];
}

/**
 * 診断観点やテンプレートを、検索語に一致するものに限定し、ドメインに該当するものとしないものに分けて分類ごとにまとめる。
 * 検索語は題名・分類・補足に一致させる。分類は categoryOrder の順、そこに無い分類は後ろに入力の順で並べる。
 * ドメインの属性が不明（null。取得の失敗など）なら、すべてを matched に入れる。
 *
 * @example
 * const { matched, unmatched } = groupByDomainMatch(perspectives, domain.attributeIds, search);
 */
export function groupByDomainMatch<T extends GroupableItem>(
  items: readonly T[],
  domainAttributeIds: readonly number[] | null,
  search = "",
  categoryOrder: readonly string[] = [],
): DomainMatchGroups<T> {
  const keyword = search.trim().toLowerCase();
  const matched = new Map<string, T[]>();
  const unmatched = new Map<string, T[]>();
  for (const category of categoryOrder) {
    matched.set(category, []);
    unmatched.set(category, []);
  }
  for (const item of items) {
    const category = item.category || UNCATEGORIZED;
    if (
      keyword &&
      !`${item.label} ${category} ${item.detail ?? ""}`.toLowerCase().includes(keyword)
    )
      continue;
    const groups =
      domainAttributeIds === null || matchesDomainAttributes(item.attributeIds, domainAttributeIds)
        ? matched
        : unmatched;
    groups.set(category, [...(groups.get(category) ?? []), item]);
  }
  const toGroups = (groups: Map<string, T[]>) =>
    [...groups]
      .filter(([, grouped]) => grouped.length > 0)
      .map(([category, grouped]) => ({ category, items: grouped }));
  return { matched: toGroups(matched), unmatched: toGroups(unmatched) };
}
