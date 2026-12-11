import {
  calculateRiskLevel,
  type PerspectiveImportResponse,
  perspectiveTransferKey,
  perspectiveTransferSchema,
} from "@riskarm/shared";
import { sql } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { stripAttachmentSignaturesInRecord } from "../../shared/attachment-signing";
import { runBatch } from "../../shared/batch";
import { d1ValueTooLargeError, importBodyLimit } from "../../shared/import-limit";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

/**
 * ファイル内で重複の判定のキーが同じ項目は先の項目だけを残す。
 * 1つの INSERT…SELECT の中では先に登録した行が NOT IN の判定に入らないため、ここで除く
 */
const firstByKey = <T>(items: T[], keyOf: (item: T) => string): T[] => {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = keyOf(item);
    return !seen.has(key) && seen.add(key);
  });
};

/**
 * 項目の属性名の配列を、名前が一致する属性（大文字・小文字を区別しない）の id の JSON 配列にする。
 * 無い名前は除き、同じ属性を指す名前は最初の位置に1つだけ残す
 */
const attributeIdsByName = sql`(
  SELECT json_group_array(id) FROM (
    SELECT attributes.id FROM json_each(item.value, '$.attributes') AS name
    JOIN attributes ON attributes.name = name.value COLLATE NOCASE
    GROUP BY attributes.id
    ORDER BY min(name.key)
  )
)`;

/**
 * 診断観点とテンプレートのファイルをインポートする。既にあるタイトル（診断観点は削除されていないグローバルのもので、対象も同じもの）のものは追加せず skipped に数える。
 * 診断観点はグローバルとして追加し、既定のテンプレートはタイトルが一致するもののうち id の小さいものにする
 */
export const importPerspectivesHandler = factory.createHandlers(
  importBodyLimit(),
  zValidator("json", perspectiveTransferSchema),
  async (c) => {
    const db = c.get("db");
    const file = c.req.valid("json");
    // 署名付きURLがそのまま保存されると期限切れで画像が壊れるため、素のURLへ戻す
    const templates = firstByKey(file.templates, ({ title }) => title).map((template) => ({
      ...stripAttachmentSignaturesInRecord(template),
      riskLevel: calculateRiskLevel(template.severity, template.feasibility),
    }));
    const perspectives = firstByKey(file.perspectives, perspectiveTransferKey).map(
      stripAttachmentSignaturesInRecord,
    );
    const templatesPayload = JSON.stringify(templates);
    const perspectivesPayload = JSON.stringify(perspectives);
    const tooLarge =
      d1ValueTooLargeError(templatesPayload) ?? d1ValueTooLargeError(perspectivesPayload);
    if (tooLarge) {
      return c.json({ error: tooLarge }, 400);
    }
    const now = new Date().toISOString();

    // 配列を JSON 1つでバインドし、件数に関わらず1文ずつで登録する（D1 のバインド上限は100）。
    // 重複の判定と既定のテンプレートは相関しない副問い合わせで引き、読む行数を表の行数程度に抑える。
    // 削除済みのテンプレートは重複にも既定のテンプレートにも数えない（一覧と選択肢に出ないため）。
    // 診断観点の文は同じ batch で先に登録したテンプレートを既定のテンプレートに使える
    const [createdTemplates, createdPerspectives] = await runBatch(db, [
      db.all<{ id: number }>(sql`
        INSERT INTO finding_templates
          (title, category, severity, feasibility, risk_level, severity_reason, feasibility_reason,
           description, reproduction_steps, solutions, other_remarks, "references", not_found, attribute_ids)
        SELECT
          json_extract(item.value, '$.title'),
          json_extract(item.value, '$.category'),
          json_extract(item.value, '$.severity'),
          json_extract(item.value, '$.feasibility'),
          json_extract(item.value, '$.riskLevel'),
          json_extract(item.value, '$.severityReason'),
          json_extract(item.value, '$.feasibilityReason'),
          json_extract(item.value, '$.description'),
          json_extract(item.value, '$.reproductionSteps'),
          json_extract(item.value, '$.solutions'),
          json_extract(item.value, '$.otherRemarks'),
          json_extract(item.value, '$.references'),
          json_extract(item.value, '$.notFound'),
          ${attributeIdsByName}
        FROM json_each(${templatesPayload}) AS item
        WHERE json_extract(item.value, '$.title') NOT IN (SELECT title FROM finding_templates WHERE deleted = 0)
        RETURNING id
      `),
      // 重複の判定はプレビューの判定（グローバルの有効な診断観点の選択肢）とそろえる
      db.all<{ id: number }>(sql`
        INSERT INTO perspectives
          (title, category, description, procedure, remediation, "references", target, applies_to_methods,
           attribute_ids, default_template_id, domain_id, sort_order, deleted, created_at, updated_at)
        SELECT
          json_extract(item.value, '$.title'),
          json_extract(item.value, '$.category'),
          json_extract(item.value, '$.description'),
          json_extract(item.value, '$.procedure'),
          json_extract(item.value, '$.remediation'),
          json_extract(item.value, '$.references'),
          json_extract(item.value, '$.target'),
          json_extract(item.value, '$.appliesToMethods'),
          ${attributeIdsByName},
          template.id,
          NULL,
          json_extract(item.value, '$.sortOrder'),
          0, ${now}, ${now}
        FROM json_each(${perspectivesPayload}) AS item
        LEFT JOIN (SELECT title, min(id) AS id FROM finding_templates WHERE deleted = 0 GROUP BY title) AS template
          ON template.title = json_extract(item.value, '$.defaultTemplate')
        WHERE (json_extract(item.value, '$.target'), json_extract(item.value, '$.title')) NOT IN
          (SELECT target, title FROM perspectives WHERE domain_id IS NULL AND deleted = 0)
        RETURNING id
      `),
    ]);

    return c.json<PerspectiveImportResponse>(
      {
        templates: {
          created: createdTemplates.length,
          skipped: file.templates.length - createdTemplates.length,
        },
        perspectives: {
          created: createdPerspectives.length,
          skipped: file.perspectives.length - createdPerspectives.length,
        },
      },
      201,
    );
  },
);
