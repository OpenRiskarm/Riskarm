import { timingSafeEqual } from "node:crypto";
import {
  ATTACHMENT_KEY_PATTERN,
  ATTACHMENT_PATH_PREFIX,
  PLAIN_ATTACHMENT_URL_SOURCE,
  stripAttachmentSignatures,
} from "@riskarm/shared";

/**
 * 添付画像の署名付きURLの有効期間。<img> は Authorization ヘッダーを付けられず、
 * セッションJWTをクエリに載せるとログや Referer に残るため、key と期限だけを束縛した HMAC 署名を使う。
 * 署名付きURLは期限切れで壊れるので DB に保存しない（読み取り時に付与し、書き込み時に取り除く）。
 */
export const ATTACHMENT_URL_TTL_SECONDS = 15 * 60;

const PLAIN_ATTACHMENT_URL = new RegExp(PLAIN_ATTACHMENT_URL_SOURCE, "g");

async function hmac(secret: string, message: string): Promise<string> {
  const encoder = new TextEncoder();
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return Buffer.from(signature).toString("base64url");
}

export async function signAttachmentKey(
  key: string,
  secret: string,
  expiresAt?: number,
): Promise<string> {
  const exp = expiresAt ?? Math.floor(Date.now() / 1000) + ATTACHMENT_URL_TTL_SECONDS;
  const sig = await hmac(secret, `${key}:${exp}`);
  return `${ATTACHMENT_PATH_PREFIX}${key}?exp=${exp}&sig=${sig}`;
}

export async function verifyAttachmentSignature(
  key: string,
  exp: string | null | undefined,
  sig: string | null | undefined,
  secret: string,
): Promise<boolean> {
  if (!exp || !sig) return false;

  const expiresAt = Number(exp);
  if (!Number.isInteger(expiresAt) || expiresAt <= 0) return false;
  if (expiresAt < Math.floor(Date.now() / 1000)) return false;

  if (!ATTACHMENT_KEY_PATTERN.test(key)) return false;

  const expected = Buffer.from(await hmac(secret, `${key}:${expiresAt}`));
  const actual = Buffer.from(sig);
  // timingSafeEqual は長さが違うと例外を投げるため先に弾く
  if (expected.length !== actual.length) return false;

  return timingSafeEqual(expected, actual);
}

/**
 * 本文中の素の添付URLを署名付きURLへ置き換える（レスポンス生成時に使う）。
 * 署名鍵が未設定なら本文をそのまま返す（画像の表示は壊れるが、レスポンス全体は壊さない）。
 */
export async function signAttachmentUrlsInText(
  text: string | undefined | null,
  secret: string | undefined,
): Promise<string | undefined> {
  if (text === undefined || text === null) return text ?? undefined;

  const keys = [...text.matchAll(PLAIN_ATTACHMENT_URL)].map((m) => m[1]);
  if (keys.length === 0) return text;

  if (!secret) {
    console.error(
      "[attachments] ATTACHMENT_SIGNING_KEY が未設定のため、添付URLに署名を付与できません",
    );
    return text;
  }

  // 報告書のように画像が多い応答では HMAC が並ぶため、直列にしない
  const uniqueKeys = [...new Set(keys)];
  const signed = new Map(
    await Promise.all(
      uniqueKeys.map(
        async (key) => [key, await signAttachmentKey(key, secret)] as [string, string],
      ),
    ),
  );

  return text.replace(PLAIN_ATTACHMENT_URL, (match, key: string) => signed.get(key) ?? match);
}

function stripSignaturesDeep(value: unknown): unknown {
  if (typeof value === "string") return stripAttachmentSignatures(value);
  if (Array.isArray(value)) return value.map(stripSignaturesDeep);
  // Date や Map を作り直すと {} に潰れるため、素のオブジェクトだけを辿る
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, stripSignaturesDeep(v)]),
    );
  }
  return value;
}

/**
 * 保存対象の文字列から署名パラメータを再帰的に取り除く。
 * 付与はレスポンス境界のミドルウェア（app.ts）が一括で行うが、除去はバリデーション後のオブジェクトに対して行う。
 */
export function stripAttachmentSignaturesInRecord<T extends Record<string, unknown>>(item: T): T {
  return stripSignaturesDeep(item) as T;
}
