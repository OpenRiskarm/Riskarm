import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired, sessionRequired } from "../../middleware/auth";
import { listUserTestItemsHandler } from "../test-items/list";
import {
  createUserApiTokenHandler,
  deleteUserApiTokenHandler,
  listUserApiTokensHandler,
} from "./api-tokens";
import { changePasswordHandler } from "./change-password";
import { createUserHandler } from "./create";
import { deleteUserHandler } from "./delete";
import { userFindingsHandler } from "./findings";
import { getUserHandler } from "./get";
import { listUsersHandler, userOptionsHandler } from "./list";
import { updateUserRoleHandler } from "./update-role";

const users = new Hono<AppEnv>();

users.use("/*", authRequired);

// ユーザーの管理はブラウザのセッションに限る。管理者のトークンが漏れても、管理者のアカウントを作らせない
users.get("/", sessionRequired, adminRequired, ...listUsersHandler);
users.get("/options", ...userOptionsHandler);
users.get("/:id", ...getUserHandler);
users.post("/", sessionRequired, adminRequired, ...createUserHandler);
users.delete("/:id", sessionRequired, adminRequired, ...deleteUserHandler);
users.get("/:id/findings", ...userFindingsHandler("assigned"));
users.get("/:id/reviews", ...userFindingsHandler("reviewer"));
users.get("/:id/test-items", ...listUserTestItemsHandler);
users.put("/:id/password", sessionRequired, ...changePasswordHandler);
users.put("/:id/role", sessionRequired, adminRequired, ...updateUserRoleHandler);
// 管理者による他のユーザーのトークンの管理。本人のトークンは /api/api-tokens で扱う
users.get("/:id/api-tokens", sessionRequired, adminRequired, ...listUserApiTokensHandler);
users.post("/:id/api-tokens", sessionRequired, adminRequired, ...createUserApiTokenHandler);
users.delete(
  "/:id/api-tokens/:tokenId",
  sessionRequired,
  adminRequired,
  ...deleteUserApiTokenHandler,
);

export { users };
