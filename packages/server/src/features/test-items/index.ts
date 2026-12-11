import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired } from "../../middleware/auth";
import { deleteTestItemHandler, restoreTestItemHandler } from "./delete";
import { getTestItemHandler } from "./get";
import { updateTestItemHandler } from "./update";

// 一覧・マトリクス・追加・一括変更はドメイン配下（/api/domains/:domainId/test-items）、
// 担当診断項目は /api/users/:id/test-items に置く
export const testItems = new Hono<AppEnv>();

testItems.use("/*", authRequired);

testItems.get("/:id", ...getTestItemHandler);
testItems.patch("/:id", ...updateTestItemHandler);
testItems.delete("/:id", adminRequired, ...deleteTestItemHandler);
testItems.put("/:id/restore", adminRequired, ...restoreTestItemHandler);
