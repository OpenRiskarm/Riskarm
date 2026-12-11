import { Hono } from "hono";
import type { AppEnv } from "../../app";
import { adminRequired, authRequired, sessionRequired } from "../../middleware/auth";
import {
  createChannelHandler,
  deleteChannelHandler,
  listChannelsHandler,
  listChannelTypesHandler,
  updateChannelHandler,
} from "./channels";
import { getDisplaySettingsHandler, getSettingsHandler } from "./get";
import { updateSettingsHandler } from "./update";

export const settings = new Hono<AppEnv>();

// 管理者に限る下の use より先に置く（先に応答するので、後ろの adminRequired は通らない）
settings.get("/display", authRequired, ...getDisplaySettingsHandler);

// 通知先の登録を含むので、管理者のトークンでは行わせずブラウザのセッションに限る
settings.use("/*", authRequired, sessionRequired, adminRequired);

settings.get("/", ...getSettingsHandler);
settings.put("/", ...updateSettingsHandler);

// 通知チャネル管理。種別固有の検証は各アダプタが持つ
settings.get("/channel-types", ...listChannelTypesHandler);
settings.get("/channels", ...listChannelsHandler);
settings.post("/channels", ...createChannelHandler);
settings.put("/channels/:id", ...updateChannelHandler);
settings.delete("/channels/:id", ...deleteChannelHandler);
