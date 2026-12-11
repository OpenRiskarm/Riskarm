import type { Hono } from "hono";
import type { AppEnv } from "./app";
import { apiTokens } from "./features/api-tokens";
import { attachments } from "./features/attachments";
import { attributes } from "./features/attributes";
import { auth } from "./features/auth";
import { authz } from "./features/authz";
import { credentials } from "./features/credentials";
import { domains } from "./features/domains";
import { endpoints } from "./features/endpoints";
import { findings } from "./features/findings";
import { flows } from "./features/flows";
import { perspectives } from "./features/perspectives";
import { reports } from "./features/reports";
import { createRouteList } from "./features/route-list";
import { scanRuns } from "./features/scan-runs";
import { settings } from "./features/settings";
import { sync } from "./features/sync";
import { templates } from "./features/templates";
import { testItems } from "./features/test-items";
import { users } from "./features/users";

/** パス → ルーター。本番の index.ts と、本物のルートを使う CLI のテストが共有する */
export const apiRoutes: Record<string, Hono<AppEnv>> = {
  "/api/auth": auth,
  "/api/api-tokens": apiTokens,
  "/api/attachments": attachments,
  "/api/attributes": attributes,
  "/api/domains": domains,
  "/api/users": users,
  "/api/findings": findings,
  "/api/endpoints": endpoints,
  "/api/templates": templates,
  "/api/perspectives": perspectives,
  "/api/test-items": testItems,
  "/api/authz": authz,
  "/api/credentials": credentials,
  "/api/flows": flows,
  "/api/settings": settings,
  "/api/reports": reports,
  "/api/scan-runs": scanRuns,
  "/api/sync": sync,
};

// 一覧に自分自身も出るよう、登録済みの記録を渡してから登録する
apiRoutes["/api/routes"] = createRouteList(apiRoutes);
