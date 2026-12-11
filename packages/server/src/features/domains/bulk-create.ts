import {
  type BulkCreateDomainResponse,
  bulkCreateDomainSchema,
  DOMAIN_LIMITS,
  MAX_DOMAIN_IMPORT_ROWS,
} from "@riskarm/shared";
import { bodyLimit } from "hono/body-limit";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { domains } from "../../db/schema";
import { runBatch } from "../../shared/batch";
import { actorName, notify } from "../../shared/notifications";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

/** 1行の文字数の最大（各項目の上限の和。日付は YYYY-MM-DD か ISO 日時） */
const MAX_ROW_CHARS =
  DOMAIN_LIMITS.name +
  DOMAIN_LIMITS.description +
  DOMAIN_LIMITS.url +
  DOMAIN_LIMITS.surveyItems * DOMAIN_LIMITS.surveyItemLength +
  2 * 40;

/** 1行の JSON のキー・引用符・区切りの分（診断実施項目の引用符と区切りを含む） */
const ROW_JSON_OVERHEAD_BYTES = 200 + DOMAIN_LIMITS.surveyItems * 4;

/**
 * インポートの本文の上限。正当な最大の入力（全行・全項目が上限いっぱい）が収まる大きさにする。
 * 1文字は UTF-8 で最大3バイト（BMP の文字。JSON の `\n` などのエスケープは2バイト）で見積もる。
 * 上限を超える本文は、検証（CPU 時間を使う）の前に 413 で断る。
 */
export const MAX_BULK_BODY_BYTES =
  20 + MAX_DOMAIN_IMPORT_ROWS * (MAX_ROW_CHARS * 3 + ROW_JSON_OVERHEAD_BYTES);

/** D1 が 1 ステートメントで受け付けるバインドパラメータの上限 */
export const D1_MAX_BOUND_PARAMETERS = 100;

/**
 * 1行あたりの列数からチャンクサイズを決める。
 *
 * 行数で固定すると列を増やしたときに上限を超え、実 D1 でだけ失敗する
 * （テストの better-sqlite3 は上限が緩く検出できない）。
 */
export function chunkByBoundParameters<T extends Record<string, unknown>>(rows: T[]): T[][] {
  if (rows.length === 0) {
    return [];
  }

  // 行ごとにキー数が違っても drizzle は列の和集合でINSERTするため最大値で見積もる
  const columnsPerRow = Math.max(...rows.map((row) => Object.keys(row).length));
  const rowsPerChunk = Math.max(1, Math.floor(D1_MAX_BOUND_PARAMETERS / columnsPerRow));

  const chunks: T[][] = [];
  for (let i = 0; i < rows.length; i += rowsPerChunk) {
    chunks.push(rows.slice(i, i + rowsPerChunk));
  }
  return chunks;
}

/**
 * client のプレビューで検証済みの行を受け取り、そのまま登録する。
 * 既存との重複は client で示してユーザーが選ぶため、ここでは除外しない。
 */
export const bulkCreateDomainHandler = factory.createHandlers(
  bodyLimit({
    maxSize: MAX_BULK_BODY_BYTES,
    onError: (c) =>
      c.json(
        {
          error: `登録データが大きすぎます（上限${MAX_BULK_BODY_BYTES}バイト）。分割して登録してください`,
        },
        413,
      ),
  }),
  zValidator("json", bulkCreateDomainSchema),
  async (c) => {
    const db = c.get("db");
    const { domains: rows } = c.req.valid("json");

    const now = new Date().toISOString();
    const rowsToInsert = rows.map((row) => ({ ...row, createdAt: now, deleted: false }));

    const chunks = chunkByBoundParameters(rowsToInsert);

    // D1 に対話的トランザクションは無く、batch が1つのトランザクションになる
    const [first, ...rest] = chunks.map((chunk) =>
      db.insert(domains).values(chunk).returning({ id: domains.id }),
    );
    // スキーマで1件以上を保証しているので first は必ずある
    const results = first ? await runBatch(db, [first, ...rest]) : [];
    const insertedCount = results.flat().length;

    notify(c, {
      kind: "domain.bulkCreated",
      actor: actorName(c),
      count: insertedCount,
    });

    return c.json<BulkCreateDomainResponse>({ created: insertedCount }, 201);
  },
);
