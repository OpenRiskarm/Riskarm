import type { RevisionEntity, SyncRowKind } from "@riskarm/shared";
import { parseRecordFile, type RecordFile, serializeRecordFile } from "./format";

/** 同期先のファイルにする 1 件。fields は kind の meta と body の項目 */
export interface SyncRecord {
  /** key を持つ種類（認可のセル）は undefined */
  id?: number;
  /** 楽観ロックのバージョン。バージョンを持たない種類は undefined */
  version?: number;
  /** パスに含める所属ドメイン。ドメインに属さない種類は undefined */
  domainId?: number;
  fields: Record<string, unknown>;
  /** 編集できない項目（作成日時など） */
  readOnly?: Record<string, unknown>;
}

/** 種類ごとのファイルの定義。項目の順はファイルに書く順 */
export interface Kind {
  name: string;
  /** パスの形。{domainId} と {id} を置き換える */
  path: string;
  /** frontmatter に書く、編集できる項目 */
  meta: readonly string[];
  /** 本文に書く項目。list は文字列の配列で、区切りを項目ごとに繰り返す */
  body: Readonly<Record<string, "text" | "list">>;
  /** frontmatter に書く、編集できない項目 */
  readOnly: readonly string[];
  /** バージョンの記録を持たない種類の、同期の API の名前 */
  rows?: SyncRowKind;
  /**
   * ID を持たない種類の、対象を決める項目。ファイル名を「値-値-値」にし、ファイルの中には書かない。
   * 最後の項目だけが数字でない値を取れる
   */
  key?: readonly string[];
  /** key の項目が指す、同じドメインの種類。項目名 → 種類の名前。送信の前に、指す先のファイルがあることを確かめる */
  keyParents?: Readonly<Record<string, string>>;
}

const findingContent = {
  severityReason: "text",
  feasibilityReason: "text",
  description: "text",
  reproductionSteps: "list",
  solutions: "text",
  otherRemarks: "text",
} as const;

/** バージョンを持つ種類。バージョンの対象の名前で引く */
export const revisionKinds: Record<RevisionEntity, Kind> = {
  finding: {
    name: "finding",
    path: "domains/{domainId}/findings/{id}.md",
    meta: [
      "title",
      "notFound",
      "severity",
      "feasibility",
      "status",
      "assignedUserId",
      "reviewerUserId",
      "locations",
      "testItemIds",
      "flowIds",
      "references",
    ],
    body: findingContent,
    readOnly: ["createdAt", "riskLevel"],
  },
  template: {
    name: "template",
    path: "templates/{id}.md",
    meta: [
      "title",
      "category",
      "attributeIds",
      "notFound",
      "severity",
      "feasibility",
      "references",
    ],
    body: findingContent,
    readOnly: [],
  },
  domain: {
    name: "domain",
    path: "domains/{id}/domain.md",
    meta: [
      "name",
      "url",
      "startDate",
      "endDate",
      "surveyItems",
      "attributeIds",
      "reportLayout",
      "reportAuthor",
      "reportSections",
    ],
    body: { description: "text" },
    readOnly: ["createdAt"],
  },
};

/** バージョンの記録を持たない種類。取得のたびに全件を読み、変更を 1 コミットにまとめる */
export const plainKinds: readonly Kind[] = [
  {
    name: "endpoint",
    rows: "endpoints",
    path: "domains/{domainId}/endpoints/{id}.md",
    meta: ["method", "origin", "path", "parameters", "assigneeUserId", "authzSplit"],
    body: { description: "text" },
    readOnly: ["source"],
  },
  {
    name: "flow",
    rows: "flows",
    path: "domains/{domainId}/flows/{id}.md",
    meta: ["name", "steps"],
    body: { description: "text" },
    readOnly: [],
  },
  {
    name: "testItem",
    rows: "test-items",
    path: "domains/{domainId}/test-items/{id}.md",
    meta: ["progress", "result", "assigneeUserId"],
    body: { note: "text" },
    readOnly: ["endpointId", "flowId", "perspectiveId"],
  },
  {
    name: "role",
    rows: "roles",
    path: "domains/{domainId}/roles/{id}.md",
    meta: ["name", "sortOrder"],
    body: {},
    readOnly: [],
  },
  {
    name: "authzCell",
    rows: "authz-cells",
    path: "domains/{domainId}/authz/{id}.md",
    key: ["endpointId", "roleId", "target"],
    keyParents: { endpointId: "endpoint", roleId: "role" },
    meta: ["expected", "actual"],
    body: { note: "text" },
    readOnly: [],
  },
  {
    name: "credential",
    rows: "credentials",
    path: "domains/{domainId}/credentials/{id}.md",
    meta: ["username", "password", "roleId", "userIds"],
    body: { note: "text" },
    readOnly: [],
  },
  {
    name: "scanRun",
    rows: "scan-runs",
    path: "domains/{domainId}/scan-runs/{id}.md",
    meta: ["tool", "executedAt", "endpointIds"],
    body: { command: "text", note: "text" },
    readOnly: ["createdByUserId", "files"],
  },
  {
    name: "perspective",
    rows: "perspectives",
    path: "perspectives/{id}.md",
    meta: [
      "title",
      "category",
      "target",
      "domainId",
      "appliesToMethods",
      "attributeIds",
      "defaultTemplateId",
      "sortOrder",
      "references",
    ],
    body: { description: "text", procedure: "text", remediation: "text" },
    readOnly: [],
  },
  {
    name: "attribute",
    rows: "attributes",
    path: "attributes/{id}.md",
    meta: ["name"],
    body: {},
    readOnly: [],
  },
];

export const kinds: readonly Kind[] = [...Object.values(revisionKinds), ...plainKinds];

/** ファイル名にする名前。ID、または key の値を - でつないだもの */
export function recordName(kind: Kind, record: Pick<SyncRecord, "id" | "fields">): string {
  return kind.key ? kind.key.map((field) => record.fields[field]).join("-") : String(record.id);
}

export function recordPath(kind: Kind, { name, domainId }: { name: string; domainId?: number }) {
  // 名前に $ があっても置換の記法として扱わないよう、関数で渡す
  return kind.path.replace("{domainId}", String(domainId)).replace("{id}", () => name);
}

/** key を持つ種類のファイル名を、key の値に分ける。形が合わなければ undefined */
function parseKey(kind: Kind, name: string): Record<string, unknown> | undefined {
  const fields = kind.key as readonly string[];
  const parts = name.split("-");
  if (parts.length !== fields.length) return undefined;
  const numbers = parts.slice(0, -1);
  if (!numbers.every((part) => /^\d+$/.test(part)) || parts.at(-1) === "") return undefined;
  return Object.fromEntries(
    fields.map((field, index) => [
      field,
      index < numbers.length ? Number(parts[index]) : parts[index],
    ]),
  );
}

const pathPatterns = kinds.map((kind) => ({
  kind,
  hasDomain: kind.path.includes("{domainId}"),
  pattern: new RegExp(
    `^${kind.path.replace("{domainId}", "(\\d+)").replace("{id}", "([^/]+)").replace(".", "\\.")}$`,
  ),
}));

/**
 * 同期先のパスを種類と ID に分ける。数字でない名前は、まだ作成していない新規のファイル（newName）。
 * どの種類のパスでもなければ undefined
 */
export function matchRecordPath(path: string):
  | {
      kind: Kind;
      domainId?: number;
      id?: number;
      /** key を持つ種類の、ファイル名から読んだ key の値 */
      key?: Record<string, unknown>;
      newName?: string;
    }
  | undefined {
  for (const { kind, hasDomain, pattern } of pathPatterns) {
    const match = pattern.exec(path);
    if (!match) continue;
    const name = match[hasDomain ? 2 : 1] as string;
    const domain = hasDomain ? { domainId: Number(match[1]) } : {};
    if (kind.key) {
      const key = parseKey(kind, name);
      return { kind, ...domain, ...(key ? { key } : { newName: name }) };
    }
    return {
      kind,
      ...domain,
      ...(/^\d+$/.test(name) ? { id: Number(name) } : { newName: name }),
    };
  }
  return undefined;
}

/** 1 件をファイルの文字列にする */
export function renderRecord(kind: Kind, record: SyncRecord): string {
  const pick = (keys: readonly string[], from: Record<string, unknown> = {}) =>
    Object.fromEntries(keys.filter((key) => key in from).map((key) => [key, from[key]]));
  return serializeRecordFile({
    meta: {
      ...(record.id !== undefined && { id: record.id }),
      ...(record.version !== undefined && { version: record.version }),
      ...pick(kind.meta, record.fields),
      ...pick(kind.readOnly, record.readOnly),
    },
    body: pick(Object.keys(kind.body), record.fields) as RecordFile["body"],
  });
}

/**
 * ファイルの文字列を 1 件として読む。本文に無い項目は空（文字列は ""、一覧は []）にする。
 * 項目の値の検証はしない（送信の前に、API と同じスキーマで検証する）
 */
export function parseRecord(
  kind: Kind,
  text: string,
): {
  id?: number;
  version?: number;
  fields: Record<string, unknown>;
  readOnly: Record<string, unknown>;
} {
  const { meta, body } = parseRecordFile(text);
  const { id, version, ...rest } = meta;
  const fields: Record<string, unknown> = {};
  const readOnly: Record<string, unknown> = {};
  const known = new Set<string>([...kind.meta, ...kind.readOnly, ...Object.keys(kind.body)]);
  const unknown = [...Object.keys(rest), ...Object.keys(body)].filter((key) => !known.has(key));
  if (unknown.length > 0) {
    throw new Error(`${kind.name} に無い項目です: ${unknown.join(", ")}`);
  }
  for (const key of kind.meta) {
    if (key in rest) fields[key] = rest[key];
  }
  for (const key of kind.readOnly) {
    if (key in rest) readOnly[key] = rest[key];
  }
  for (const [key, type] of Object.entries(kind.body)) {
    // 区切りと同じ形の行を含む値は frontmatter に書いてある
    const value = body[key] ?? rest[key];
    if (type === "text") {
      if (Array.isArray(value)) {
        throw new Error(`${key} の区切りが複数あります。1 つにまとめてください`);
      }
      fields[key] = value ?? "";
    } else {
      fields[key] = value === undefined ? [] : Array.isArray(value) ? value : [value];
    }
  }
  if (id !== undefined && !Number.isInteger(id)) throw new Error("id は整数にしてください");
  if (version !== undefined && !Number.isInteger(version)) {
    throw new Error("version は整数にしてください");
  }
  return { id: id as number | undefined, version: version as number | undefined, fields, readOnly };
}
