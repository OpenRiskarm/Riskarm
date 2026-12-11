import { type Reference, storedReferencesSchema } from "@riskarm/shared";
import { customType } from "drizzle-orm/sqlite-core";

/** 例外に付ける保存値の長さ。全文を載せるとログが読めなくなる */
const VALUE_PREVIEW_LENGTH = 200;

/**
 * 参考文献の JSON 列。読むたびに旧形式（URL 文字列の配列）を構造化した形に変換するので、
 * 取得・部分更新・報告書のどの経路でも旧データが混ざらない。
 *
 * @param table 読めなかったときの例外に載せるテーブル名
 */
export const referencesColumn = (table: string) =>
  customType<{ data: Reference[]; driverData: string }>({
    dataType: () => "text",
    toDriver: (value) => JSON.stringify(value),
    fromDriver: (value) => {
      try {
        return storedReferencesSchema.parse(JSON.parse(value));
      } catch (error) {
        throw new Error(
          `${table}.references を読み込めませんでした: ${String(value).slice(0, VALUE_PREVIEW_LENGTH)}`,
          { cause: error },
        );
      }
    },
  })("references")
    .notNull()
    .$defaultFn(() => []);
