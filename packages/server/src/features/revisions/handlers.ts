import { positiveId, type RevisionEntity, type RevisionListResponse } from "@riskarm/shared";
import { createFactory } from "hono/factory";
import { z } from "zod";
import type { AppEnv, SafeUser } from "../../app";
import { authenticatedUser } from "../../middleware/auth";
import { zValidator } from "../../shared/validator";
import type { StoredSnapshot } from "./fields";
import { loadRevisionItems, loadRevisionSnapshot } from "./load";

type Db = AppEnv["Variables"]["db"];

const factory = createFactory<AppEnv>();

const idParamSchema = z.object({ id: positiveId("ID") });
const revisionParamSchema = idParamSchema.extend({ version: positiveId("version") });

export const REVISION_NOT_FOUND = "指定のバージョンが見つかりません";

/** 閲覧できる対象の今のバージョン。作成日時は記録していなければ null */
export interface RevisionSubject {
  version: number;
  createdAt: string | null;
}

interface RevisionHandlerOptions<E extends RevisionEntity, S extends RevisionSubject, R> {
  entity: E;
  notFound: string;
  /** 閲覧できる対象を読む。権限は対象の取得の API と同じにし、見えなければ undefined */
  find: (db: Db, id: number, user: SafeUser) => Promise<S | undefined>;
  /** 組み立てたバージョンを応答の形にする（紐づけの表示名を引くなど） */
  toSnapshot: (db: Db, stored: StoredSnapshot<E>, subject: S) => Promise<R> | R;
}

/**
 * バージョンの一覧（GET /:id/revisions）とバージョンの取得（GET /:id/revisions/:version）。
 *
 * @example
 * const { listRevisionsHandler, getRevisionHandler } = revisionHandlers({ entity: "template", ... });
 * templates.get("/:id/revisions", ...listRevisionsHandler);
 */
export function revisionHandlers<E extends RevisionEntity, S extends RevisionSubject, R>({
  entity,
  notFound,
  find,
  toSnapshot,
}: RevisionHandlerOptions<E, S, R>) {
  const listRevisionsHandler = factory.createHandlers(
    zValidator("param", idParamSchema),
    async (c) => {
      const db = c.get("db");
      const { id } = c.req.valid("param");
      const subject = await find(db, id, authenticatedUser(c));
      if (!subject) {
        return c.json({ error: notFound }, 404);
      }
      const { items, oldestVersion } = await loadRevisionItems(db, entity, id);
      return c.json<RevisionListResponse>(
        {
          currentVersion: subject.version,
          oldestVersion: oldestVersion ?? subject.version,
          createdAt: subject.createdAt,
          items,
        },
        200,
      );
    },
  );

  const getRevisionHandler = factory.createHandlers(
    zValidator("param", revisionParamSchema),
    async (c) => {
      const db = c.get("db");
      const { id, version } = c.req.valid("param");
      const subject = await find(db, id, authenticatedUser(c));
      if (!subject) {
        return c.json({ error: notFound }, 404);
      }
      const stored = await loadRevisionSnapshot(db, entity, id, version, subject.version);
      if (!stored) {
        return c.json({ error: REVISION_NOT_FOUND }, 404);
      }
      return c.json({ version, snapshot: await toSnapshot(db, stored, subject) }, 200);
    },
  );

  return { listRevisionsHandler, getRevisionHandler };
}
