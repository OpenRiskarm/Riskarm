// サーバーと @phc/format は Buffer をグローバルから使う。Service Worker の入口で最初に読み込む
import { Buffer } from "buffer/";

const encode = Buffer.prototype.toString;

// buffer パッケージは base64url に対応していない。サーバーが base64url を使うのは toString だけ
Buffer.prototype.toString = function (
  this: Buffer,
  encoding?: string,
  start?: number,
  end?: number,
) {
  if (encoding !== "base64url") return encode.call(this, encoding, start, end);
  return encode
    .call(this, "base64", start, end)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
};

Object.assign(globalThis, { Buffer });
