import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { upsertCellHandler } from "./cells";
import { splitEndpointHandler } from "./endpoints";
import { deleteRoleHandler, renameRoleHandler, restoreRoleHandler } from "./roles";

// 表の取得とロールの一覧・作成・並べ替えはドメイン配下（/api/domains/:domainId/authz）に置く
export const authz = new Hono<AppEnv>();

authz.use("/*", authRequired);

authz.put("/cells", ...upsertCellHandler);
authz.put("/endpoints/:id/split", ...splitEndpointHandler);
authz.put("/roles/:id", ...renameRoleHandler);
authz.delete("/roles/:id", adminRequired, ...deleteRoleHandler);
authz.put("/roles/:id/restore", adminRequired, ...restoreRoleHandler);
