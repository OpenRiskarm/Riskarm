import { SYNC_ROW_KINDS, SYNC_SNAPSHOT_KINDS, type SyncSnapshotKind } from "@riskarm/shared";
import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { syncRevisionsHandler } from "./revisions-feed";
import { syncRowsHandler } from "./rows";
import { syncSnapshotsHandler } from "./snapshots";
import { syncStampsHandler } from "./stamps";

/** 同期 CLI が全データを読むための API。応答の添付の URL には署名を付けない（middleware/attachment-urls.ts） */
export const sync = new Hono<AppEnv>();

sync.use("/*", authRequired);

sync.get("/revisions", ...syncRevisionsHandler);
sync.get("/stamps", ...syncStampsHandler);
for (const kind of Object.keys(SYNC_SNAPSHOT_KINDS) as SyncSnapshotKind[]) {
  sync.get(`/${kind}`, ...syncSnapshotsHandler(kind));
}
for (const kind of SYNC_ROW_KINDS) {
  sync.get(`/${kind}`, ...syncRowsHandler(kind));
}
