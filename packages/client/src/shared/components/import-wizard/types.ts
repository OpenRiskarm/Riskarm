import type React from "react";

/**
 * 見出しのある表形式（CSV など）の読み取り結果。
 * 見出しから項目が分からない列（mapping が null）だけ、ユーザーが項目を割り当てる。
 */
export interface MappedColumns<TDraft> {
  headers: string[];
  /** 列ごとの割当先の項目。インポートしない列は null */
  mapping: (string | null)[];
  /** 割当先にできる項目 */
  fields: readonly { id: string; label: string }[];
  build: (mapping: (string | null)[]) => TDraft[];
}

/** インポートの形式が読み取りの段階で除外した項目の件数（理由ごと） */
export interface ExcludedCount {
  reason: string;
  count: number;
}

export interface ParsedRows<TDraft> {
  rows: TDraft[];
  excluded?: ExcludedCount[];
}

/**
 * 理由ごとに除外した件数を数える。除外した項目は詳細を console.warn に残す。
 *
 * @example
 * const excluded = new ExclusionCounter();
 * excluded.add("静的リソース", entry);
 * return { rows, excluded: excluded.list() };
 */
export class ExclusionCounter {
  private readonly counts = new Map<string, number>();

  add(reason: string, detail: unknown): void {
    console.warn(`インポートから除外しました（${reason}）`, detail);
    this.counts.set(reason, (this.counts.get(reason) ?? 0) + 1);
  }

  list(): ExcludedCount[] {
    return [...this.counts].map(([reason, count]) => ({ reason, count }));
  }
}

/**
 * インポートの形式。detect は内容だけで判定する（拡張子は当てにならない）。
 * parse は読めない内容なら理由付きの Error を投げる。
 */
export interface ImportFormat<TDraft, TId extends string = string> {
  id: TId;
  label: string;
  /** ファイル選択の accept 属性に並べる拡張子 */
  accept: string;
  detect: (text: string) => boolean;
  parse: (text: string) => Promise<ParsedRows<TDraft> | MappedColumns<TDraft>>;
}

/** プレビューの列。editable の列は文字列の項目で、セルで直接直せる */
export interface ImportColumn<TDraft> {
  id: Extract<keyof TDraft, string>;
  header: string;
  editable?: boolean;
  /** 並べ替えでの値の順（HTTP メソッドなど）。省略すると文字列として並べる */
  order?: readonly string[];
  /** editable でない列の表示 */
  render?: (draft: TDraft) => React.ReactNode;
  className?: string;
}

export interface ImportResult {
  created: number;
  /** サーバーが重複として登録しなかった件数 */
  skipped?: number;
}
