import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../../app";
import { authRequired } from "../../middleware/auth";
import { verifyAttachmentSignature } from "../../shared/attachment-signing";
import { getAttachmentHandler } from "./get";
import { uploadAttachmentHandler } from "./upload";

export const attachments = new Hono<AppEnv>();

/**
 * 画像取得は Bearer トークンか署名付きURL (?exp=&sig=) を受理する。Markdown 本文の <img> は
 * Authorization ヘッダーを送れないため署名付きURLの経路が要る（署名は key と期限だけを束縛し、セッションJWTは URL に載らない）。
 */
const attachmentReadAuth = createMiddleware<AppEnv>(async (c, next) => {
  const key = c.req.param("key");
  const exp = c.req.query("exp");
  const sig = c.req.query("sig");
  const secret = c.env?.ATTACHMENT_SIGNING_KEY;

  if (key && exp && sig && secret && (await verifyAttachmentSignature(key, exp, sig, secret))) {
    return next();
  }

  return authRequired(c, next);
});

attachments.post("/", authRequired, ...uploadAttachmentHandler);
attachments.get("/:key", attachmentReadAuth, ...getAttachmentHandler);
