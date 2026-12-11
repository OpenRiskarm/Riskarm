import { stripAttachmentSignatures } from "@riskarm/shared";
import type React from "react";

/** 一覧の項目の差分で、追加・削除を見分けるキーと表示 */
export interface DiffListItem {
  key: string;
  label: React.ReactNode;
}

interface FieldBase {
  /** サーバーの changedFields のキー */
  key: string;
  label: string;
}

/**
 * バージョンの比較に出す項目。text は行と文字の差分、value は変更前と変更後の値、list は追加・削除した項目で示す
 *
 * @example
 * const fields: RevisionField<DomainRevisionSnapshot>[] = [
 *   { kind: "text", key: "name", label: "ドメイン名", text: (s) => s.name },
 *   { kind: "value", key: "url", label: "URL", value: (s) => s.url, render: (s) => s.url || "-" },
 * ];
 */
export type RevisionField<S> = FieldBase &
  (
    | { kind: "text"; text: (snapshot: S) => string }
    | {
        kind: "value";
        /** 比べる値 */
        value: (snapshot: S) => unknown;
        render: (snapshot: S) => React.ReactNode;
      }
    | { kind: "list"; items: (snapshot: S) => DiffListItem[] }
  );

/**
 * 比べて表示する文章。添付の URL の署名は取得のたびに変わるので取り除く
 */
export const fieldText = <S>(field: RevisionField<S> & { kind: "text" }, snapshot: S): string =>
  stripAttachmentSignatures(field.text(snapshot)) ?? "";

const comparable = <S>(field: RevisionField<S>, snapshot: S): unknown => {
  if (field.kind === "text") return fieldText(field, snapshot);
  if (field.kind === "value") return field.value(snapshot);
  return field.items(snapshot).map((item) => item.key);
};

/** 2 つのバージョンで項目の値が違うか */
export function fieldChanged<S>(field: RevisionField<S>, before: S, after: S): boolean {
  return JSON.stringify(comparable(field, before)) !== JSON.stringify(comparable(field, after));
}

/** 一覧の項目のうち、相手のバージョンに無いもの（削除・追加した項目） */
export function listDifference(items: readonly DiffListItem[], other: readonly DiffListItem[]) {
  const otherKeys = new Set(other.map((item) => item.key));
  return new Set(items.filter((item) => !otherKeys.has(item.key)).map((item) => item.key));
}
