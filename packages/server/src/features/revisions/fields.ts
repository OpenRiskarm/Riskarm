import {
  authzTargetValues,
  DEFAULT_REPORT_SECTIONS,
  feasibilityValues,
  findingStatusValues,
  type RevisionEntity,
  reportLayoutValues,
  reportSectionSchema,
  severityValues,
  storedReferencesSchema,
} from "@riskarm/shared";
import { type SQL, type SQLWrapper, sql } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { z } from "zod";
import { domains, findings, findingTemplates } from "../../db/schema";

/**
 * バージョンに残す項目の、今の値を表す SQL 式。kind で JSON の値への変換と、新しい値との比べ方（record.ts）が変わる。
 * value はそのまま、boolean は 0/1 の列、json は JSON の文字列を持つ列や式
 */
export interface RevisionField {
  kind: "value" | "boolean" | "json";
  expr: SQLWrapper;
}

const value = (expr: SQLWrapper): RevisionField => ({ kind: "value", expr });
const boolean = (expr: SQLWrapper): RevisionField => ({ kind: "boolean", expr });
const json = (expr: SQLWrapper): RevisionField => ({ kind: "json", expr });

/** 今の値を、バージョンの JSON に入れる値にする */
export function fieldJson({ kind, expr }: RevisionField): SQL {
  if (kind === "boolean") return sql`json(CASE WHEN ${expr} THEN 'true' ELSE 'false' END)`;
  if (kind === "json") return sql`json(${expr})`;
  return sql`${expr}`;
}

// 紐づけは並び順を保つため、並べた副問い合わせを json_group_array に渡す
const findingLocationsJson = sql`(SELECT json_group_array(json_object('endpointId', endpoint_id, 'parameter', parameter, 'roleId', role_id, 'target', target)) FROM (SELECT endpoint_id, parameter, role_id, target FROM finding_locations WHERE finding_id = ${findings.id} ORDER BY sort_order, id))`;
// 診断項目の紐づけには順が無いので id 順にする
const findingTestItemIdsJson = sql`(SELECT json_group_array(test_item_id) FROM (SELECT test_item_id FROM finding_test_items WHERE finding_id = ${findings.id} ORDER BY test_item_id))`;
const findingFlowIdsJson = sql`(SELECT json_group_array(flow_id) FROM (SELECT flow_id FROM finding_flows WHERE finding_id = ${findings.id} ORDER BY sort_order))`;

const findingFields = {
  title: value(findings.title),
  notFound: boolean(findings.notFound),
  severity: value(findings.severity),
  feasibility: value(findings.feasibility),
  severityReason: value(findings.severityReason),
  feasibilityReason: value(findings.feasibilityReason),
  description: value(findings.description),
  reproductionSteps: json(findings.reproductionSteps),
  solutions: value(findings.solutions),
  otherRemarks: value(findings.otherRemarks),
  references: json(findings.references),
  locations: json(findingLocationsJson),
  testItemIds: json(findingTestItemIdsJson),
  flowIds: json(findingFlowIdsJson),
  status: value(findings.status),
  assignedUserId: value(findings.assignedUserId),
  reviewerUserId: value(findings.reviewerUserId),
  deleted: boolean(findings.deleted),
};

const templateFields = {
  title: value(findingTemplates.title),
  notFound: boolean(findingTemplates.notFound),
  severity: value(findingTemplates.severity),
  feasibility: value(findingTemplates.feasibility),
  severityReason: value(findingTemplates.severityReason),
  feasibilityReason: value(findingTemplates.feasibilityReason),
  description: value(findingTemplates.description),
  reproductionSteps: json(findingTemplates.reproductionSteps),
  solutions: value(findingTemplates.solutions),
  otherRemarks: value(findingTemplates.otherRemarks),
  references: json(findingTemplates.references),
  category: value(findingTemplates.category),
  attributeIds: json(findingTemplates.attributeIds),
  deleted: boolean(findingTemplates.deleted),
};

const domainFields = {
  name: value(domains.name),
  description: value(domains.description),
  url: value(domains.url),
  startDate: value(domains.startDate),
  endDate: value(domains.endDate),
  surveyItems: json(domains.surveyItems),
  attributeIds: json(domains.attributeIds),
  reportLayout: value(domains.reportLayout),
  reportAuthor: value(domains.reportAuthor),
  // null は既定の構成。既定と同じ構成を初めて保存しただけでは変わったとみなさないよう、既定の構成として扱う
  reportSections: json(
    sql`coalesce(${domains.reportSections}, ${JSON.stringify(DEFAULT_REPORT_SECTIONS)})`,
  ),
  deleted: boolean(domains.deleted),
};

const contentFields = {
  title: z.string(),
  notFound: z.boolean(),
  severity: z.enum(severityValues),
  feasibility: z.enum(feasibilityValues),
  severityReason: z.string(),
  feasibilityReason: z.string(),
  description: z.string(),
  reproductionSteps: z.array(z.string()),
  solutions: z.string(),
  otherRemarks: z.string(),
  // 記録を始める前の行には旧形式の参考文献が残っていることがある
  references: storedReferencesSchema,
};

// 項目を加えるときは、それより前の full の行に無い項目の既定値をここで与える
const storedFindingSchema = z.object({
  ...contentFields,
  locations: z.array(
    z.object({
      endpointId: z.number().int(),
      parameter: z.string(),
      roleId: z.number().int().nullable(),
      target: z.enum(authzTargetValues),
    }),
  ),
  testItemIds: z.array(z.number().int()),
  flowIds: z.array(z.number().int()),
  status: z.enum(findingStatusValues),
  assignedUserId: z.number().int().nullable(),
  reviewerUserId: z.number().int().nullable(),
  deleted: z.boolean(),
});

const storedTemplateSchema = z.object({
  ...contentFields,
  category: z.string(),
  attributeIds: z.array(z.number().int()),
  // 論理削除を加える前に記録した更新履歴には無い
  deleted: z.boolean().default(false),
});

const storedDomainSchema = z.object({
  name: z.string(),
  description: z.string(),
  url: z.string(),
  startDate: z.string(),
  endDate: z.string(),
  surveyItems: z.array(z.string()),
  attributeIds: z.array(z.number().int()),
  reportLayout: z.enum(reportLayoutValues),
  reportAuthor: z.string().nullable(),
  reportSections: z.array(reportSectionSchema).nullable(),
  deleted: z.boolean(),
});

export type StoredFinding = z.infer<typeof storedFindingSchema>;
export type StoredTemplate = z.infer<typeof storedTemplateSchema>;
export type StoredDomain = z.infer<typeof storedDomainSchema>;

type VersionedTable = SQLiteTable & { id: SQLiteColumn; version: SQLiteColumn };

/** 対象ごとの表・項目・組み立てたバージョンの検証 */
export const revisionTargets = {
  finding: { table: findings, fields: findingFields, schema: storedFindingSchema },
  template: { table: findingTemplates, fields: templateFields, schema: storedTemplateSchema },
  domain: { table: domains, fields: domainFields, schema: storedDomainSchema },
} satisfies Record<
  RevisionEntity,
  { table: VersionedTable; fields: Record<string, RevisionField>; schema: z.ZodType }
>;

export type RevisionFieldKey<E extends RevisionEntity> =
  keyof (typeof revisionTargets)[E]["fields"];
export type StoredSnapshot<E extends RevisionEntity> = z.infer<
  (typeof revisionTargets)[E]["schema"]
>;

// D1 は SQL の関数に渡せる引数を 32 個までにする。json_object はキーと値で 2 個ずつ使うので 16 組まで、
// 続きは json_insert（JSON と、パスと値で 2 個ずつ）に 15 組ずつ渡す
const PAIRS_PER_OBJECT = 16;
const PAIRS_PER_INSERT = 15;

/**
 * キーと値の組から JSON のオブジェクトを作る式。キーはコードの定数だけを渡す（SQL に埋め込む）。
 * json_patch は値が null のキーを除くので使わない
 */
export function jsonObjectOf(pairs: readonly (readonly [key: string, value: SQL])[]): SQL {
  const chunk = (from: number, to: number, path: (key: string) => string) =>
    sql.join(
      pairs.slice(from, to).map(([key, value]) => sql`${sql.raw(`'${path(key)}'`)}, ${value}`),
      sql`, `,
    );
  let object = sql`json_object(${chunk(0, PAIRS_PER_OBJECT, (key) => key)})`;
  for (let from = PAIRS_PER_OBJECT; from < pairs.length; from += PAIRS_PER_INSERT) {
    object = sql`json_insert(${object}, ${chunk(from, from + PAIRS_PER_INSERT, (key) => `$.${key}`)})`;
  }
  return object;
}
