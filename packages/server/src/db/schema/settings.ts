import { DEFAULT_REPORT_HEADER } from "@riskarm/shared";
import { integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const settings = sqliteTable("settings", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  reportTitle: text("report_title").notNull().default("脆弱性診断結果_{{domain.name}}"),
  notFoundPrefix: text("not_found_prefix").notNull().default("[未検出]"),
  /** 表紙付きの報告書の作成者の既定値。ドメインごとに上書きできる */
  reportAuthor: text("report_author").notNull().default(""),
  /** 変更は次のログインから適用し、発行済みのトークンの期限は変えない */
  sessionTtlDays: integer("session_ttl_days").notNull().default(7),
  /** 報告書の各ページのヘッダーのロゴ。署名の無い添付 URL */
  reportHeaderLogo: text("report_header_logo"),
  /** ロゴの左端・上端・高さ。帯に対する割合（%） */
  reportHeaderLogoX: real("report_header_logo_x")
    .notNull()
    .default(DEFAULT_REPORT_HEADER.reportHeaderLogoX),
  reportHeaderLogoY: real("report_header_logo_y")
    .notNull()
    .default(DEFAULT_REPORT_HEADER.reportHeaderLogoY),
  reportHeaderLogoHeight: real("report_header_logo_height")
    .notNull()
    .default(DEFAULT_REPORT_HEADER.reportHeaderLogoHeight),
  /** 帯の左から右へのグラデーションの色 */
  reportHeaderColorStart: text("report_header_color_start")
    .notNull()
    .default(DEFAULT_REPORT_HEADER.reportHeaderColorStart),
  reportHeaderColorEnd: text("report_header_color_end")
    .notNull()
    .default(DEFAULT_REPORT_HEADER.reportHeaderColorEnd),
});

export type Setting = typeof settings.$inferSelect;
