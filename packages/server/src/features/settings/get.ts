import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { readSettings } from "./helper";

const factory = createFactory<AppEnv>();

export const getSettingsHandler = factory.createHandlers(async (c) => {
  const db = c.get("db");
  const setting = await readSettings(db);
  return c.json(setting, 200);
});

/** 一般のユーザーの画面で使う値だけを返す（報告書のタイトルなどは管理者の設定画面でだけ扱う） */
export const getDisplaySettingsHandler = factory.createHandlers(async (c) => {
  const { notFoundPrefix } = await readSettings(c.get("db"));
  return c.json({ notFoundPrefix }, 200);
});
