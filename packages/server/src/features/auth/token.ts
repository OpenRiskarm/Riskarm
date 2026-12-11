import { sign } from "hono/jwt";
import type { SafeUser } from "../../app";
import type { JWTPayload } from "../../middleware/auth";

export async function issueToken(
  user: SafeUser,
  secret: string,
  ttlSeconds: number,
): Promise<string> {
  const payload: JWTPayload = {
    id: user.id,
    username: user.username,
    isAdmin: user.isAdmin,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  return sign(payload, secret, "HS256");
}
