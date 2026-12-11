import { listUsersQuerySchema, type SelectOption, type UserListResponse } from "@riskarm/shared";
import { and, asc, eq } from "drizzle-orm";
import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { users } from "../../db/schema";
import {
  caseInsensitive,
  matchesAny,
  orderBy,
  paginate,
  totalCount,
} from "../../shared/list-query";
import { zValidator } from "../../shared/validator";

const factory = createFactory<AppEnv>();

const SORT_EXPRESSIONS = {
  username: caseInsensitive(users.username),
  isAdmin: users.isAdmin,
  id: users.id,
};

export const listUsersHandler = factory.createHandlers(
  zValidator("query", listUsersQuerySchema),
  async (c) => {
    const db = c.get("db");
    const query = c.req.valid("query");
    const where = and(
      matchesAny(query.q, [users.username]),
      matchesAny(query.username, [users.username]),
      query.isAdmin && eq(users.isAdmin, query.isAdmin === "true"),
    );

    const page = await paginate(
      query,
      ({ limit, offset }) =>
        db
          .select({
            id: users.id,
            username: users.username,
            isAdmin: users.isAdmin,
            total: totalCount,
          })
          .from(users)
          .where(where)
          .orderBy(orderBy(SORT_EXPRESSIONS[query.sort], query.order), asc(users.id))
          .limit(limit)
          .offset(offset),
      () => db.$count(users, where),
    );

    return c.json<UserListResponse>(page, 200);
  },
);

/** 担当者・レビュアーの選択肢。一般ユーザーも使う */
export const userOptionsHandler = factory.createHandlers(async (c) => {
  const rows = await c
    .get("db")
    .select({ id: users.id, label: users.username })
    .from(users)
    .orderBy(caseInsensitive(users.username), asc(users.id));
  return c.json<SelectOption[]>(rows, 200);
});
