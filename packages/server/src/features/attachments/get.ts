import { createFactory } from "hono/factory";
import type { AppEnv } from "../../app";
import { requireStorage } from "../../shared/storage";
import { zValidator } from "../../shared/validator";
import { attachmentKeyParamSchema, CACHE_CONTROL_ATTACHMENT, isEtagMatch } from "./schema";

const factory = createFactory<AppEnv>();

export const getAttachmentHandler = factory.createHandlers(
  zValidator("param", attachmentKeyParamSchema),
  async (c) => {
    const { key } = c.req.valid("param");

    const storage = requireStorage(c);

    let object: Awaited<ReturnType<typeof storage.get>>;
    try {
      object = await storage.get(key);
    } catch (error) {
      console.error("[attachments] 添付ファイルの取得に失敗しました:", { key }, error);
      return c.json({ error: "添付ファイルを取得できませんでした" }, 500);
    }

    if (!object) {
      return c.json({ error: "添付ファイルが見つかりません" }, 404);
    }

    // RFC 9110 準拠の If-None-Match 弱比較による 304 判定
    const ifNoneMatch = c.req.header("If-None-Match");
    if (isEtagMatch(ifNoneMatch, object.etag)) {
      return new Response(null, {
        status: 304,
        headers: {
          ETag: object.etag ?? "",
          "Cache-Control": CACHE_CONTROL_ATTACHMENT,
        },
      });
    }

    const headers: Record<string, string> = {
      "Content-Type": object.contentType || "application/octet-stream",
      "Cache-Control": CACHE_CONTROL_ATTACHMENT,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      // SVG の URL を直接開いたときにスクリプトを動かさない。<img> での表示には影響しない
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    };

    if (object.etag) {
      headers.ETag = object.etag;
    }

    if (object.size !== undefined) {
      headers["Content-Length"] = String(object.size);
    }

    return new Response(object.data as BodyInit, {
      status: 200,
      headers,
    });
  },
);
