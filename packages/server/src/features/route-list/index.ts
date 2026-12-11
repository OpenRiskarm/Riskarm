import { type RouteDetail, type RouteSummary, routeListQuerySchema } from "@riskarm/shared";
import { Hono } from "hono";
import { createFactory } from "hono/factory";
import { findTargetHandler, isMiddleware } from "hono/utils/handler";
import { z } from "zod";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { type ValidatorInput, zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

type RouteInputs = { method: string; path: string; inputs: ValidatorInput[] };

/** ハンドラーのある method + path ごとに、そこに付いた検証の印を集める */
function collectRoutes(routes: Record<string, Hono<AppEnv>>): RouteInputs[] {
  // パスの連結は Hono に任せる
  const app = new Hono<AppEnv>();
  for (const [prefix, router] of Object.entries(routes)) {
    app.route(prefix, router);
  }

  const collected = new Map<string, RouteInputs & { hasHandler: boolean }>();
  for (const { method, path, handler } of app.routes) {
    const key = `${method} ${path}`;
    const route = collected.get(key) ?? { method, path, inputs: [], hasHandler: false };
    collected.set(key, route);

    const target = findTargetHandler(handler);
    // 印は shared/validator.ts の zValidator が付ける
    const { input } = target as { input?: ValidatorInput };
    if (input) {
      route.inputs.push(input);
    }
    if (!isMiddleware(target)) {
      route.hasHandler = true;
    }
  }
  return [...collected.values()].filter((route) => route.hasHandler);
}

/**
 * 登録済みのルートと、その入力の JSON Schema を返すルーター。
 * 一覧は要求のたびに `routes` から作るので、後から登録したルーター（このルーター自身を含む）も出る。
 */
export function createRouteList(routes: Record<string, Hono<AppEnv>>): Hono<AppEnv> {
  const routeList = new Hono<AppEnv>();

  routeList.use("/*", authRequired);

  routeList.get(
    "/",
    ...factory.createHandlers(zValidator("query", routeListQuerySchema), (c) => {
      const { method, path } = c.req.valid("query");
      const all = collectRoutes(routes);

      if (method === undefined || path === undefined) {
        const summaries: RouteSummary[] = all.map((route) => ({
          method: route.method,
          path: route.path,
          inputs: route.inputs.map((input) => input.target),
        }));
        return c.json(summaries);
      }

      const route = all.find((r) => r.method === method && r.path === path);
      if (!route) {
        return c.json({ error: "指定されたルートはありません" }, 404);
      }
      const detail: RouteDetail = {
        method,
        path,
        ...Object.fromEntries(
          route.inputs.map(({ target, schema }) => [
            target,
            z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }),
          ]),
        ),
      };
      return c.json(detail);
    }),
  );

  return routeList;
}
