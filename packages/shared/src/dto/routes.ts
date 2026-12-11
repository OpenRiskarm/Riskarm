import { z } from "zod";

/** 指定なしは一覧、method と path の両方の指定は1件の入力の JSON Schema */
export const routeListQuerySchema = z
  .object({
    method: z.string().toUpperCase().optional(),
    /** 一覧に出る書き方（`:domainId` のまま）で指定する */
    path: z.string().optional(),
  })
  .refine((q) => (q.method === undefined) === (q.path === undefined), {
    message: "method と path は両方指定してください",
  });

/** inputs は検証する入力の種類（param、query、json） */
export type RouteSummary = { method: string; path: string; inputs: string[] };

type JsonSchema = Record<string, unknown> & { properties?: Record<string, unknown> };

/** 各入力は、そのルートが検証する場合にだけ含まれる */
export type RouteDetail = {
  method: string;
  path: string;
  param?: JsonSchema;
  query?: JsonSchema;
  json?: JsonSchema;
};
